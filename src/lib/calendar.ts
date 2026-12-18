/**
 * Connecting a calendar, and choosing which meetings Gyan joins by itself.
 *
 * The app knows nothing about which service watches the calendar, and nothing about Google's or
 * Microsoft's sign-in beyond "open this address". Every URL, scope, secret and field name lives on
 * the server (`supabase/functions/_shared/calendar/oauth.ts` and
 * `supabase/functions/_shared/meeting-bot/recall.ts`), and
 * `__tests__/one-file-names-recall-test.ts` fails if that stops being true.
 *
 * NOTHING ABOUT A MEETING IS STORED. Titles, times and attendees are read live for the length of
 * one screen draw and never written down -- not by the app and not by the server. The only thing
 * Gyan keeps is which meetings the person turned on or off (docs/decisions.md 2026-12-03).
 *
 * Nothing in here is a limit. The hours, the longest meeting and whether the feature is on at all
 * all come out of the database, which is what makes them changeable without a new release.
 */
import { Platform } from 'react-native';
import * as WebBrowser from 'expo-web-browser';

import { AUTO_JOIN_CONSENT_VERSION, autoJoinConsentFingerprint } from '@/content/bot-consent';
import { getSupabase } from '@/lib/supabase';

/** The two calendars Gyan can read. */
export const CALENDAR_PROVIDERS = ['google', 'microsoft'] as const;
export type CalendarProvider = (typeof CALENDAR_PROVIDERS)[number];

/** What a person sees each one called. Their own names for themselves. */
export const PROVIDER_LABEL: Record<CalendarProvider, string> = {
  google: 'Google Calendar',
  microsoft: 'Outlook',
};

/**
 * The three auto-join rules, in order from safest to broadest.
 *
 * 'chosen' is the default and the old behaviour exactly: nothing is recorded unless the person
 * turned that one meeting on. The other two were refused in a written decision on 2026-11-21 and
 * built on the founder's instruction on 2026-12-03, which is why the wording for each says plainly
 * what it will pick up rather than selling it.
 */
export const RULES = ['chosen', 'organizer', 'any_link'] as const;
export type Rule = (typeof RULES)[number];

export const RULE_LABEL: Record<Rule, string> = {
  chosen: 'Only meetings I turn on',
  organizer: 'Meetings I organise',
  any_link: 'Every meeting with a video link',
};

export const RULE_NOTE: Record<Rule, string> = {
  chosen: 'Nothing is recorded until you turn that meeting on. This is the safest setting.',
  organizer:
    'Gyan joins any meeting with a video link that you set up. Meetings other people invite you to are left alone.',
  any_link:
    'Gyan joins every meeting in your calendar that has a video link, including ones other people set up.',
};

/** A connected calendar, as the screens see it. */
export type CalendarConnection = {
  id: string;
  provider: CalendarProvider;
  connectedEmail: string;
  status: 'connecting' | 'connected' | 'disconnected';
  rule: Rule;
  skipWords: string[];
  skipWithoutOutsideGuests: boolean;
  /** True once the person has confirmed the auto-join notice. */
  hasConsent: boolean;
  /** False means the meeting bot switch is off for this account, so nothing can be scheduled. */
  botEnabled: boolean;
};

/** One meeting on the Upcoming list. Built fresh every time and never stored. */
export type UpcomingMeeting = {
  id: string;
  title: string;
  startsAt: string;
  endsAt: string | null;
  platform: string | null;
  attendees: { email: string; name: string | null }[];
  mine: boolean;
  scheduled: boolean;
  noteId: string | null;
  phase: string | null;
  chosen: 'on' | 'off' | null;
  why: string;
};

