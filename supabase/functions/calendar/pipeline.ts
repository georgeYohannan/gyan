// Deciding which meetings get a notetaker, and keeping those bookings in step with the calendar.
//
// Pure and injectable, like every other pipeline here: no Deno, no createClient, no secrets, no
// network of its own. Everything it talks to arrives as an argument, so the whole flow can be run
// in a Jest test with a stand-in database and a stand-in calendar and no network at all.
//
// THE SWITCH BLOCKS EVERYTHING, and it is checked twice on purpose: once here, so a sync that
// cannot do anything does not waste a round trip asking, and once in the database inside
// start_calendar_bot_note, which is the one that actually counts. A check in a pipeline is a
// courtesy; a check in SQL is a rule.

import {
  BOT_MESSAGES,
  deduplicationKeyFor,
  ProviderError,
  wantsBot,
  type CalendarEvent,
  type MeetingBotProvider,
  type MeetingPlatform,
} from '../_shared/meeting-bot/provider.ts';
import { platformByKey } from '../_shared/meeting-bot/platforms.ts';
import { botChatNotice, MAX_CHAT_NOTICE } from '../bot/settings.ts';

/**
 * The small part of the Supabase admin client this file uses.
 *
 * PromiseLike, not Promise, for the reason bot/pipeline.ts gives: a Supabase call is a builder
 * with a `then` method and nothing else, so `.catch(...)` on one throws at runtime while every
 * test passes (docs/decisions.md, 2026-11-20).
 */
export type Db = {
  rpc(
    name: string,
    args: Record<string, unknown>,
  ): PromiseLike<{ data: unknown; error: { message?: string } | null }>;
};

/** A connected calendar, as the database hands it over. */
export type Connection = {
  id: string;
  /** The service's own id for the calendar. Never sent to a screen; it has no use for it. */
  external_id: string;
  account_id: string;
  user_id: string;
  provider: string;
  connected_email: string;
  status: string;
  rule: 'chosen' | 'organizer' | 'any_link';
  skip_words: string[] | null;
  skip_without_outside_guests: boolean;
  consent_version: string | null;
  /**
   * WHETHER there is a consent fingerprint, not what it is. The database hands back a boolean on
   * purpose: nothing above the database has any reason to see the fingerprint, and a value that
   * never leaves SQL cannot be leaked by a screen or a log.
   */
  consent_text_hash: boolean;
  bot_enabled: boolean;
};

/** What the database says about a booking Gyan has already made for one meeting. */
export type ExistingBot = {
  meeting_id: string;
  shared_bot_key: string | null;
  phase: string;
  external_id: string | null;
  /** Decided when the bot was first asked for, and never worked out again. */
  bot_name: string | null;
  max_minutes: number | null;
};

/** One row of the Upcoming meetings screen. Built fresh each time and never stored. */
export type UpcomingMeeting = {
  id: string;
  title: string;
  startsAt: string;
  endsAt: string | null;
  platform: string | null;
  attendees: { email: string; name: string | null }[];
  /** True when the person organised it, which is what the organizer rule turns on. */
  mine: boolean;
  /** True when Gyan has a notetaker booked for it. */
  scheduled: boolean;
  /** The note that notetaker is for, so the screen can link to it once it exists. */
  noteId: string | null;
  /** How far the bot has got, when it has set off. */
  phase: string | null;
  /** True when the person turned this one on or off by hand, rather than a rule deciding. */
  chosen: 'on' | 'off' | null;
  /** Why it will or will not be recorded, in plain words, for the row to say so. */
  why: string;
};

export type Options = {
  db: Db;
  provider: MeetingBotProvider;
  /**
   * The platform rows, read fresh by the caller (prompt 15.5). A meeting whose link is on a
   * platform the founder has switched off reads as having no platform at all, so nothing is
   * booked for it -- turning Webex off has to mean off here too, not only on the screen.
   */
  platforms: MeetingPlatform[];
  apiKey: string;
  /** The display name of the person whose calendar it is, for the notice in the meeting chat. */
  askedBy: string | null;
  retentionHours: number;
  fetcher?: typeof fetch;
  now?: Date;
};

