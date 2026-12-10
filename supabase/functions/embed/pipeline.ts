// Building one note's passages: read the words -> cut them up -> embed them -> save (or let the
// lock go). Pure code, so Jest can test it with a fake database and a fake embedding service.
import { looksLikeText, SNIFF_BYTES, WRONG_TYPE_MESSAGE } from '../_shared/filetype.ts';
import { isPathInsideAccount, WRONG_PLACE_MESSAGE } from '../_shared/paths.ts';
import { EMBED_MESSAGES, EmbeddingError, type Embedded } from '../_shared/embeddings.ts';
import { cutIntoChunks, cutTextIntoChunks, roughTokens, type Chunk, type Line } from './chunk.ts';

/** Embeds a batch of texts. Injected, so no test ever goes near the network. */
export type EmbedTexts = (texts: string[]) => Promise<Embedded>;

/** The small part of the Supabase admin client that we use. */
export type AdminLike = {
  rpc(name: string, args: Record<string, unknown>): PromiseLike<{ data: unknown; error: { message: string } | null }>;
  from(table: string): {
    select(columns: string): {
      eq(
        column: string,
        value: string,
      ): {
        order(column: string, options: { ascending: boolean }): PromiseLike<{ data: unknown[] | null; error: unknown }>;
      };
    };
  };
  storage: {
    from(bucket: string): {
      download(path: string): PromiseLike<{
        data: {
          text(): Promise<string>;
          slice(start?: number, end?: number): { arrayBuffer(): Promise<ArrayBuffer> };
        } | null;
        error: unknown;
      }>;
    };
  };
};

export type EmbedOptions = {
  admin: AdminLike;
  meetingId: string;
  bucket: string;
  model: string;
  batchSize: number;
  usdPerMtok: number;
  embed: EmbedTexts;
};

/** What a run did, for the log line and for the backfill's report. */
export type EmbedResult = { ok: boolean; chunks: number; tokens: number; reason?: string };

/** What this cost, from the token count and the rate in settings.ts. */
export function costFor(tokens: number, usdPerMtok: number): number {
  const usd = (tokens / 1_000_000) * usdPerMtok;
  return Math.round(usd * 1_000_000) / 1_000_000;
}

/** The passages of one note: its transcript cut by time, or its paragraphs. */
async function readChunks(o: EmbedOptions, source: string, filePath: string | null, accountId: string): Promise<Chunk[]> {
  if (source === 'text') {
    if (!filePath) return [];
    // The same check the summary, the map and the export make. This download uses the service
    // key, so a path that climbed out of the account would be read with full authority.
    // A prefix check is not a path check (docs/decisions.md 2026-11-21).
    if (!isPathInsideAccount(filePath, accountId)) throw new EmbeddingError(WRONG_PLACE_MESSAGE);

    const { data, error } = await o.admin.storage.from(o.bucket).download(filePath);
    if (error || !data) return [];

    // The bytes decide what this file is, not its name.
    const bytes = new Uint8Array(await data.slice(0, SNIFF_BYTES).arrayBuffer());
    if (!looksLikeText(bytes)) throw new EmbeddingError(WRONG_TYPE_MESSAGE);

    return cutTextIntoChunks(await data.text());
  }

  const { data, error } = await o.admin
    .from('transcript_segments')
    .select('id, speaker_label, start_ms, end_ms, text')
    .eq('meeting_id', o.meetingId)
    .order('start_ms', { ascending: true });
  if (error) throw new EmbeddingError(EMBED_MESSAGES.unknown);
  return cutIntoChunks((data ?? []) as Line[]);
}

/**
 * Builds and saves one note's passages.
 *
 * RETRY-SAFE BY CONSTRUCTION. The lock is taken in one database step and lets itself go after
 * three minutes, the passages are saved in one step that replaces whatever was there, and a
 * failure at any point lets the lock go and touches nothing else. So this can die half way --
 * the server stopped, the service was busy, the key was wrong -- and the worst case is a note
 * that still has its old passages, or none, and is picked up again by the next run.
 *
 * A FAILURE HERE NEVER TOUCHES THE NOTE. `fail_chunks` lets the lock go and does nothing else.
 * A note with no passages still has its summary, its transcript, its to-dos, its chat and its
 * mind map, and keyword search still finds it. It simply cannot be found by meaning yet.
 */