export const MESSAGES = {
  loadProblem: 'Gyan could not check your calendar settings. Please try again.',
  readProblem: 'Gyan could not read your calendar just now. Please try again.',
  connectProblem: 'Gyan could not start the connection. Please try again.',
  disconnectProblem: 'Gyan could not disconnect that calendar. Please try again.',
  saveProblem: 'Gyan could not save that. Please try again.',
  chooseProblem: 'Gyan could not change that meeting. Please try again.',
  none: 'No calendar is connected yet.',
  notEnabled: 'Meeting bot is switched off for this account.',
  notEnabledWhy:
    'Gyan can watch your calendar and send a notetaker to the meetings you choose. It is switched off until the wording it shows everybody in the meeting has been checked by a lawyer.',
  disconnected: 'Your calendar has disconnected. Connect it again to keep meetings joining by themselves.',
  disconnectedWhyGoogle:
    'Google ends the connection after seven days while Gyan is still in testing with Google. This stops once Gyan is published, even before the review has finished. Connecting again gives you another week.',
  needsConsent: 'Confirm the notice below before choosing a broader rule.',
  empty: 'No meetings with a video link in the next four weeks.',
  emptyWhy:
    'Gyan only lists meetings a notetaker could actually join, and only four weeks ahead. Lunch, reminders and meetings with no video link are left out.',
  visibleToEveryone:
    'Everybody in the meeting sees the notetaker by name, and it says in the chat that it is recording.',
  cancelled: 'Gyan will not join that meeting.',
  booked: 'Gyan will join that meeting.',
  waiting:
    'Turned on, but Gyan could not book a notetaker yet. It will try again when your calendar next changes, or press Try now.',
  tryNow: 'Try now',
} as const;

/** The outcome word the sign-in sends back in the address, turned into a sentence. */
export const OUTCOME_MESSAGE: Record<string, string> = {
  connected: 'Your calendar is connected.',
  cancelled: 'Nothing was connected.',
  rejected: 'That sign-in could not be checked. Please start again.',
  failed: 'Gyan could not finish connecting that calendar. Please try again.',
  not_set_up: 'That calendar is not set up yet. Tell the Gyan team.',
};

/** What this person has connected, or undefined when they have not connected anything. */
export async function getCalendar(): Promise<CalendarConnection | undefined> {
  const { data, error } = await getSupabase().rpc('get_my_calendar');
  if (error) throw new Error(MESSAGES.loadProblem);
  const row = (Array.isArray(data) ? data[0] : data) as Record<string, unknown> | null;
  if (!row || typeof row.id !== 'string') return undefined;
  return readConnection(row);
}

/**
 * The only two addresses Gyan will hand to a browser for a calendar sign-in.
 *
 * Handing an address to the operating system is the one thing this app does that reaches outside
 * it, so the address is checked HERE even though it came from Gyan's own server -- the same rule
 * `isOurDownload` follows on Settings > Data and privacy, for the same reason. If the server were
 * ever tricked into answering with somebody else's address, this is what refuses it.
 *
 * Host by host, not "ends with google.com": a suffix check matches
 * `accounts.google.com.example.net` and is how this kind of check is usually got wrong.
 */
const SIGN_IN_HOSTS = ['accounts.google.com', 'login.microsoftonline.com'] as const;

export function isCalendarSignIn(url: string): boolean {
  try {
    const asked = new URL(url);
    if (asked.protocol !== 'https:') return false;
    return (SIGN_IN_HOSTS as readonly string[]).includes(asked.hostname.toLowerCase());
  } catch {
    return false;
  }
}

/**
 * Opens the calendar's own sign-in page.
 *
 * The address is built on the server, because it carries the signed `state` that says which person
 * this sign-in belongs to -- and a state the app could build is a state anybody could build. It is
 * then checked against the two hosts above before it is opened.
 *
 * On the web the browser simply goes there; the service redirects back to the app afterwards with
 * a word in the address saying how it went. On a phone it opens in the system browser, which is
 * what both Google and Microsoft require: neither will complete a sign-in inside an app's own
 * web view, and trying is how an app gets "disallowed_useragent".
 */