// ---------------------------------------------------------------------------
// The Upcoming meetings screen
// ---------------------------------------------------------------------------

/**
 * Every meeting with a video link in the next few weeks, and what Gyan will do about each.
 *
 * NOTHING HERE IS WRITTEN DOWN. The titles and the attendees live for the length of one screen
 * draw and are then forgotten; the only thing in Gyan's database is the on/off choice, keyed by
 * the event id (docs/decisions.md 2026-12-03).
 *
 * HOW FAR AHEAD IS NOT GYAN'S CHOICE. It asks for everything from now onwards and the service
 * answers with what it has, which its own scheduling guide puts at 28 days of future events. So
 * there is no window constant here to drift out of step with them -- the screen simply says
 * "four weeks", and that sentence lives with the other words in src/lib/calendar.ts.
 */
/**
 * The names of the people invited to ONE meeting that has already happened.
 *
 * NOTHING IS STORED, and nothing is stored by anything that calls this either. Gyan keeps no
 * calendar content at all -- not a title, not an attendee, not a link -- and the privacy policy
 * says so. This reads the event for the length of one request, hands back the names, and forgets
 * them; the only thing that ever gets written down is a name somebody then TYPES on a note.
 *
 * It is deliberately narrow, and the screen treats an empty answer as normal rather than as an
 * error. There are three ordinary reasons to get nothing back: the note did not come from a
 * calendar meeting, the calendar has since been disconnected, or the event has aged out of the
 * service's own retention. None of those is anything the person did wrong.
 */
export async function attendeeNamesForEvent(
  o: Options & { connection: Connection },
  eventId: string,
  around: Date,
): Promise<string[]> {
  // A day either side, because `from` is a floor and a meeting's own start is what we have.
  const from = new Date(around.getTime() - 24 * 60 * 60 * 1000).toISOString();
  const events = await everyEvent(o, { from });
  const found = events.find((e) => e.id === eventId);
  if (!found) return [];

  const names: string[] = [];
  for (const person of found.attendees) {
    // A NAME ONLY, NEVER AN ADDRESS. The whole point is a word somebody can put on a speaker;
    // an email address is calendar content and has no business leaving this function.
    const name = (person.name ?? '').replace(/[\r\n\t]+/g, ' ').replace(/\s{2,}/g, ' ').trim().slice(0, 80);
    if (name === '' || names.includes(name)) continue;
    names.push(name);
    if (names.length === 12) break;
  }
  return names;
}

export async function listUpcoming(
  o: Options & { connection: Connection },
): Promise<UpcomingMeeting[]> {
  const now = o.now ?? new Date();
  const events = await everyEvent(o, { from: now.toISOString() });

  // Only meetings a bot could actually join. A calendar is mostly lunch, focus time and
  // reminders, and a list of those with nothing to turn on would be a worse screen than no screen.
  const joinable = events.filter((e) => !e.isDeleted && e.meetingUrl && e.platform);
  const ids = joinable.map((e) => e.id);

  // TWO calls for the whole screen, not two per row. Asking one meeting at a time meant one
  // round trip per row -- fifty on a busy calendar, in a server function with a ceiling, on a
  // screen somebody opens every day.
  const choices = await choicesFor(o.db, o.connection.id, ids);
  const booked = await existingBotsFor(o.db, o.connection.id, ids);

  const rows: UpcomingMeeting[] = [];
  for (const event of joinable) {
    const choice = choices.get(event.id) ?? null;
    const decision = wantsBot(event, rulesFrom(o.connection), choice);
    const existing = booked.get(event.id) ?? null;
    rows.push({
      id: event.id,
      title: event.title,
      startsAt: event.startsAt,
      endsAt: event.endsAt,
      platform: event.platform,
      attendees: event.attendees,
      mine:
        !!event.organizerEmail &&
        event.organizerEmail.toLowerCase() === o.connection.connected_email.toLowerCase(),
      scheduled: !!existing,
      noteId: existing?.meeting_id ?? null,
      phase: existing?.phase ?? null,
      chosen: choice,
      why: decision.why,
    });
  }
  // Soonest first. The screen is a list of what is about to happen, not a database table.
  rows.sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt));
  return rows;
}

