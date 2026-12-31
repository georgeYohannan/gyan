/**
 * Reading a note's summary and action items, ticking an item off, and asking the server function
 * to write the summary. The Anthropic key is never here. It lives only on the server.
 */
import { getSupabase } from '@/lib/supabase';
import { formatTime } from '@/lib/transcripts';

/** One section of a summary: the heading the template gave it, and what Claude found for it. */
export type SummarySection = { key: string; heading: string; items: string[] };

export type Summary = {
  language: string;
  overview: string | null;
  /**
   * In the template's own order, with the headings the template chose. Null for a note written
   * before templates existed -- `summarySections` is what hides that difference from readers.
   */
  sections: SummarySection[] | null;
  /** Which template wrote this, so the Summary tab can say so. */
  template_id: string | null;
  template_name: string | null;
  // THE FOUR OLD FIELDS STAY. Every note written before 2026-12-18 has its words in these and
  // nothing in `sections`, and `finish_summary` still fills them for whichever sections carry
  // their keys -- so these are correct for a general-template note either way.
  key_points: string[];
  decisions: string[];
  open_questions: string[];
};

/** What a general-template summary's three sections are called. */
const LEGACY_HEADINGS: { key: string; heading: string }[] = [
  { key: 'key_points', heading: 'Key points' },
  { key: 'decisions', heading: 'Decisions' },
  { key: 'open_questions', heading: 'Open questions' },
];

/**
 * THE ONE PLACE ANYTHING READS A SUMMARY'S SECTIONS.
 *
 * A note written today has `sections`, in its template's order and under its template's
 * headings. A note written before today has the four old columns, and is handed back under the
 * headings it has always had -- so nothing was backfilled and no old note changed.
 *
 * The Summary tab, the Copy button, all three export formats and the shared page go through
 * this. `private.summary_sections` in SQL is the same rule for the recap email, the search
 * index and the shared page's own reader; the two are deliberately the same four lines.
 */
export function summarySections(summary: Summary): SummarySection[] {
  if (summary.sections && summary.sections.length > 0) return summary.sections;
  return LEGACY_HEADINGS.map((one) => ({
    key: one.key,
    heading: one.heading,
    items:
      one.key === 'key_points' ? summary.key_points
      : one.key === 'decisions' ? summary.decisions
      : summary.open_questions,
  }));
}

/** Reads the saved sections defensively -- it is a jsonb column, so anything could be in it. */
function asSections(value: unknown): SummarySection[] | null {
  if (!Array.isArray(value)) return null;
  const out: SummarySection[] = [];
  for (const raw of value) {
    if (typeof raw !== 'object' || raw === null) continue;
    const row = raw as Record<string, unknown>;
    const heading = typeof row.heading === 'string' ? row.heading.trim() : '';
    if (heading === '') continue;
    out.push({
      key: typeof row.key === 'string' ? row.key : heading,
      heading,
      items: asList(row.items),
    });
  }
  return out.length > 0 ? out : null;
}

export type ActionItem = {
  id: string;
  text: string;
  owner_name: string | null;
  due_text: string | null;
  start_ms: number | null;
  done: boolean;
};

/** The lists are saved as JSON, so make sure we always hand back a list of words. */
function asList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === 'string' && item.trim() !== '').map((item) => item.trim());
}

/** The summary of a note, or undefined when there is none yet. */
export async function getSummary(meetingId: string): Promise<Summary | undefined> {
  const { data, error } = await getSupabase()
    .from('summaries')
    .select('language, overview, key_points, decisions, open_questions, sections, template_id, summary_templates(name)')
    .eq('meeting_id', meetingId)
    .maybeSingle();
  if (error) throw error;
  if (!data) return undefined;
  const joined = data.summary_templates as { name?: unknown } | { name?: unknown }[] | null | undefined;
  const picked = Array.isArray(joined) ? joined[0] : joined;
  return {
    language: (data.language as string) ?? 'en',
    overview: (data.overview as string) ?? null,
    sections: asSections(data.sections),
    template_id: (data.template_id as string) ?? null,
    template_name: typeof picked?.name === 'string' ? picked.name : null,
    key_points: asList(data.key_points),
    decisions: asList(data.decisions),
    open_questions: asList(data.open_questions),
  };
}