export async function connectCalendar(
  which: CalendarProvider,
  returnTo = '/settings/integrations',
): Promise<{ ok: boolean; message?: string }> {
  const { data, error, response } = (await getSupabase().functions.invoke('calendar', {
    body: { action: 'start', provider: which, return_to: returnTo },
  })) as {
    data: { ok?: boolean; url?: string; message?: string } | null;
    error: { message?: string } | null;
    response?: Response;
  };

  if (error || !data?.url) {
    const said = await messageFrom(response);
    return { ok: false, message: said ?? data?.message ?? MESSAGES.connectProblem };
  }

  if (!isCalendarSignIn(data.url)) {
    // Our own server answered with something that is not a calendar sign-in. Nothing is opened.
    return { ok: false, message: MESSAGES.connectProblem };
  }

  // ON THE WEB THE PAGE ITSELF GOES THERE. It used to open a second window on every platform,
  // and the founder reported on 2026-12-17 that the new window became the screen they were
  // looking at while the one they started from sat behind it -- so coming back from Google left
  // them with two Gyans and no sign anything had happened.
  //
  // THIS IS THE SAME FIX GOOGLE SIGN-IN GOT IN PROMPT 19 and this never received. The reasoning
  // is identical: `calendar-oauth` redirects the BROWSER back to `return_to`, so a second window
  // is a second copy of the app, not a sign-in flow. One page goes to Google and comes straight
  // back; there is no window to close.
  //
  // A PHONE STILL OPENS THE SYSTEM BROWSER, and must. Google and Microsoft both refuse to
  // complete a sign-in inside an app's own web view -- that is what "disallowed_useragent" is --
  // so this is two different right answers, not one with an exception.
  if (Platform.OS === 'web' && typeof window !== 'undefined') {
    window.location.assign(data.url);
    return { ok: true };
  }
  await WebBrowser.openBrowserAsync(data.url);
  return { ok: true };
}

/** Removes Gyan's access and deletes what Gyan stored. */
export async function disconnectCalendar(): Promise<{ ok: boolean; message?: string }> {
  const { error, response } = (await getSupabase().functions.invoke('calendar', {
    body: { action: 'disconnect' },
  })) as { error: { message?: string } | null; response?: Response };
  if (!error) return { ok: true };
  const said = await messageFrom(response);
  return { ok: false, message: said ?? MESSAGES.disconnectProblem };
}

/**
 * Changes the auto-join rules.
 *
 * The consent travels with the request the first time a broad rule is chosen, as the version and a
 * fingerprint of the exact words that were on the screen. The server refuses anything that is not
 * the current pair, so an old copy of the app cannot switch on a rule that records meetings nobody
 * looked at.
 */
export async function saveRules(o: {
  rule: Rule;
  skipWords: string[];
  skipWithoutOutsideGuests: boolean;
  /** True when the person has just ticked the auto-join box on this screen. */
  consenting?: boolean;
}): Promise<{ ok: true; connection: CalendarConnection | undefined } | { ok: false; message: string }> {
  const { data, error, response } = (await getSupabase().functions.invoke('calendar', {
    body: {
      action: 'rules',
      rule: o.rule,
      skip_words: o.skipWords,
      skip_without_outside_guests: o.skipWithoutOutsideGuests,
      consent: o.consenting
        ? { version: AUTO_JOIN_CONSENT_VERSION, hash: autoJoinConsentFingerprint() }
        : undefined,
    },
  })) as {
    data: { ok?: boolean; connection?: Record<string, unknown> | null; message?: string } | null;
    error: { message?: string } | null;
    response?: Response;
  };

  if (error || data?.ok === false) {
    const said = await messageFrom(response);
    return { ok: false, message: said ?? data?.message ?? MESSAGES.saveProblem };
  }
  return {
    ok: true,
    connection: data?.connection ? readConnection(data.connection) : undefined,
  };
}

