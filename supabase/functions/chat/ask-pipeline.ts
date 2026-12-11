// The slow part of one Ask answer: pick the notes -> read their words -> ask Claude -> save.
// Pure code, so Jest can test it with a fake database and a fake Claude.
import {
  buildUser,
  ChatError,
  costFor,
  languageName,
  MESSAGES,
  passagesAsSegments,
  splitPassages,
  type HistoryMessage,
  type Segment,
} from './chat.ts';
import { ASK_MESSAGES, askSourcesFor, buildAskSystem, formatAskPassages, type AskNote, type AskSource } from './ask.ts';
import type { AdminLike, Ask, CallClaude, CountTokens } from './pipeline.ts';

/** One note the keyword search handed back, before its words have been read. */
export type AskCandidate = {
  id: string;
  title: string | null;
  source: string;
  created_at: string | null;
  file_path: string | null;
};

/** Finds the handful of notes a question might be about. Runs as the PERSON, never as the server. */
export type FindAskNotes = (question: string, limit: number) => Promise<AskCandidate[]>;

/** One passage of a note, found by what it is ABOUT as well as by the words in it. */
export type AskChunk = {
  chunk_id: string;
  meeting_id: string;
  note_title: string | null;
  note_created_at: string | null;
  start_ms: number;
  speaker_label: string | null;
  /** The transcript line this passage starts at, which is what a citation opens. */
  first_segment_id: string | null;
  text: string;
  token_count: number | null;
  /** How well it matched. Highest first; used to decide what to drop when trimming. */
  score: number;
};

/**
 * Finds the best passages across every note, by meaning blended with words.
 *
 * It embeds the question itself, which is why it hands back what that cost: the key that does
 * the embedding lives in the server function, not here. Runs as the PERSON, never as the
 * server, exactly as FindAskNotes does.
 */
export type FindAskChunks = (question: string, limit: number) => Promise<{ chunks: AskChunk[]; tokens: number }>;

/**
 * Groups ranked passages into notes, ready for the prompt.
 *
 * NOTES KEEP THE ORDER THEY WERE FIRST MATCHED IN -- the note holding the best passage comes
 * first -- but PASSAGES INSIDE A NOTE ARE PUT BACK INTO THE ORDER THEY WERE SAID. A note whose
 * passages were listed by how well each one matched would read as a meeting that jumped about
 * in time, and the model is being asked to reason about what happened when.
 */
export function notesFromChunks(chunks: AskChunk[]): AskNote[] {
  const byNote = new Map<string, AskChunk[]>();
  for (const chunk of chunks) {
    const found = byNote.get(chunk.meeting_id);
    if (found) found.push(chunk);
    else byNote.set(chunk.meeting_id, [chunk]);
  }

  return [...byNote.entries()].map(([id, own]) => {
    const inOrder = [...own].sort((a, b) => a.start_ms - b.start_ms);
    return {
      id,
      title: own[0].note_title?.trim() || 'Untitled note',
      date: own[0].note_created_at,
      // A pasted-text note has no times at all, which is the whole note sharing one moment.
      hasTimes: inOrder.some((c) => c.start_ms > 0),
      segments: inOrder.map((c) => ({
        // The line this passage starts at, so a citation opens the note where the passage
        // begins. A pasted note's paragraph ids come through here too, which is why the
        // column behind this is text and not a uuid.
        id: c.first_segment_id ?? c.chunk_id,
        speaker_label: c.speaker_label,
        start_ms: c.start_ms,
        text: c.text,
      })),
    };
  });
}

/**
 * The answer we write ourselves when no note has any of the question's words in it.
 *
 * It is an ANSWER, not an error, so it is saved beside the question and the conversation reads
 * the way it happened. Claude is never called, so it costs nothing. The sentence is the same one
 * the prompt tells Claude to use when the passages do not answer the question, because a person
 * should not be able to tell from the words whether the search or the model came up empty.
 */
export const NOTHING_FOUND =
  'I could not find that in your notes. Try a word somebody would have said out loud, like a person\'s name or the name of a project.';