// ---------------------------------------------------------------------------
// Turning one meeting on and off
// ---------------------------------------------------------------------------

export type ChoiceResult =
  | { ok: true; scheduled: boolean; noteId: string | null }
  /**
   * A refusal says what the database now holds for that meeting, because the two are not the
   * same thing and the screen cannot work it out from the message.
   *
   * Some refusals happen before the choice is written -- the switch being off, no consent, a
   * cancelled meeting -- and for those `chosen` is left out and the switch goes back to where it
   * was. A refusal from the BOOKING, though, comes after the choice is saved on purpose, so the
   * next sync tries again. The switch has to stay on for those, or it would say Off about a
   * meeting that is going to record itself.
   */
  | { ok: false; code: string; message: string; chosen?: 'on' | 'off' | null };

/**
 * The person pressed Record this meeting, or pressed it again to turn it off.
 *
 * The choice is written down FIRST, and only then is the booking made or removed. That order
 * matters: if the booking fails, the choice still stands, so the next sync tries again rather than
 * the whole thing being silently forgotten.
 */
export async function setOneMeeting(
  o: Options & { connection: Connection; eventId: string; on: boolean },
): Promise<ChoiceResult> {
  if (!o.connection.bot_enabled) {
    return { ok: false, code: 'bot_not_enabled', message: BOT_MESSAGES.calendarNotEnabled };
  }
  if (o.connection.status !== 'connected') {
    return { ok: false, code: 'calendar_disconnected', message: BOT_MESSAGES.calendarDisconnected };
  }
  // A bot cannot exist without a consent behind it, and for a calendar meeting that is the
  // one-time auto-join consent. The database refuses it too; this is so the refusal has words.
  if (o.on && (!o.connection.consent_version || o.connection.consent_text_hash !== true)) {
    return { ok: false, code: 'no_consent', message: BOT_MESSAGES.calendarNoConsent };
  }

  const event = await oneEvent(o, o.eventId);
  if (!event) {
    return { ok: false, code: 'not_found', message: BOT_MESSAGES.calendarCouldNotRead };
  }
  if (o.on && (!event.meetingUrl || !event.platform)) {
    return { ok: false, code: 'no_link', message: BOT_MESSAGES.scheduleNoLink };
  }
  if (o.on && event.isDeleted) {
    return { ok: false, code: 'cancelled', message: BOT_MESSAGES.scheduleCancelled };
  }

  // `set_calendar_choice_for`, not `set_calendar_choice`: the second finds the connection from
  // auth.uid(), which is null when a server function calls. This one is handed the connection,
  // which the caller got from calendar_for_user keyed by the person's own id.
  const wrote = await o.db.rpc('set_calendar_choice_for', {
    p_connection_id: o.connection.id,
    p_event_id: event.id,
    p_ical_uid: event.icalUid,
    p_decision: o.on ? 'on' : 'off',
    p_starts_at: event.startsAt,
  });
  if (wrote.error) {
    const code = wrote.error.message ?? '';
    return { ok: false, code, message: messageForCalendarCode(code) };
  }

  if (!o.on) {
    const removed = await cancelFor(o, event);
    // The choice is already 'off' and stays that way: the next sync sees a bot that nobody wants
    // and takes it away. Leaving it on would put the notetaker straight back.
    if (!removed.ok) return { ...removed, chosen: 'off' };
    return { ok: true, scheduled: false, noteId: null };
  }

  const booked = await scheduleFor(o, event);
  if (!booked.ok) return { ...booked, chosen: 'on' };
  return { ok: true, scheduled: true, noteId: booked.noteId };
}

