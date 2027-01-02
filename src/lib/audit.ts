import { getSupabase } from '@/lib/supabase';

/**
 * The record of what has happened on an account: who did what, to which note, and when.
 *
 * Only the account owner can read it, and the database enforces that -- this file just asks.
 * Nothing here ever holds the words of a meeting; the log is ids and fixed facts only, which
 * is why a row has to be turned into a sentence on the way out.
 */

/** The things that get written down. The database refuses anything not on this list. */
export type AuditAction =
  | 'sign_in'
  | 'note_view'
  | 'note_export'
  | 'note_share'
  | 'note_delete'
  | 'settings_change'
  | 'team_change'
  | 'account_delete'
  | 'retention_delete'
  | 'consent_accept'
  | 'two_factor_on'
  | 'two_factor_off'
  | 'data_export'
  // Connecting a calendar, and disconnecting it (prompt 15). These three things move together:
  // this union, `sentenceFor` below, and the `audit_log.action` check constraint in
  // supabase/migrations/20261203100000_calendar.sql. A word in one and not the others is either
  // a row the database refuses to write or a row the screen cannot read.
  | 'calendar_connect'
  | 'calendar_disconnect'
  // Share links (prompt 20). `note_share` already existed and means "emailed a recap", so these
  // get their own words rather than being folded into it -- a sentence that cannot tell an
  // email to a colleague apart from a public link is no use to the person reading the record.
  // `share_view` is the only action in Gyan with NOBODY behind it: a shared page has no login,
  // so there is no actor and `sentenceFor` says so rather than inventing one.
  | 'share_create'
  | 'share_view'
  | 'share_revoke'
  // Slack and Teams, and editing a to-do (prompt 22). Same three places as always: this union,
  // `sentenceFor` below, and the check constraint in
  // supabase/migrations/20261221100000_channels_and_action_items.sql.
  //
  // `channel_post` is the one worth having. A post goes into a room full of people, including
  // people with no Gyan account, and an automatic one happens with nobody pressing anything --
  // so "did a summary of that meeting leave this workspace, and did somebody choose it" is
  // exactly the question this record exists to answer.
  | 'channel_connect'
  | 'channel_disconnect'
  | 'channel_post'
  | 'action_item_change'
  // Nobody is signed in for this one: it is the link at the bottom of a reminder email.
  | 'reminder_unsubscribe'
  // Access codes and free plan grants (prompt 22.5). Same three places as always: this union,
  // `sentenceFor` below, and the check constraint in
  // supabase/migrations/20261231220000_access_codes_and_grants.sql.
  //
  // THREE OF THESE HAVE NOBODY BEHIND THEM, like `share_view`. A code is used while an account
  // is being created, so the person exists only halfway through the row being written. A
  // `waitlist_join` is somebody with no account at all, and `grant_end` is written by a nightly
  // job. `sentenceFor` says so rather than inventing an actor.
  //
  // NO SEMICOLON ANYWHERE IN THIS COMMENT, and that is not a style note. The pairing test in
  // __tests__/calendar-pipeline-test.ts reads this union by slicing to the first semicolon, so
  // one inside a comment hides every word after it and the test then reports that the database
  // allows actions the app has never heard of.
  //
  // `access_code_create` and `access_code_revoke` are the founder's own actions and carry no
  // account, so they never appear on anybody's Security screen -- they are there for the day
  // somebody asks which codes were made, and when.
  | 'access_code_create'
  | 'access_code_use'
  | 'access_code_revoke'
  | 'grant_start'
  | 'grant_end'
  | 'waitlist_join'
  | 'waitlist_invite'
  // An account that was made while Gyan was invite-only, with no code, and was therefore born
  // locked -- and has now typed one. Separate from access_code_use, which says a code was spent:
  // this one says a locked account became a working one, which is the event worth finding later.
  | 'account_admitted';

export type AuditEntry = {
  id: number;
  action: AuditAction;
  actorName: string;
  isYou: boolean;
  noteTitle: string | null;
  detail: Record<string, unknown>;
  at: string;
};

/** How many to show at once. More arrive when somebody asks for them. */
export const AUDIT_PAGE_SIZE = 25;

