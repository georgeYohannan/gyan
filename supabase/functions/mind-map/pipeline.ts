// The slow part of a mind map: read the words -> ask Claude -> save (or let the lock go).
// Pure code, so Jest can test it with a fake database and a fake Claude.
import { looksLikeText, SNIFF_BYTES, WRONG_TYPE_MESSAGE } from '../_shared/filetype.ts';
import { isPathInsideAccount, WRONG_PLACE_MESSAGE } from '../_shared/paths.ts';
import {
  buildSystem,
  buildUser,
  costFor,
  countNodes,
  formatTranscript,
  languageName,
  MESSAGES,
  MindMapError,
  MindMapShapeError,
  parseTree,
  type MindNode,
  type Segment,
} from './claude.ts';

/** What we ask Claude, in the two halves of the prompt. */
export type Ask = { system: string; user: string };

/** What comes back. `refused` is true in the rare case a safety check declines the request. */
export type Reply = { text: string; refused: boolean; tokensIn: number; tokensOut: number };

export type CallClaude = (ask: Ask) => Promise<Reply>;
export type CountTokens = (ask: Ask) => Promise<number>;

/** The small part of the Supabase admin client that we use. */
export type AdminLike = {
  rpc(name: string, args: Record<string, unknown>): PromiseLike<{ error: { message: string } | null }>;
  from(table: string): {
    select(columns: string): {
      eq(
        column: string,
        value: string,
      ): PromiseLike<{ data: unknown[] | null; error: unknown }> & {
        order(column: string, options: { ascending: boolean }): PromiseLike<{ data: unknown[] | null; error: unknown }>;
      };
    };
  };
  storage: {
    from(bucket: string): {
      download(path: string): PromiseLike<{
        data: {
          text(): Promise<string>;
          /** Just the first few thousand bytes, to work out what the file really is. */
          slice(start?: number, end?: number): { arrayBuffer(): Promise<ArrayBuffer> };
        } | null;
        error: unknown;
      }>;
    };
  };
};

export type MindMapOptions = {
  admin: AdminLike;
  meetingId: string;
  /** 'text' means the person pasted or uploaded words, so there is no transcript to read. */
  source: string;
  filePath: string | null;
  /** The language code the map's labels are written in, for example 'en'. */
  language: string;
  bucket: string;
  maxInputTokens: number;
  usdPerMtokIn: number;
  usdPerMtokOut: number;
  call: CallClaude;
  /** Counts the tokens before we send, so a huge note is refused instead of being cut short. */
  countTokens?: CountTokens;
  /** The account the note belongs to, so the stored file path can be checked against it. */
  accountId?: string;
};

/** The words to map: the pasted text, or the transcript lines joined together. */
async function readWords(o: MindMapOptions): Promise<{ words: string; hasTimes: boolean }> {
  if (o.source === 'text') {
    if (!o.filePath) throw new MindMapError(MESSAGES.empty);

    // The same check the summary and the export make, for the same reason: this download uses
    // the service key, so a path that climbed out of the account would be read with full
    // authority. A prefix check is not a path check (docs/decisions.md 2026-11-21).
    if (!o.accountId || !isPathInsideAccount(o.filePath, o.accountId)) {
      throw new MindMapError(WRONG_PLACE_MESSAGE);
    }

    const { data, error } = await o.admin.storage.from(o.bucket).download(o.filePath);
    if (error || !data) throw new MindMapError(MESSAGES.empty);

    // The bytes decide what this file is, not its name. A note marked as text has its raw
    // contents put straight into the prompt, so believing the name would be the shortest route
    // from "upload anything" to "put anything in front of the model".
    const bytes = new Uint8Array(await data.slice(0, SNIFF_BYTES).arrayBuffer());
    if (!looksLikeText(bytes)) throw new MindMapError(WRONG_TYPE_MESSAGE);

    const words = (await data.text()).trim();
    if (words === '') throw new MindMapError(MESSAGES.empty);
    return { words, hasTimes: false };
  }

  const { data, error } = await o.admin
    .from('transcript_segments')
    .select('speaker_label, start_ms, text')
    .eq('meeting_id', o.meetingId)
    .order('start_ms', { ascending: true });
  if (error) throw new MindMapError(MESSAGES.unknown);

  // A map drawn after somebody has named the speakers should say their names. Swallowed on
  // failure on purpose: a map must never be blocked because a name could not be looked up.
  let names: Record<string, string> = {};
  try {
    const said = await o.admin
      .from('note_speakers')
      .select('speaker_label, name')
      .eq('meeting_id', o.meetingId);
    for (const row of (said.data ?? []) as { speaker_label: string; name: string }[]) {
      names[row.speaker_label] = row.name;
    }
  } catch {
    names = {};
  }

  const words = formatTranscript((data ?? []) as Segment[], names);
  if (words.trim() === '') throw new MindMapError(MESSAGES.noWords);
  return { words, hasTimes: true };
}