// ---------------------------------------------------------------------------
// The sync
// ---------------------------------------------------------------------------

export type SyncResult = {
  scheduled: number;
  cancelled: number;
  moved: number;
  skipped: number;
  /** Plain reasons, for the function log. Never a title and never an address. */
  notes: string[];
};

/**
 * The calendar has changed. Bring every booking back in step with it.
 *
 * The order inside the loop is the whole design:
 *
 *   1. Should there be a bot? One function answers that -- `wantsBot` in the provider contract --
 *      so there is one place where a rule, a choice and the two brakes are weighed against each
 *      other, and one place to test.
 *   2. Is there one already?
 *   3. Then the four cases: book it, cancel it, move it, or leave it alone.
 *
 * MOVING IS THE SUBTLE ONE. The booking key contains the meeting's start time, so a meeting that
 * moves does not get its existing booking updated -- it gets a NEW key, and the old booking is
 * left pointing at a time nobody is coming to. So the old one is removed by hand first. Getting
 * this wrong would leave a bot sitting in an empty call, costing $0.50 an hour.
 */
export async function runCalendarSync(
  o: Options & { externalId: string; since: string | null },
): Promise<SyncResult> {
  const result: SyncResult = { scheduled: 0, cancelled: 0, moved: 0, skipped: 0, notes: [] };

  const connection = await connectionFor(o.db, o.externalId);
  if (!connection) {
    result.notes.push('a calendar Gyan has no record of');
    return result;
  }

  // THE SWITCH. Nothing is scheduled for an account whose switch is off, and a sync for one is not
  // an error -- it is the feature being off, which is the default for every account.
  if (!connection.bot_enabled) {
    result.notes.push('the meeting bot switch is off for this account');
    return result;
  }
  if (connection.status !== 'connected') {
    result.notes.push(`the calendar is ${connection.status}`);
    return result;
  }
  // A connection with no auto-join consent can still have meetings turned on one at a time, but
  // only through the screen, which asks for the consent first. A sync has nobody to ask.
  if (!connection.consent_version || connection.consent_text_hash !== true) {
    result.notes.push('no auto-join consent has been given yet');
    return result;
  }

  const now = o.now ?? new Date();
  const events = await everyEvent(
    { ...o, connection },
    {
      from: o.since ? undefined : now.toISOString(),
      changedSince: o.since ?? undefined,
    },
  );
  const choices = await choicesFor(o.db, connection.id, events.map((e) => e.id));

  // Soonest first, which is what the service's own guide asks for: it keeps a burst of bookings
  // in the order they are actually needed if the rate limit bites halfway through.
  const inOrder = [...events].sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt));

  for (const event of inOrder) {
    const existing = await existingBotFor(o.db, connection.id, event.id);
    const wanted = wantsBot(event, rulesFrom(connection), choices.get(event.id) ?? null);

    // A meeting that has already started is left exactly as it is. Booking a bot for the past is
    // refused by the service anyway, and cancelling one that is in the call would throw away a
    // recording somebody is relying on.
    if (Date.parse(event.startsAt) <= now.getTime()) {
      result.skipped++;
      continue;
    }

    if (!wanted.wanted) {
      if (!existing) {
        result.skipped++;
        continue;
      }
      const cancelled = await cancelFor({ ...o, connection }, event, wanted.why);
      if (cancelled.ok) result.cancelled++;
      else result.notes.push(`could not cancel: ${cancelled.code}`);
      continue;
    }

    if (!existing) {
      const booked = await scheduleFor({ ...o, connection }, event);
      if (booked.ok) result.scheduled++;
      else result.notes.push(`could not book: ${booked.code}`);
      continue;
    }

    // Wanted, and already booked. Has the meeting moved?
    const key = deduplicationKeyFor(event.meetingUrl ?? '', event.startsAt);
    if (existing.shared_bot_key && existing.shared_bot_key !== key) {
      // The old booking first, or there would briefly be two notetakers for one meeting.
      try {
        await o.provider.unscheduleBotForEvent({
          eventId: event.id,
          apiKey: o.apiKey,
          fetcher: o.fetcher,
        });
      } catch {
        // Worth saying, not worth stopping for: booking again below is what matters, and the
        // service removes a booking for a past meeting by itself.
        result.notes.push('could not remove the old booking before moving it');
      }
      const again = await bookAt(
        { ...o, connection },
        event,
        existing.meeting_id,
        key,
        existing.bot_name,
        existing.max_minutes,
      );
      if (again.ok) result.moved++;
      else result.notes.push(`could not move: ${again.code}`);
      continue;
    }

    result.skipped++;
  }

  return result;
}

