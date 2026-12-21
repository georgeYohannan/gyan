import { getSupabase } from '@/lib/supabase';

/**
 * To-dos, across every note rather than inside one.
 *
 * This is the only list in Gyan that is not a list of notes, and the one thing it has in common
 * with Home is how it narrows: a row of pills answering ONE question -- which of my work am I
 * looking at -- rather than several switches that can disagree with each other. That reasoning is
 * `src/components/notes/filter-bar.tsx`'s and it is why the pills there and here are one
 * component rather than two.
 *
 * WHAT AN OWNER IS. An action item carries two: `ownerName` is what somebody SAID in the meeting
 * ("Priya"), and `ownerUserId` is the person on this account Gyan will actually remind. They sit
 * side by side rather than one replacing the other, because the transcript is never rewritten --
 * the same rule speaker names follow. An item nobody has been picked for is reminded to whoever
 * made the note, which is the founder's choice of 2026-12-21 over reminding nobody: the items
 * nobody claimed are exactly the ones that get forgotten.
 */

export type ActionScope = 'open' | 'mine' | 'soon' | 'overdue' | 'done';

export const SCOPE_LABEL: Record<ActionScope, string> = {
  open: 'Open',
  mine: 'Mine',
  soon: 'Due soon',
  overdue: 'Overdue',
  done: 'Done',
};

/**
 * What a screen reader says, which is NOT what the pill says.
 *
 * "Overdue" alone is also the word on a row's date and in the count line above the list. Three
 * unrelated things answering to one name is unusable by voice, so the pills say what pressing
 * them DOES -- exactly as the quick filters on Home do.
 */
export const SCOPE_SPOKEN: Record<ActionScope, string> = {
  open: 'Show everything still to do',
  mine: 'Show only what is mine',
  soon: 'Show what is due soon',
  overdue: 'Show what is overdue',
  done: 'Show what is done',
};

export const SCOPE_ORDER: readonly ActionScope[] = ['open', 'mine', 'soon', 'overdue', 'done'];

export type ActionItem = {
  id: string;
  meetingId: string;
  noteTitle: string;
  text: string;
  ownerUserId: string | null;
  /** The real person's name, when one has been picked. */
  ownerDisplayName: string | null;
  /** What somebody said in the meeting. Kept whatever happens. */
  ownerName: string | null;
  dueDate: string | null;
  dueText: string | null;
  startMs: number | null;
  done: boolean;
  edited: boolean;
};

export type ActionPage = { items: ActionItem[]; total: number };

export type ActionCounts = { open: number; overdue: number; mine: number };

export type ActionView = {
  scope: ActionScope;
  owner: string | null;
  unassigned: boolean;
  from: string | null;
  to: string | null;
};

export const EMPTY_VIEW: ActionView = {
  scope: 'open',
  owner: null,
  unassigned: false,
  from: null,
  to: null,
};

export const PAGE_SIZE = 30;

export const MESSAGES = {
  loadProblem: 'Gyan could not read your to-dos just now.',
  tickProblem: 'Gyan could not save that just now.',
  editProblem: 'Gyan could not save that change just now.',
  notOnAccount: 'That person is not on your account.',
  empty: 'Nothing to do. To-dos appear here when somebody agrees to something in a meeting.',
  emptyFiltered: 'Nothing matches. Try a different filter.',
} as const;

export function isScope(value: unknown): value is ActionScope {
  return typeof value === 'string' && (SCOPE_ORDER as readonly string[]).includes(value);
}

/** The filters in the web address, so a refresh or a shared link opens the same list. */
export const VIEW_KEYS = ['scope', 'owner', 'unassigned', 'from', 'to'] as const;

export function viewToParams(view: ActionView): Record<string, string | undefined> {
  return {
    // Anything at its default is left OUT, so an untouched hub stays at a clean /action-items.
    scope: view.scope === EMPTY_VIEW.scope ? undefined : view.scope,
    owner: view.owner ?? undefined,
    unassigned: view.unassigned ? '1' : undefined,
    from: view.from ?? undefined,
    to: view.to ?? undefined,
  };
}

export function viewFromParams(params: Record<string, string | string[] | undefined>): ActionView {
  const one = (name: string): string | undefined => {
    const value = params[name];
    const text = Array.isArray(value) ? value[0] : value;
    return typeof text === 'string' && text !== '' ? text : undefined;
  };
  const scope = one('scope');
  return {
    // Anything unrecognised is DROPPED rather than refused, so an old link still opens a list.
    scope: isScope(scope) ? scope : EMPTY_VIEW.scope,
    owner: one('owner') ?? null,
    unassigned: one('unassigned') === '1',
    from: one('from') ?? null,
    to: one('to') ?? null,
  };
}

export function isEmptyView(view: ActionView): boolean {
  return (
    view.scope === EMPTY_VIEW.scope &&
    view.owner === null &&
    !view.unassigned &&
    view.from === null &&
    view.to === null
  );
}