/** The action items of a note, earliest moment first. */
export async function listActionItems(meetingId: string): Promise<ActionItem[]> {
  const { data, error } = await getSupabase()
    .from('action_items')
    .select('id, text, owner_name, due_text, start_ms, done')
    .eq('meeting_id', meetingId)
    .order('start_ms', { ascending: true });
  if (error) throw error;
  return (data ?? []) as ActionItem[];
}

/**
 * TICKING LIVES IN `src/lib/action-items.ts` NOW -- `tickActionItem`.
 *
 * There used to be a `setActionItemDone` here that wrote `done` straight to the table, and the
 * comment above it said "this is the only thing the app itself may change here". That was true
 * until 2026-12-21, when `20261221100000_channels_and_action_items.sql` revoked the column
 * grant it depended on:
 *
 *     revoke update (done) on public.action_items from authenticated;
 *     drop policy if exists "Tick action items of own meetings" on public.action_items;
 *
 * for a good reason, written out in that file: `done`, `done_at` and `done_by` have to move
 * together, and a column grant cannot make three columns agree. `tick_action_item` sets all
 * three in one place.
 *
 * The migration moved the door. This function was not moved with it, and nothing noticed,
 * because the browser scripts answer every call with invented data and a fake has no
 * permissions to refuse. So ticking a to-do from the note screen failed for every person on
 * every note from 21 to 30 December, while the same tick on the to-do hub -- which already
 * used the function -- worked perfectly.
 *
 * It is deleted rather than left delegating, so there is no second way to do this that could
 * drift again. If you are looking for it, you want `tickActionItem`.
 */

/**
 * Changes which template this note will be written with. The summary itself is NOT rewritten
 * here -- `startSummary` does that, and the screen asks first because it costs money.
 */
export async function chooseNoteTemplate(meetingId: string, templateId: string | null): Promise<void> {
  const { error } = await getSupabase().rpc('choose_note_template', {
    p_meeting_id: meetingId,
    p_template_id: templateId,
  });
  if (error) throw error;
}

/** Asks the server to write the summary. Resolves when the server has accepted the job. */
export async function startSummary(meetingId: string): Promise<void> {
  const { error, response } = (await getSupabase().functions.invoke('summarize', { body: { meeting_id: meetingId } })) as {
    error: { message?: string } | null;
    response?: Response;
  };
  if (!error) return;
  // 409 means one is already being written (for example a double tap). That is fine.
  if (response?.status === 409) return;
  throw new Error(error.message ?? 'summarize_failed');
}

/** The summary as plain words, for the Copy button. */
export function summaryToPlainText(title: string, summary: Summary, items: ActionItem[]): string {
  const parts: string[] = [title.trim()];
  if (summary.overview) parts.push('', summary.overview);

  const section = (heading: string, lines: string[]) => {
    if (lines.length === 0) return;
    parts.push('', heading, ...lines.map((line) => `- ${line}`));
  };
  for (const one of summarySections(summary)) section(one.heading, one.items);

  if (items.length > 0) {
    parts.push('', 'Action items');
    for (const item of items) {
      const extras = [item.owner_name, item.due_text].filter((x): x is string => !!x && x.trim() !== '');
      const when = item.start_ms !== null && item.start_ms !== undefined ? formatTime(item.start_ms) : undefined;
      const tail = [...extras, ...(when ? [`at ${when}`] : [])];
      parts.push(`- [${item.done ? 'x' : ' '}] ${item.text}${tail.length > 0 ? ` (${tail.join(', ')})` : ''}`);
    }
  }
  return `${parts.join('\n')}\n`;
}