// ---------------------------------------------------------------------------
// The two things that actually change something
// ---------------------------------------------------------------------------

type BookResult = { ok: true; noteId: string | null } | { ok: false; code: string; message: string };

/**
 * Book a notetaker for a meeting that has none.
 *
 * The note and the bot row are written FIRST, in one database step that checks the switch, the
 * monthly meeting limit, the bot hours and both daily caps together -- the same single step the
 * link-pasting path uses, for the same reason: two syncs arriving at once must not both pass a cap
 * neither of them has spent against yet. Only then is money spent asking for the bot.
 */
/**
 * How long this meeting is booked for, in whole minutes, or null when the calendar does not say.
 *
 * Null is handled rather than guessed at: the database falls back to the plan's own maximum, the
 * number it used for every booking before 2026-12-04. Guessing low would let somebody book past
 * an allowance that is there to stop a bill.
 */
function expectedMinutes(event: CalendarEvent): number | null {
  if (!event.endsAt) return null;
  const from = Date.parse(event.startsAt);
  const to = Date.parse(event.endsAt);
  if (!Number.isFinite(from) || !Number.isFinite(to) || to <= from) return null;
  return Math.round((to - from) / 60000);
}

async function scheduleFor(
  o: Options & { connection: Connection },
  event: CalendarEvent,
): Promise<BookResult> {
  if (!event.meetingUrl || !event.platform) {
    return { ok: false, code: 'no_link', message: BOT_MESSAGES.scheduleNoLink };
  }
  const key = deduplicationKeyFor(event.meetingUrl, event.startsAt);
  const noteId = newId();

  const started = await o.db.rpc('start_calendar_bot_note', {
    p_meeting_id: noteId,
    p_connection_id: o.connection.id,
    p_provider: o.provider.name,
    p_platform: event.platform,
    p_meeting_url: event.meetingUrl,
    p_event_id: event.id,
    p_shared_bot_key: key,
    // The title is the one piece of calendar content that reaches the database, and only because
    // a note with no name is useless to the person it is for. It is on `meetings`, where every
    // other note's title already lives, and not in a calendar table.
    p_title: event.title,
    // The time and the length. Both are needed to reserve what this meeting will really cost
    // rather than what the plan would allow at its most expensive -- see the header of
    // supabase/migrations/20261204100000_bot_hours.sql for the four-hundred-per-cent version.
    // A time is not calendar content: no title, no attendee and no link travels with it.
    p_starts_at: event.startsAt,
    p_expected_minutes: expectedMinutes(event),
  });
  if (started.error) {
    const code = started.error.message ?? '';
    return { ok: false, code, message: messageForCalendarCode(code) };
  }
  const row = firstRow(started.data) as { bot_name?: unknown; max_minutes?: unknown } | null;
  const botName =
    typeof row?.bot_name === 'string' && row.bot_name !== '' ? row.bot_name : 'gyan Notetaker';
  const maxMinutes = typeof row?.max_minutes === 'number' ? row.max_minutes : null;

  return bookAt(o, event, noteId, key, botName, maxMinutes);
}