/**
 * Asks Claude, checks the answer, and tries exactly once more when the answer is the wrong shape.
 * Both tries are paid for, so the tokens of both are added up for the cost row.
 */
async function askClaude(o: MindMapOptions, ask: Ask): Promise<{ tree: MindNode; tokensIn: number; tokensOut: number }> {
  let tokensIn = 0;
  let tokensOut = 0;
  let lastShapeProblem: MindMapShapeError | undefined;

  for (let attempt = 1; attempt <= 2; attempt += 1) {
    const reply = await o.call(ask);
    tokensIn += reply.tokensIn;
    tokensOut += reply.tokensOut;
    if (reply.refused) throw new MindMapError(MESSAGES.declined);
    try {
      return { tree: parseTree(reply.text), tokensIn, tokensOut };
    } catch (e) {
      if (!(e instanceof MindMapShapeError)) throw e;
      lastShapeProblem = e;
    }
  }
  // Two tries, two answers we could not read. Give up with a plain message.
  console.error('mind map shape problem for', o.meetingId, lastShapeProblem?.message ?? 'unknown');
  throw new MindMapError(MESSAGES.badShape);
}

/**
 * Writes the mind map for one note.
 * Returns true when a map was saved.
 *
 * A FAILURE HERE NEVER TOUCHES THE NOTE. fail_mind_map lets the lock go and does nothing else,
 * so a note whose map could not be drawn is still Ready, still has its summary, its transcript,
 * its to-dos and its chat. Compare runSummary, which marks the note Failed, because there the
 * summary IS the note.
 */
export async function runMindMap(o: MindMapOptions): Promise<boolean> {
  try {
    const { words, hasTimes } = await readWords(o);
    const ask: Ask = {
      system: buildSystem(languageName(o.language), hasTimes),
      user: buildUser(words),
    };

    // Never cut the text off quietly: if it is too big, stop and say so.
    if (o.countTokens) {
      const tokens = await o.countTokens(ask);
      if (tokens > o.maxInputTokens) throw new MindMapError(MESSAGES.tooLong);
    }

    const { tree, tokensIn, tokensOut } = await askClaude(o, ask);

    const { error } = await o.admin.rpc('finish_mind_map', {
      p_meeting_id: o.meetingId,
      p_language: o.language,
      p_tree: tree,
      p_tokens: tokensIn + tokensOut,
      p_cost: costFor(tokensIn, tokensOut, o.usdPerMtokIn, o.usdPerMtokOut),
    });
    // finish_mind_map refuses when the lock has gone, which is what happens when somebody
    // re-transcribed the note while this map was being written. That is a map of words the note
    // no longer has, so it is dropped rather than saved, and the lock is already clear.
    if (error) throw new Error('finish_failed');

    console.log('mind map saved for', o.meetingId, countNodes(tree), 'topics');
    return true;
  } catch (e) {
    const message = e instanceof MindMapError ? e.message : MESSAGES.unknown;
    // Log the kind of problem only. Never log the key or the words of the meeting.
    console.error('mind map failed for', o.meetingId, e instanceof Error ? e.name : 'error');
    await o.admin.rpc('fail_mind_map', { p_meeting_id: o.meetingId, p_message: message });
    return false;
  }
}