export type AskOptions = {
  admin: AdminLike;
  threadId: string;
  accountId: string;
  bucket: string;
  /** The question. It is already saved in the database by this point. */
  question: string;
  /** The language code the person prefers, for example 'en'. */
  language: string;
  /** How many notes at most go into one answer, when falling back to the keyword search. */
  maxNotes: number;
  /** How many passages at most go into one answer, when searching by meaning. */
  maxPassages: number;
  maxInputTokens: number;
  maxHistoryMessages: number;
  usdPerMtokIn: number;
  usdPerMtokOut: number;
  usdPerMtokCacheRead: number;
  findNotes: FindAskNotes;
  /**
   * Finds passages by meaning. Left out when Gyan has no embedding key, in which case Ask
   * works exactly as it did before prompt 16.
   */
  findChunks?: FindAskChunks;
  call: CallClaude;
  countTokens?: CountTokens;
};

export type AskReply = { answer: string; sources: AskSource[] };

/** A note's title the way the rest of Gyan writes it when there is none. */
function titleOf(note: AskCandidate): string {
  return note.title?.trim() || (note.source === 'text' ? 'Pasted text' : 'Untitled note');
}

/** The words of one note, in order: transcript lines, or the paragraphs of pasted text. */
async function readWords(o: AskOptions, note: AskCandidate): Promise<AskNote | null> {
  if (note.source === 'text') {
    if (!note.file_path) return null;
    const { data, error } = await o.admin.storage.from(o.bucket).download(note.file_path);
    if (error || !data) return null;
    const segments = passagesAsSegments(splitPassages(await data.text()));
    if (segments.length === 0) return null;
    return { id: note.id, title: titleOf(note), date: note.created_at, hasTimes: false, segments };
  }

  const { data, error } = await o.admin
    .from('transcript_segments')
    .select('id, speaker_label, start_ms, text')
    .eq('meeting_id', note.id)
    .order('start_ms', { ascending: true });
  // One unreadable note must not sink the whole question: it is left out, and the answer is
  // built from the rest. There is no way to tell a person "one of four notes was skipped"
  // that is more use than simply answering from the three that were readable.
  if (error) return null;
  const segments = (data ?? []) as Segment[];
  if (segments.length === 0) return null;
  return { id: note.id, title: titleOf(note), date: note.created_at, hasTimes: true, segments };
}