export async function runEmbed(o: EmbedOptions): Promise<EmbedResult> {
  const { data: claimed, error: claimError } = await o.admin.rpc('claim_chunks', { p_meeting_id: o.meetingId });
  if (claimError || !claimed) {
    // Somebody else is already doing this one, or it has no words yet. Neither is a problem.
    return { ok: false, chunks: 0, tokens: 0, reason: claimError?.message ?? 'not_claimed' };
  }
  const note = (Array.isArray(claimed) ? claimed[0] : claimed) as {
    account_id: string;
    source: string;
    file_path: string | null;
  };

  try {
    const chunks = await readChunks(o, note.source, note.file_path, note.account_id);
    if (chunks.length === 0) {
      // Nothing to index is not a failure. Let the lock go and say so.
      await o.admin.rpc('fail_chunks', { p_meeting_id: o.meetingId, p_message: 'no words' });
      return { ok: false, chunks: 0, tokens: 0, reason: 'no_words' };
    }

    let tokens = 0;
    const vectors: number[][] = [];
    for (let at = 0; at < chunks.length; at += o.batchSize) {
      const batch = chunks.slice(at, at + o.batchSize);
      const got = await o.embed(batch.map((c) => c.text));
      if (got.vectors.length !== batch.length) throw new EmbeddingError(EMBED_MESSAGES.unknown);
      vectors.push(...got.vectors);
      tokens += got.tokens;
    }

    const rows = chunks.map((c, i) => ({
      idx: c.idx,
      start_ms: c.start_ms,
      end_ms: c.end_ms,
      speaker_label: c.speaker_label,
      first_segment_id: c.first_segment_id,
      text: c.text,
      token_count: roughTokens(c.text),
      embedding: vectors[i],
    }));

    const { error } = await o.admin.rpc('save_chunks', {
      p_meeting_id: o.meetingId,
      p_model: o.model,
      p_chunks: rows,
      p_tokens: tokens,
      p_cost: costFor(tokens, o.usdPerMtok),
    });
    // save_chunks refuses when the lock has gone, which is what happens when somebody
    // re-transcribed the note while this was running. Those passages describe words the note no
    // longer has, so they are dropped rather than saved.
    if (error) throw new EmbeddingError('save_failed');

    console.log('passages saved for', o.meetingId, chunks.length, 'passages');
    return { ok: true, chunks: chunks.length, tokens };
  } catch (e) {
    const message = e instanceof EmbeddingError ? e.message : EMBED_MESSAGES.unknown;
    // Log the kind of problem only. Never log the key or the words of the meeting.
    console.error('passages failed for', o.meetingId, e instanceof Error ? e.name : 'error');
    await o.admin.rpc('fail_chunks', { p_meeting_id: o.meetingId, p_message: message });
    return { ok: false, chunks: 0, tokens: 0, reason: 'failed' };
  }
}

/**
 * Works through the notes that still need passages, a few at a time.
 *
 * RESUMABLE BY CONSTRUCTION, because it asks the database which notes still need doing rather
 * than keeping a list of its own. Stop it half way, run it again, and it picks up where it left
 * off -- which is what makes it safe to be the one command in the founder's checklist.
 */
export async function runBackfill(
  o: Omit<EmbedOptions, 'meetingId'>,
  limit: number,
): Promise<{ looked: number; done: number; failed: number; chunks: number; tokens: number }> {
  const { data, error } = await o.admin.rpc('notes_needing_chunks', { p_limit: limit, p_model: o.model });
  if (error) throw new EmbeddingError(EMBED_MESSAGES.unknown);

  const notes = (data ?? []) as { id: string }[];
  let done = 0;
  let failed = 0;
  let chunks = 0;
  let tokens = 0;

  for (const note of notes) {
    const result = await runEmbed({ ...o, meetingId: note.id });
    if (result.ok) {
      done += 1;
      chunks += result.chunks;
      tokens += result.tokens;
    } else {
      // A note with no words is not a failure and must not be reported as one, or the founder
      // would chase a problem that is not there. Only a real failure is counted.
      if (result.reason === 'failed') failed += 1;
    }
  }

  return { looked: notes.length, done, failed, chunks, tokens };
}