/** Every meeting a notetaker could join in the next few weeks, and what Gyan will do about each. */
export async function listUpcoming(): Promise<{
  connection: CalendarConnection | undefined;
  meetings: UpcomingMeeting[];
}> {
  const { data, error, response } = (await getSupabase().functions.invoke('calendar', {
    body: { action: 'events' },
  })) as {
    data: { ok?: boolean; connection?: Record<string, unknown> | null; meetings?: unknown; message?: string } | null;
    error: { message?: string } | null;
    response?: Response;
  };

  // NOT CONNECTED IS NOT A FAILURE. The server answers 404 for it, and treating that as "Gyan
  // could not read your calendar" put the error panel in front of somebody whose calendar was
  // simply never connected -- so the screen told them to try again instead of offering to
  // connect one. Found by tests/18-calendar.spec.ts.
  if (response?.status === 404) return { connection: undefined, meetings: [] };

  if (error || data?.ok === false) {
    const said = await messageFrom(response);
    throw new Error(said ?? data?.message ?? MESSAGES.readProblem);
  }
  return {
    connection: data?.connection ? readConnection(data.connection) : undefined,
    meetings: Array.isArray(data?.meetings) ? (data.meetings as UpcomingMeeting[]) : [],
  };
}

/** Turns one meeting on or off. */
export async function chooseMeeting(
  eventId: string,
  on: boolean,
): Promise<
  | { ok: true; scheduled: boolean; noteId: string | null }
  | { ok: false; message: string; chosen: 'on' | 'off' | null }
> {
  const { data, error, response } = (await getSupabase().functions.invoke('calendar', {
    body: { action: 'choose', event_id: eventId, on },
  })) as {
    data: {
      ok?: boolean;
      scheduled?: boolean;
      note_id?: string | null;
      message?: string;
      chosen?: 'on' | 'off' | null;
    } | null;
    error: { message?: string } | null;
    response?: Response;
  };

  if (error || data?.ok === false) {
    const refusal = await refusalFrom(response);
    return {
      ok: false,
      message: refusal.message ?? data?.message ?? MESSAGES.chooseProblem,
      chosen: refusal.chosen ?? data?.chosen ?? null,
    };
  }
  return { ok: true, scheduled: data?.scheduled === true, noteId: data?.note_id ?? null };
}

// ---------------------------------------------------------------------------
// Words for the screens
// ---------------------------------------------------------------------------

/**
 * What the Integrations row on Settings says.
 *
 * It leads with the thing people came to check -- whether anything is connected, and under which
 * rule -- so most visits end on the Settings page without opening anything.
 */
export function calendarSummary(connection: CalendarConnection | undefined): string {
  if (!connection) return 'Connect Google Calendar or Outlook so meetings join by themselves.';
  if (connection.status === 'disconnected') {
    return `${PROVIDER_LABEL[connection.provider]} has disconnected. Connect it again.`;
  }
  return `${PROVIDER_LABEL[connection.provider]}, ${connection.connectedEmail}. ${RULE_LABEL[connection.rule]}.`;
}

/** When a meeting starts, written the way somebody would say it. */
export function whenSentence(startsAt: string, now = new Date()): string {
  const at = new Date(startsAt);
  if (Number.isNaN(at.getTime())) return '';
  const time = at.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });

  const midnight = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((midnight(at) - midnight(now)) / 86_400_000);
  if (days === 0) return `Today, ${time}`;
  if (days === 1) return `Tomorrow, ${time}`;
  if (days > 1 && days < 7) {
    return `${at.toLocaleDateString(undefined, { weekday: 'long' })}, ${time}`;
  }
  return `${at.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })}, ${time}`;
}

/**
 * How many people are invited, and whether anybody is from outside.
 *
 * The count leads rather than the names: a list of eight addresses is not something anybody reads
 * off a row, and the number is what tells somebody whether this is the meeting they meant.
 */