/**
 * Turns one row into a sentence.
 *
 * Written from the reader's side: what somebody DID, in the words a person would use.
 * "changed a setting" rather than "settings_change", and never the name of a database column.
 */
export function sentenceFor(entry: AuditEntry): string {
  const who = entry.isYou ? 'You' : entry.actorName;
  switch (entry.action) {
    case 'sign_in':
      return `${who} signed in`;
    case 'note_view':
      return `${who} opened a note`;
    case 'note_export':
      return `${who} exported a note`;
    case 'note_share':
      return `${who} emailed a recap`;
    case 'note_delete':
      return `${who} deleted a note`;
    case 'settings_change':
      return `${who} changed ${settingName(entry.detail)}`;
    case 'team_change':
      return `${who} changed who is on the team`;
    case 'account_delete':
      return `${who} deleted an account`;
    case 'retention_delete':
      // Nobody did this one: it happened because of the keeping time.
      return `A note was deleted automatically, after ${keepingTime(entry.detail)}`;
    case 'consent_accept':
      return `${who} agreed to the recording notice`;
    case 'two_factor_on':
      return `${who} turned on two-factor sign in`;
    case 'two_factor_off':
      return `${who} turned off two-factor sign in`;
    case 'data_export':
      return `${who} downloaded a copy of their data`;
    case 'calendar_connect':
      // WHICH service, never which mailbox. The record holds no contact details, and a connected
      // address is a contact detail.
      return `${who} connected ${calendarName(entry.detail)}`;
    case 'calendar_disconnect':
      return `${who} disconnected ${calendarName(entry.detail)}`;
    case 'share_create':
      return `${who} made a share link${entry.detail.include_transcript ? ', with the transcript' : ', without the transcript'}`;
    case 'share_view':
      // No actor on purpose. Whoever opened it has no Gyan login, and Gyan deliberately keeps
      // nothing about them -- no address, no browser, no country.
      return 'Somebody opened a share link';
    case 'share_revoke':
      return `${who} turned off a share link`;
    case 'channel_connect':
      // WHICH service, never which channel. A private channel's name is close enough to a
      // contact detail, and the record holds none.
      return `${who} connected ${channelName(entry.detail)}`;
    case 'channel_disconnect':
      return `${who} disconnected ${channelName(entry.detail)}`;
    case 'channel_post': {
      // An automatic post has nobody behind it, so it does not say "You" -- the actor on the row
      // is the account owner, and saying they posted it would be untrue in the one case somebody
      // reading this record is most likely to be checking.
      const start = entry.detail.auto
        ? `A note was posted to ${channelName(entry.detail)} automatically`
        : `${who} posted a note to ${channelName(entry.detail)}`;
      return entry.detail.held_back ? `${start}, without the summary` : start;
    }
    case 'action_item_change':
      return `${who} changed ${actionItemChange(entry.detail)} on a to-do`;
    case 'reminder_unsubscribe':
      return `${who} turned reminders off from an email`;
    case 'access_code_create':
      return `${who} made an access code`;
    case 'access_code_use':
      return 'An access code was used to join';
    case 'access_code_revoke':
      return `${who} revoked an access code`;
    case 'grant_start':
      return 'This account was given a paid plan, free of charge';
    case 'grant_end':
      return 'A warning was sent about the free plan ending';
    case 'waitlist_join':
      return 'Somebody joined the waitlist';
    case 'waitlist_invite':
      return `${who} invited somebody from the waitlist`;
    case 'account_admitted':
      return 'This account was let in with an access code';
    default:
      return `${who} did something`;
  }
}

/** "Slack" or "Microsoft Teams", and never the channel. */
function channelName(detail: Record<string, unknown>): string {
  if (detail.service === 'slack') return 'Slack';
  if (detail.service === 'teams') return 'Microsoft Teams';
  return 'a channel';
}

/** Which half of a to-do moved, without ever saying what the to-do says. */
function actionItemChange(detail: Record<string, unknown>): string {
  const owner = detail.owner_set === true || detail.owner_cleared === true;
  const due = detail.due_set === true || detail.due_cleared === true;
  if (owner && due) return 'who it is for and when it is due';
  if (owner) return 'who it is for';
  if (due) return 'when it is due';
  return 'something';
}

