/**
 * Highlights: a line of a transcript somebody marked, with an optional note.
 *
 * A HIGHLIGHT BELONGS TO THE NOTE, NOT TO THE PERSON. Everybody on the account sees them, the
 * same as the summary and the to-dos, because a highlight goes into the note's export and onto
 * its shared page. The side chat is the thing that is private, and it stays that way.
 *
 * Reading is a plain select, because the database rule already says who may. Writing goes
 * through `save_highlight`, which also checks the quote really is part of the line it claims --
 * see the migration for why that matters.
 */
import { getSupabase } from '@/lib/supabase';

export type Highlight = {
  id: string;
  segmentId: string;
  startMs: number;
  quote: string;
  note: string | null;
  createdBy: string | null;
  createdAt: string;
};

export const MESSAGES = {
  problem: 'Gyan could not save that highlight. Check your internet and try again.',
  notYours: 'Only the person who made a highlight, or the account owner, can remove it.',
  /**
   * Said on the screen AND in the help, because a live database check found it the hard way:
   * a highlight is a quote from the transcript, so a share link that hides the transcript
   * still carries the lines somebody highlighted.
   */
  sharedWithLink: 'Highlights are shown on a share link, even one that hides the transcript.',
} as const;

/** Every highlight on one note, in the order they were said. */
export async function listHighlights(meetingId: string): Promise<Highlight[]> {
  const { data, error } = await getSupabase()
    .from('highlights')
    .select('id, segment_id, start_ms, quote, note, created_by, created_at')
    .eq('meeting_id', meetingId)
    .order('start_ms', { ascending: true });
  if (error) throw error;
  return (data ?? []).map((row) => ({
    id: row.id as string,
    segmentId: row.segment_id as string,
    startMs: (row.start_ms as number) ?? 0,
    quote: row.quote as string,
    note: (row.note as string | null) ?? null,
    createdBy: (row.created_by as string | null) ?? null,
    createdAt: row.created_at as string,
  }));
}

/**
 * Marks a line, or changes what was marked on it.
 *
 * Saving the same line twice is the same highlight, not a second one -- that is a rule in the
 * database, which is what makes the star a toggle rather than a pile.
 */
export async function saveHighlight(input: {
  meetingId: string;
  segmentId: string;
  quote: string;
  note?: string;
}): Promise<string> {
  const { data, error } = await getSupabase().rpc('save_highlight', {
    p_meeting_id: input.meetingId,
    p_segment_id: input.segmentId,
    p_quote: input.quote,
    p_note: input.note ?? null,
  });
  if (error) throw error;
  return data as string;
}

/** Writes, changes or clears the note on one highlight. An empty string clears it. */
export async function setHighlightNote(id: string, note: string): Promise<void> {
  const { error } = await getSupabase().rpc('set_highlight_note', { p_id: id, p_note: note });
  if (error) throw error;
}

/** Takes one off. */
export async function deleteHighlight(id: string): Promise<void> {
  const { error } = await getSupabase().rpc('delete_highlight', { p_id: id });
  if (error) throw error;
}

/**
 * Is THIS line's star the one being saved right now?
 *
 * THE BUG THIS EXISTS FOR, and it is the reason it is a named function with a test rather than
 * a line inside the markup. It was written as:
 *
 *     highlightBusy={busy === lineId || busy === marked.get(lineId)}
 *
 * which type-checks, reads correctly, and disables the star on EVERY LINE THAT IS NOT ALREADY
 * HIGHLIGHTED -- because with nothing being saved `busy` is undefined, an unmarked line has no
 * entry in `marked`, and `undefined === undefined` is true. So the one control the whole
 * feature depends on could not be pressed at all, and nothing anywhere threw. A browser script
 * found it on the first run; no unit test and no screenshot would have.
 */
export function isHighlightBusy(
  busy: string | undefined,
  lineId: string,
  marked: Map<string, string>,
): boolean {
  if (!busy) return false;
  return busy === lineId || busy === marked.get(lineId);
}