/** The connected calendar for one person, for the screens. */
export async function connectionForUser(db: Db, userId: string): Promise<Connection | null> {
  const got = await db.rpc('calendar_for_user', { p_user_id: userId });
  if (got.error) return null;
  return (firstRow(got.data) as Connection | null) ?? null;
}

/**
 * Ask the service for the booking, for a note that already exists.
 *
 * Separate from scheduleFor because moving a meeting needs exactly this half and not the other:
 * the note is already there, the consent is already recorded, and the caps have already been
 * spent against. Re-running the whole thing would count the meeting twice.
 */
async function bookAt(
  o: Options & { connection: Connection },
  event: CalendarEvent,
  noteId: string,
  key: string,
  botName: string | null,
  maxMinutes: number | null,
): Promise<BookResult> {
  const name = botName && botName !== '' ? botName : 'gyan Notetaker';
  const minutes = maxMinutes;
  const platform = platformByKey(event.platform, o.platforms);

  // THE NOTICE THE BOT SAYS IN THE CHAT, to everybody, and again to each late arrival. Cut to what
  // the strictest platform accepts rather than sent long and silently refused by Google Meet.
  // CLAUDE.md hard rule 8: Gyan never joins a meeting without a notice for the people in it.
  const notice = botChatNotice(name, o.askedBy).slice(0, MAX_CHAT_NOTICE);

  try {
    const { externalId } = await o.provider.scheduleBotForEvent({
      eventId: event.id,
      deduplicationKey: key,
      botName: name,
      joinAt: event.startsAt,
      maxMinutes: minutes,
      consentMessage: notice,
      // From the platform's own row. A platform that cannot carry the notice gets no chat
      // settings at all, the same as a pasted-link bot.
      chatNotice: platform?.chatNotice ?? true,
      waitingRoomSeconds: platform?.waitingRoomSeconds ?? null,
      retentionHours: o.retentionHours,
      platform: event.platform!,
      apiKey: o.apiKey,
      fetcher: o.fetcher,
    });
    await o.db.rpc('update_calendar_bot', {
      p_meeting_id: noteId,
      p_shared_bot_key: key,
      p_external_id: externalId,
      // This runs on a move as well as on a first booking, which is the whole reason the time is
      // sent here too: a meeting dragged to next week must take its reservation with it.
      p_starts_at: event.startsAt,
      p_expected_minutes: expectedMinutes(event),
    });
    return { ok: true, noteId };
  } catch (e) {
    const message = e instanceof ProviderError ? e.message : BOT_MESSAGES.scheduleFailed;
    // The note exists, so it has to be told the truth rather than left looking busy for ever.
    await o.db.rpc('fail_bot', { p_meeting_id: noteId, p_reason: message });
    return { ok: false, code: 'provider_refused', message };
  }
}

/**
 * Take the notetaker off a meeting.
 *
 * TWO DIFFERENT THINGS, depending on how far the bot has got:
 *
 *   * it has not set off yet -- the booking is removed and the note is marked failed with a plain
 *     reason. A failed note does not count against anybody's monthly meetings, which is right: no
 *     meeting was recorded.
 *   * it is already in the call -- the booking is removed AND the bot is told to leave, because
 *     removing a booking does nothing to a bot that is already sitting in a meeting.
 */