export function attendeeSentence(meeting: UpcomingMeeting, connectedEmail: string): string {
  const count = meeting.attendees.length;
  if (count === 0) return 'Nobody else invited';
  const domain = connectedEmail.split('@')[1]?.toLowerCase() ?? '';
  const outside = meeting.attendees.filter(
    (a) => domain !== '' && a.email.split('@')[1]?.toLowerCase() !== domain,
  ).length;
  const people = count === 1 ? '1 person' : `${count} people`;
  if (outside === 0) return `${people}, all from your organisation`;
  if (outside === count) return `${people}, all outside guests`;
  return `${people}, ${outside} outside`;
}

/**
 * Is this meeting turned on but not yet booked?
 *
 * It happens when Gyan was out of bot hours, or over a daily cap, at the moment somebody pressed
 * Record. The choice is kept so the next calendar sync can book it, which means the switch is on
 * and no notetaker exists -- a real state, and one the row has to say out loud rather than let
 * somebody read as Off.
 */
export function isWaiting(meeting: UpcomingMeeting): boolean {
  return !meeting.scheduled && meeting.chosen === 'on';
}

/** Whether the Record switch is on: what the person asked for, not what Gyan managed. */
export function isOn(meeting: UpcomingMeeting): boolean {
  return meeting.scheduled || meeting.chosen === 'on';
}

/** What one row says Gyan is going to do. Reads as a sentence, not a status code. */
export function rowSentence(meeting: UpcomingMeeting): string {
  if (meeting.scheduled) return 'A notetaker is booked for this meeting.';
  // Turned on, and Gyan could not book it. Said plainly, because the row used to read
  // "Not recording: you turned this meeting on", which is two true halves and a contradiction.
  if (isWaiting(meeting)) return MESSAGES.waiting;
  // The server already worked out why, in plain words, so the screen never has to guess.
  return `Not recording: ${meeting.why}.`;
}

function readConnection(row: Record<string, unknown>): CalendarConnection {
  const rule = RULES.includes(row.rule as Rule) ? (row.rule as Rule) : 'chosen';
  const status =
    row.status === 'connected' || row.status === 'connecting' ? row.status : 'disconnected';
  return {
    id: typeof row.id === 'string' ? row.id : '',
    provider: row.provider === 'microsoft' ? 'microsoft' : 'google',
    connectedEmail: typeof row.connected_email === 'string' ? row.connected_email : '',
    status,
    rule,
    skipWords: Array.isArray(row.skip_words)
      ? (row.skip_words as unknown[]).filter((w): w is string => typeof w === 'string')
      : [],
    skipWithoutOutsideGuests: row.skip_without_outside_guests === true,
    hasConsent: row.has_consent === true,
    // Anything other than a definite true is off. Forgetting the setting keeps the feature shut,
    // the same way round src/lib/meeting-bot.ts reads the switch.
    botEnabled: row.bot_enabled === true,
  };
}

/**
 * A server function answers a refusal with a plain message in the body, and supabase-js turns any
 * non-2xx into an error without handing the body over. So the body is read off the response.
 */
async function messageFrom(response: Response | undefined): Promise<string | undefined> {
  return (await refusalFrom(response)).message;
}

/**
 * A refusal, read off the response: the plain words, and what the database kept.
 *
 * `chosen` is the half that matters for a switch. A booking Gyan could not make yet is still
 * saved, so the switch must stay on; a refusal that saved nothing must put it back. Only the
 * server knows which happened, so it says.
 */
async function refusalFrom(
  response: Response | undefined,
): Promise<{ message?: string; chosen?: 'on' | 'off' | null }> {
  if (!response) return {};
  try {
    const body = (await response.clone().json()) as { message?: unknown; chosen?: unknown };
    return {
      message: typeof body.message === 'string' && body.message !== '' ? body.message : undefined,
      chosen: body.chosen === 'on' || body.chosen === 'off' ? body.chosen : null,
    };
  } catch {
    return {};
  }
}
