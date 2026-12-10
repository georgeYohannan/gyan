/**
 * Searching by what a note was ABOUT, not only by the words somebody said.
 *
 * It goes through the `embed` server function rather than straight to the database, and that is
 * not a detour. Finding passages by meaning needs the words somebody typed turned into numbers
 * first, and the key that does that must never reach the app -- so the function embeds the
 * question and asks the database in the same breath, AS THE PERSON, which is how the database's
 * own rules stay the thing that decides what anybody may see.
 *
 * The honest limit, said on screen as well as here: a note Gyan has not indexed yet cannot be
 * found this way. Keyword search still finds it.
 */
import { getSupabase } from '@/lib/supabase';
import { STATUS_TO_DB, type NoteFilters } from '@/lib/notes-search';

/** One passage that matched, ready to show. */
export type MeaningHit = {
  chunkId: string;
  meetingId: string;
  noteTitle: string | null;
  noteCreatedAt: string;
  startMs: number;
  endMs: number;
  speaker: string | null;
  /** The line this passage starts at, which is what opens the note at that moment. */
  segmentId: string | null;
  /** The passage, with the matched words marked for HighlightedText. Never html. */
  snippet: string;
};

export type MeaningPage = { hits: MeaningHit[]; total: number; noteCount: number };

export const MESSAGES = {
  failed: 'We could not search your notes. Check your internet and try again.',
  tooMany: 'You have searched a lot in the last hour. Please try again shortly.',
  notSetUp: 'Searching by meaning is not switched on yet. Searching by words still works.',
} as const;

/** One page of passages, best match first. */
export async function searchByMeaning(
  query: string,
  filters: NoteFilters,
  page: { limit: number; offset?: number },
): Promise<MeaningPage> {
  if (query.trim() === '') return { hits: [], total: 0, noteCount: 0 };

  const { data, error, response } = (await getSupabase().functions.invoke('embed', {
    body: {
      query: query.trim(),
      filters: {
        from: filters.from ?? null,
        to: filters.to ?? null,
        // THE DATABASE WRITES A STATUS IN LOWER CASE and the app shows it in Title Case, so
        // the names have to be turned over before they are sent -- exactly as `findNotes` does.
        // Sending "Ready" would have matched no note at all, and the filter would simply have
        // returned nothing with no error anywhere. A browser script caught it.
        statuses: filters.statuses.map((s) => STATUS_TO_DB[s]),
        sources: filters.sources,
        open_actions: filters.openActions,
      },
      limit: page.limit,
      offset: page.offset ?? 0,
    },
  })) as {
    data: { ok?: boolean; results?: unknown[] } | null;
    error: { message?: string } | null;
    response?: Response;
  };

  if (error) {
    if (response?.status === 429) throw new Error(MESSAGES.tooMany);
    if (response?.status === 500) throw new Error(MESSAGES.notSetUp);
    throw new Error(MESSAGES.failed);
  }

  const rows = (data?.results ?? []) as {
    chunk_id: string;
    meeting_id: string;
    note_title: string | null;
    note_created_at: string;
    start_ms: number;
    end_ms: number;
    speaker_label: string | null;
    first_segment_id: string | null;
    snippet: string;
    total_count: number;
    note_count: number;
  }[];

  return {
    hits: rows.map((r) => ({
      chunkId: r.chunk_id,
      meetingId: r.meeting_id,
      noteTitle: r.note_title,
      noteCreatedAt: r.note_created_at,
      startMs: r.start_ms,
      endMs: r.end_ms,
      speaker: r.speaker_label,
      segmentId: r.first_segment_id,
      snippet: r.snippet ?? '',
    })),
    // Every row carries the same two counts, so the first one is the answer for all of them.
    total: rows[0]?.total_count ?? 0,
    noteCount: rows[0]?.note_count ?? 0,
  };
}