async function cancelFor(
  o: Options & { connection: Connection },
  event: CalendarEvent,
  why?: string,
): Promise<{ ok: true } | { ok: false; code: string; message: string }> {
  const existing = await existingBotFor(o.db, o.connection.id, event.id);
  if (!existing) return { ok: true };

  try {
    await o.provider.unscheduleBotForEvent({
      eventId: event.id,
      apiKey: o.apiKey,
      fetcher: o.fetcher,
    });
  } catch (e) {
    const message = e instanceof ProviderError ? e.message : BOT_MESSAGES.cancelFailed;
    return { ok: false, code: 'provider_refused', message };
  }

  // Already in the call. Removing the booking does nothing to it, so it is told to leave.
  const inTheCall = existing.phase === 'recording' || existing.phase === 'waiting';
  if (inTheCall && existing.external_id) {
    try {
      await o.provider.stopBot({
        externalId: existing.external_id,
        apiKey: o.apiKey,
        fetcher: o.fetcher,
      });
    } catch {
      // The bot leaves by itself when the call ends. Not worth failing the cancel over.
      console.error('could not make the bot leave after a cancel');
    }
  }

  await o.db.rpc('fail_bot', {
    p_meeting_id: existing.meeting_id,
    p_reason: why ? `This meeting was not recorded because ${why}.` : CANCELLED_BY_HAND,
  });
  return { ok: true };
}

export const CANCELLED_BY_HAND = 'You cancelled the notetaker for this meeting.';

// ---------------------------------------------------------------------------
// Plain words for every refusal
// ---------------------------------------------------------------------------

/**
 * The codes come from the database functions in supabase/migrations/20261203100000_calendar.sql
 * and from private.assert_bot_allowed. Each one gets its own sentence, because "no" without a
 * reason is the thing people write support emails about.
 */
export function messageForCalendarCode(code: string): string {
  if (code.includes('bot_not_enabled')) return BOT_MESSAGES.calendarNotEnabled;
  if (code.includes('bot_no_hours')) return BOT_MESSAGES.noHours;
  if (code.includes('bot_hours_used')) return BOT_MESSAGES.hoursUsed;
  if (code.includes('bot_day_cap_account')) return BOT_MESSAGES.dayCapAccount;
  if (code.includes('bot_day_cap_service')) return BOT_MESSAGES.dayCapService;
  if (code.includes('limit_reached')) {
    return 'You have used all your meetings for this month. They start again on the 1st.';
  }
  if (code.includes('no_auto_join_consent') || code.includes('no_consent')) {
    return BOT_MESSAGES.calendarNoConsent;
  }
  if (code.includes('calendar_disconnected')) return BOT_MESSAGES.calendarDisconnected;
  if (code.includes('no_calendar')) return BOT_MESSAGES.calendarNone;
  if (code.includes('bad_rule') || code.includes('bad_request')) return BOT_MESSAGES.scheduleFailed;
  if (code.includes('bad_platform')) return BOT_MESSAGES.scheduleNoLink;
  if (code.includes('not_allowed')) return 'You are not on this account.';
  if (code.includes('duplicate key')) return 'That meeting already has a notetaker.';
  return BOT_MESSAGES.scheduleFailed;
}

/** Which HTTP answer goes with a refusal, so the app can tell them apart. */
export function statusForCalendarCode(code: string): number {
  if (code.includes('bot_not_enabled') || code.includes('not_allowed')) return 403;
  if (
    code.includes('bot_no_hours') ||
    code.includes('bot_hours_used') ||
    code.includes('bot_day_cap') ||
    code.includes('limit_reached')
  ) {
    return 402;
  }
  if (code.includes('no_calendar') || code.includes('not_found')) return 404;
  if (
    code.includes('consent') ||
    code.includes('bad_request') ||
    code.includes('bad_rule') ||
    code.includes('bad_platform') ||
    code.includes('no_link') ||
    code.includes('cancelled') ||
    code.includes('calendar_disconnected')
  ) {
    return 400;
  }
  if (code.includes('duplicate key')) return 409;
  // The service behind us refused. That is not Gyan crashing, and a 500 in the log made exactly
  // that mistake look like one for a whole evening on 2026-11-30.
  if (code.includes('provider_refused')) return 502;
  return 500;
}

// ---------------------------------------------------------------------------
// Small shared pieces
// ---------------------------------------------------------------------------