/** How many filters beyond the pill are on, for the Filters button's own count. */
export function filterCount(view: ActionView): number {
  let count = 0;
  if (view.owner) count += 1;
  if (view.unassigned) count += 1;
  if (view.from || view.to) count += 1;
  return count;
}

type Row = {
  id: string;
  meeting_id: string;
  note_title: string | null;
  item_text: string;
  owner_user_id: string | null;
  owner_display_name: string | null;
  owner_name: string | null;
  due_date: string | null;
  due_text: string | null;
  start_ms: number | null;
  done: boolean;
  edited: boolean;
  total: number;
};

export async function listActionItems(view: ActionView, offset = 0): Promise<ActionPage> {
  const { data, error } = await getSupabase().rpc('list_action_items', {
    p_scope: view.scope,
    p_owner: view.owner,
    p_unassigned: view.unassigned,
    p_from: view.from,
    p_to: view.to,
    p_limit: PAGE_SIZE,
    p_offset: offset,
  });
  if (error) throw new Error(MESSAGES.loadProblem);

  const rows = (data ?? []) as Row[];
  return {
    items: rows.map((row) => ({
      id: row.id,
      meetingId: row.meeting_id,
      // A note can genuinely have no title, and "Untitled note" beats an empty row.
      noteTitle: (row.note_title ?? '').trim() || 'Untitled note',
      text: row.item_text,
      ownerUserId: row.owner_user_id,
      ownerDisplayName: row.owner_display_name,
      ownerName: row.owner_name,
      dueDate: row.due_date,
      dueText: row.due_text,
      startMs: row.start_ms,
      done: row.done === true,
      edited: row.edited === true,
    })),
    // The total comes back on every row and is the same on each; an empty page means zero.
    total: rows[0]?.total ?? 0,
  };
}

export async function countActionItems(): Promise<ActionCounts> {
  const { data, error } = await getSupabase().rpc('count_action_items');
  if (error) throw new Error(MESSAGES.loadProblem);
  const row = (Array.isArray(data) ? data[0] : data) as
    | { open_count: number; overdue_count: number; mine_count: number }
    | undefined;
  return {
    open: row?.open_count ?? 0,
    overdue: row?.overdue_count ?? 0,
    mine: row?.mine_count ?? 0,
  };
}

export async function tickActionItem(id: string, done: boolean): Promise<void> {
  const { error } = await getSupabase().rpc('tick_action_item', { p_id: id, p_done: done });
  if (error) throw new Error(MESSAGES.tickProblem);
}

/**
 * Change who a to-do is for, or when it is due.
 *
 * AN ABSENT ARGUMENT MEANS LEAVE IT ALONE, and clearing is asked for out loud with its own flag.
 * Without that, there would be no way to say "nobody" at all, because null already means
 * "unchanged" -- the same shape `save_account_privacy` uses for its three settings.
 */
export async function setActionItem(
  id: string,
  changes: { ownerUserId?: string | null; dueDate?: string | null },
): Promise<void> {
  const { error } = await getSupabase().rpc('set_action_item', {
    p_id: id,
    p_owner_user_id: changes.ownerUserId ?? null,
    p_due_date: changes.dueDate ?? null,
    p_clear_owner: changes.ownerUserId === null,
    p_clear_due: changes.dueDate === null,
  });
  if (error) {
    throw new Error(
      error.message.includes('not_on_this_account') ? MESSAGES.notOnAccount : MESSAGES.editProblem,
    );
  }
}

/** "overdue by 3 days", "due today", "due Fri 9 Jan", or the words somebody actually said. */
export function dueLabel(item: Pick<ActionItem, 'dueDate' | 'dueText'>, today = new Date()): string {
  if (!item.dueDate) {
    // Falls back to what was SAID when no real date was ever set: "by Friday" is less use than a
    // date and far more use than nothing.
    return (item.dueText ?? '').trim() || 'No date';
  }
  const due = new Date(`${item.dueDate}T00:00:00Z`);
  if (Number.isNaN(due.getTime())) return 'No date';
  const start = new Date(
    Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate()),
  );
  const days = Math.round((due.getTime() - start.getTime()) / 86_400_000);
  if (days < 0) return days === -1 ? 'overdue by a day' : `overdue by ${-days} days`;
  if (days === 0) return 'due today';
  if (days === 1) return 'due tomorrow';
  return `due ${due.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })}`;
}

export function isOverdue(item: Pick<ActionItem, 'dueDate' | 'done'>, today = new Date()): boolean {
  if (item.done || !item.dueDate) return false;
  return item.dueDate < today.toISOString().slice(0, 10);
}

/** Who to show beside a to-do: the real person if one is picked, else what was said. */
export function ownerLabel(item: Pick<ActionItem, 'ownerDisplayName' | 'ownerName'>): string {
  const real = (item.ownerDisplayName ?? '').trim();
  if (real) return real;
  const said = (item.ownerName ?? '').trim();
  // "said Priya" rather than just "Priya", because the two are different kinds of fact and the
  // difference decides whether a reminder can reach anybody.
  return said ? `said ${said}` : 'No owner yet';
}
