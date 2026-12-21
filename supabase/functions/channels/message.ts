// BUILDING THE POST, from what the database handed back.
//
// PURE: no network, no database, no keys, no clock of its own. That is what lets the preview on
// screen and the thing actually posted come from ONE call. If the screen built its own preview
// the two would agree on the day they were written and drift the first time either changed, and
// the failure mode is the worst kind -- somebody approves one message and a different one goes
// into a room full of people.
//
// THE PRIVACY SETTING IS APPLIED HERE AND NOWHERE ELSE. `account_privacy.email_summaries` is the
// switch from prompt 11: with it off, a recap email carries only the title, the date and a link.
// A channel post is the same promise to the same people, so it obeys the same switch -- and
// because this is the only place a post is assembled, there is no second path that could forget.

import type { ChannelPost } from '../_shared/channels/index.ts';

export type Claimed = {
  note_title: string | null;
  note_date: string;
  duration_seconds: number | null;
  overview: string | null;
  action_items: { text: string; owner: string | null; due: string | null }[] | null;
  summaries_allowed: boolean;
};

/** "Mon 5 Jan", the same shape the recap email uses, so the two read as one product. */
export function plainDate(when: string): string {
  const date = new Date(when);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString('en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  });
}

/** "48 min", or "1 h 04 min" past the hour. Empty when nothing was recorded -- a pasted note. */
export function plainLength(seconds: number | null): string {
  if (!seconds || seconds <= 0) return '';
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} min`;
  return `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, '0')} min`;
}

export function noteUrlFor(appUrl: string, meetingId: string): string {
  return `${appUrl.replace(/\/+$/, '')}/note/${meetingId}`;
}

export function buildPost(
  claimed: Claimed,
  meetingId: string,
  appUrl: string,
): ChannelPost {
  const held = claimed.summaries_allowed === false;
  return {
    // A note can genuinely have no title -- it is filled in by the AI and the person may have
    // cleared it -- and a post headed "null" is worse than one headed with a plain fallback.
    title: (claimed.note_title ?? '').trim() || 'A note in gyan',
    when: plainDate(claimed.note_date),
    howLong: plainLength(claimed.duration_seconds),
    // Both of these are OMITTED, not emptied, when the setting is on. An empty string would draw
    // an empty paragraph into the card and quietly say "this meeting had no summary".
    overview: held ? undefined : (claimed.overview ?? '').trim() || undefined,
    actionItems: held
      ? undefined
      : (claimed.action_items ?? []).map((item) => ({
          text: item.text,
          owner: item.owner ?? undefined,
          due: item.due ?? undefined,
        })),
    noteUrl: noteUrlFor(appUrl, meetingId),
    heldBack: held,
  };
}