/** The Ask conversation so far, oldest first, without the question being answered right now. */
async function readHistory(o: AskOptions): Promise<HistoryMessage[]> {
  const { data, error } = await o.admin
    .from('chat_messages')
    .select('role, content')
    .eq('thread_id', o.threadId)
    .order('created_at', { ascending: true });
  if (error) throw new ChatError(MESSAGES.unknown);

  const all = ((data ?? []) as { role: string; content: string }[])
    .filter((m) => (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string')
    .map((m) => ({ role: m.role as 'user' | 'assistant', content: m.content }));

  for (let i = all.length - 1; i >= 0; i -= 1) {
    if (all[i].role === 'user' && all[i].content === o.question.trim()) {
      all.splice(i, 1);
      break;
    }
  }

  const recent = all.slice(-o.maxHistoryMessages);
  while (recent.length > 0 && recent[0].role === 'assistant') recent.shift();
  return recent;
}

/** Saves one answer and logs what it cost. Zero tokens is a real number, not a missing one. */
async function save(
  o: AskOptions,
  answer: string,
  sources: AskSource[],
  tokens: number,
  cost: number,
): Promise<void> {
  const { error } = await o.admin.rpc('finish_ask_message', {
    p_thread_id: o.threadId,
    p_account_id: o.accountId,
    p_content: answer,
    p_sources: sources,
    p_language: o.language,
    p_tokens: tokens,
    p_cost: cost,
  });
  if (error) throw new ChatError(MESSAGES.unknown);
}

/**
 * Answers one question from several notes at once, saves the answer, and logs the cost.
 *
 * WHICH WORDS GO IN. Passages found by MEANING, blended with passages holding the question's
 * own words (prompt 16). That replaces picking four whole notes by keyword, which was the
 * honest limit this feature shipped with on 2026-11-24: it found notes where somebody SAID a
 * word, never notes about the same thing worded differently.
 *
 * IT FALLS BACK rather than failing. An account with nothing indexed yet -- which is every
 * account between deploying this and running the backfill, and any note made in the last few
 * minutes -- gets exactly the behaviour it had before: the best four notes by keyword, whole.
 * Ask must never get WORSE because something new was added behind it.
 *
 * HOW MUCH. As many passages as fit inside the token budget. The lowest-ranked passage is
 * dropped first, so trimming always costs the least relevant words, and nothing is ever cut
 * off in the middle: a passage is either whole or absent. Before prompt 16 the same rule
 * applied to whole notes, which meant losing a whole meeting to save a few hundred words.
 */
export async function runAsk(o: AskOptions): Promise<AskReply> {
  let notes: AskNote[] = [];
  let ranked: AskChunk[] = [];
  let embedTokens = 0;

  if (o.findChunks) {
    const found = await o.findChunks(o.question, o.maxPassages);
    ranked = found.chunks;
    embedTokens = found.tokens;
    notes = notesFromChunks(ranked);
  }

  // Nothing indexed yet, or no embedding key at all. Ask the way it always did.
  if (notes.length === 0) {
    const candidates = await o.findNotes(o.question, o.maxNotes);
    for (const candidate of candidates) {
      const read = await readWords(o, candidate);
      if (read) notes.push(read);
    }
    ranked = [];
  }

  if (notes.length === 0) {
    await save(o, NOTHING_FOUND, [], embedTokens, 0);
    return { answer: NOTHING_FOUND, sources: [] };
  }

  const history = await readHistory(o);
  const language = languageName(o.language);

  /** The request for a given set of notes, newest-first order kept as the search ranked it. */
  const askFor = (set: AskNote[]): { ask: Ask; passages: ReturnType<typeof formatAskPassages>['passages'] } => {
    const built = formatAskPassages(set);
    return {
      ask: { system: buildAskSystem(language, built.text), history, question: buildUser(o.question) },
      passages: built.passages,
    };
  };

  let used = notes;
  let { ask, passages } = askFor(used);

  // Never cut the words off quietly.
  if (o.countTokens) {
    let tokens = await o.countTokens(ask);

    if (ranked.length > 0) {
      // Drop the lowest-ranked PASSAGE, whole, and build the set again. Finer than dropping a
      // whole note, which used to cost a whole meeting to save a few hundred words.
      let kept = ranked;
      while (tokens > o.maxInputTokens && kept.length > 1) {
        kept = kept.slice(0, -1);
        used = notesFromChunks(kept);
        ({ ask, passages } = askFor(used));
        tokens = await o.countTokens(ask);
      }
    } else {
      // The keyword fallback has whole notes and nothing finer to drop.
      while (tokens > o.maxInputTokens && used.length > 1) {
        used = used.slice(0, -1);
        ({ ask, passages } = askFor(used));
        tokens = await o.countTokens(ask);
      }
    }

    if (tokens > o.maxInputTokens) throw new ChatError(ASK_MESSAGES.tooLong);
  }

  const reply = await o.call(ask);
  if (reply.refused) throw new ChatError(MESSAGES.declined);

  const answer = reply.text.trim();
  if (answer === '') throw new ChatError(MESSAGES.empty);

  const sources = askSourcesFor(answer, passages);

  await save(
    o,
    answer,
    sources,
    // The embedding of the question rides into the same row, so one question is still one row
    // in ai_usage rather than two the admin page would have to add up.
    reply.tokensIn + reply.cachedTokensIn + reply.tokensOut + embedTokens,
    costFor(
      reply.tokensIn,
      reply.cachedTokensIn,
      reply.tokensOut,
      o.usdPerMtokIn,
      o.usdPerMtokOut,
      o.usdPerMtokCacheRead,
    ),
  );

  return { answer, sources };
}