function rulesFrom(connection: Connection) {
  return {
    rule: connection.rule,
    skipWords: connection.skip_words ?? [],
    skipWithoutOutsideGuests: connection.skip_without_outside_guests === true,
    connectedEmail: connection.connected_email,
  };
}

export async function connectionFor(db: Db, externalId: string): Promise<Connection | null> {
  const got = await db.rpc('calendar_for_event', { p_external_id: externalId });
  if (got.error) return null;
  return (firstRow(got.data) as Connection | null) ?? null;
}

async function existingBotFor(
  db: Db,
  connectionId: string,
  eventId: string,
): Promise<ExistingBot | null> {
  const got = await db.rpc('bot_note_for_calendar_event', {
    p_connection_id: connectionId,
    p_event_id: eventId,
  });
  if (got.error) return null;
  const row = firstRow(got.data) as ExistingBot | null;
  return row && row.meeting_id ? row : null;
}

/** Every booking Gyan already has for a screenful of meetings, keyed by the event. */
async function existingBotsFor(
  db: Db,
  connectionId: string,
  eventIds: string[],
): Promise<Map<string, ExistingBot>> {
  const out = new Map<string, ExistingBot>();
  if (eventIds.length === 0) return out;
  const got = await db.rpc('bot_notes_for_calendar_events', {
    p_connection_id: connectionId,
    p_event_ids: eventIds,
  });
  if (got.error || !Array.isArray(got.data)) return out;
  for (const row of got.data as (ExistingBot & { calendar_event_id?: unknown })[]) {
    if (typeof row.calendar_event_id !== 'string' || !row.meeting_id) continue;
    out.set(row.calendar_event_id, row);
  }
  return out;
}

async function choicesFor(
  db: Db,
  connectionId: string,
  eventIds: string[],
): Promise<Map<string, 'on' | 'off'>> {
  const out = new Map<string, 'on' | 'off'>();
  if (eventIds.length === 0) return out;
  const got = await db.rpc('calendar_choices_for', {
    p_connection_id: connectionId,
    p_event_ids: eventIds,
  });
  if (got.error || !Array.isArray(got.data)) return out;
  for (const row of got.data as { event_external_id?: unknown; decision?: unknown }[]) {
    if (typeof row.event_external_id !== 'string') continue;
    if (row.decision === 'on' || row.decision === 'off') out.set(row.event_external_id, row.decision);
  }
  return out;
}

/** Every page of events, by following the service's own cursor. */
async function everyEvent(
  o: Options & { connection: Connection },
  window: { from?: string; changedSince?: string },
): Promise<CalendarEvent[]> {
  const id = o.connection.external_id;
  if (!id) return [];
  const out: CalendarEvent[] = [];
  let next: string | null = null;
  // A hard stop, so a service that always hands a cursor back cannot hang a function.
  for (let page = 0; page < 20; page++) {
    const got = await o.provider.listCalendarEvents({
      platforms: o.platforms,
      externalId: id,
      apiKey: o.apiKey,
      from: window.from,
      changedSince: window.changedSince,
      next,
      fetcher: o.fetcher,
    });
    out.push(...got.events);
    next = got.next;
    if (!next) break;
  }
  return out;
}

/** One meeting, found by asking for the window it is in and picking it out. */
async function oneEvent(
  o: Options & { connection: Connection },
  eventId: string,
): Promise<CalendarEvent | null> {
  const now = o.now ?? new Date();
  // Back a day, because a meeting that started an hour ago can still be turned off.
  const from = new Date(now.getTime() - 24 * 3600 * 1000).toISOString();
  const events = await everyEvent(o, { from });
  return events.find((e) => e.id === eventId) ?? null;
}

/** A function that returns a table hands back an array; one that returns a row hands back a row. */
function firstRow(data: unknown): unknown {
  if (Array.isArray(data)) return data[0] ?? null;
  return data ?? null;
}

/** A new note id. The same generator src/lib/meeting-bot.ts uses, for the same reason. */
export function newId(): string {
  return crypto.randomUUID();
}