function settingName(detail: Record<string, unknown>): string {
  switch (detail.setting) {
    case 'retention_days':
      return 'how long notes are kept';
    case 'email_summaries':
      return 'what emails may carry';
    case 'inactivity_minutes':
      return 'the automatic sign out time';
    case 'calendar_rule':
      return 'when Gyan joins meetings by itself';
    case 'sharing_allowed':
      return 'whether notes may be shared by link';
    case 'auto_post':
      return 'whether notes post to a channel by themselves';
    default:
      return 'a setting';
  }
}

/** Which calendar service, in the words a person would use. Never the mailbox. */
function calendarName(detail: Record<string, unknown>): string {
  if (detail.provider === 'google') return 'Google Calendar';
  if (detail.provider === 'microsoft') return 'Outlook';
  return 'a calendar';
}

function keepingTime(detail: Record<string, unknown>): string {
  const days = Number(detail.retention_days);
  return Number.isFinite(days) && days > 0 ? `${days} days` : 'its keeping time';
}

/**
 * "2 hours ago". Written by hand rather than with a locale, so it reads the same wherever
 * it runs and a test can be sure of it.
 */
export function timeAgo(when: string, now: Date = new Date()): string {
  const then = new Date(when);
  if (Number.isNaN(then.getTime())) return '';
  const seconds = Math.max(0, Math.round((now.getTime() - then.getTime()) / 1000));
  if (seconds < 60) return 'just now';
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return minutes === 1 ? '1 minute ago' : `${minutes} minutes ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return hours === 1 ? '1 hour ago' : `${hours} hours ago`;
  const days = Math.round(hours / 24);
  if (days < 30) return days === 1 ? 'yesterday' : `${days} days ago`;
  const months = Math.round(days / 30);
  if (months < 12) return months === 1 ? '1 month ago' : `${months} months ago`;
  const years = Math.round(months / 12);
  return years === 1 ? '1 year ago' : `${years} years ago`;
}

/** Reads a page of the log. `before` continues from the oldest row already shown. */
export async function listAudit(
  options: { before?: string; myUserId?: string } = {},
): Promise<{ entries?: AuditEntry[]; error?: string }> {
  const { data, error } = await getSupabase().rpc('list_audit_log', {
    p_limit: AUDIT_PAGE_SIZE,
    p_before: options.before ?? null,
  });

  if (error) {
    const message = error.message ?? '';
    if (message.includes('not_owner')) return { error: 'not_owner' };
    return { error: 'Gyan could not read the record just now. Please try again.' };
  }

  const rows = (data ?? []) as {
    id: number;
    action: string;
    actor_user_id: string | null;
    actor_name: string;
    meeting_title: string | null;
    detail: Record<string, unknown> | null;
    created_at: string;
  }[];

  return {
    entries: rows.map((row) => ({
      id: row.id,
      action: row.action as AuditAction,
      actorName: row.actor_name,
      isYou: !!options.myUserId && row.actor_user_id === options.myUserId,
      noteTitle: row.meeting_title,
      detail: row.detail ?? {},
      at: row.created_at,
    })),
  };
}

/**
 * Writes down something the person just did. Fire and forget on purpose: the record is
 * worth having, and never worth stopping somebody from using the app over.
 */
export async function recordMyAction(
  action:
    | 'sign_in'
    | 'note_view'
    | 'consent_accept'
    | 'note_export'
    // Added 2026-12-22. Both have been allowed words on `audit_log` since the table was built on
    // 2026-11-21 and NOTHING HAD EVER WRITTEN ONE -- while docs/security/audit-1.md said, of
    // two-factor sign in, "Turning it on and off is written to the audit log". It was not, and a
    // security document must not contain a sentence like that. It does now.
    | 'two_factor_on'
    | 'two_factor_off',
  meetingId?: string,
): Promise<void> {
  try {
    await getSupabase().rpc('record_my_action', { p_action: action, p_meeting_id: meetingId ?? null });
  } catch {
    /* nothing to do, and nothing worth interrupting anybody for */
  }
}
