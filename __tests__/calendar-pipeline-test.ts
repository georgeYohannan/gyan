/**
 * @jest-environment node
 */
/**
 * Deciding which meetings get a notetaker, and keeping those bookings in step with the calendar.
 *
 * This is the file that holds the feature honest. Six things are proved here rather than read:
 *
 *   1. THE SWITCH BLOCKS EVERYTHING. A sync for an account whose meeting_bot switch is off books
 *      nothing, cancels nothing and asks the service nothing. That is the hard rule from the
 *      brief, and it is the first test below.
 *   2. The SAFEST RULE IS THE DEFAULT. A freshly connected calendar records nothing by itself.
 *   3. A BOT CANNOT EXIST WITHOUT A CONSENT. A connection with no auto-join consent schedules
 *      nothing, however broad its rule.
 *   4. A MEETING THAT MOVES has its old booking removed before the new one is made. The booking
 *      key contains the start time, so without that the old bot would sit in an empty call at
 *      $0.50 an hour.
 *   5. A CANCELLED MEETING takes its bot with it, and a bot already IN the call is told to leave
 *      as well -- removing a booking does nothing to a bot that has already joined.
 *   6. NOTHING IS WRITTEN DOWN. No title, no attendee and no meeting URL reaches the database
 *      except the note's own title, which is where every note's title already lives.
 *
 * No network call is made: a stand-in database and a stand-in calendar answer everything.
 */
import { PLATFORM_ROWS, rowsWithOff } from '../__mocks__/platform-rows';
import { readPlatforms } from '../supabase/functions/_shared/meeting-bot/platforms';
import {
  CANCELLED_BY_HAND,
  listUpcoming,
  messageForCalendarCode,
  runCalendarSync,
  setOneMeeting,
  statusForCalendarCode,
  type Connection,
} from '../supabase/functions/calendar/pipeline';
import {
  BOT_MESSAGES,
  deduplicationKeyFor,
  ProviderError,
  type CalendarEvent,
  type MeetingBotProvider,
} from '../supabase/functions/_shared/meeting-bot/provider';

const CAL = 'cal-abc-123';
const CONNECTION = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const ACCOUNT = '11111111-1111-4111-8111-111111111111';
const USER = '22222222-2222-4222-8222-222222222222';
const NOTE = '33333333-3333-4333-8333-333333333333';
const LINK = 'https://meet.google.com/abc-defg-hij';
const NOW = new Date('2026-12-03T08:00:00Z');
const SOON = '2026-12-04T09:00:00Z';

function connection(over: Partial<Connection> = {}): Connection {
  return {
    id: CONNECTION,
    external_id: CAL,
    account_id: ACCOUNT,
    user_id: USER,
    provider: 'google',
    connected_email: 'sam@example.com',
    status: 'connected',
    rule: 'chosen',
    skip_words: [],
    skip_without_outside_guests: false,
    consent_version: 'a1',
    consent_text_hash: true,
    bot_enabled: true,
    ...over,
  };
}

function event(over: Partial<CalendarEvent> = {}): CalendarEvent {
  return {
    id: 'event-1',
    icalUid: 'uid-1',
    title: 'Weekly catch-up',
    startsAt: SOON,
    endsAt: '2026-12-04T09:30:00Z',
    meetingUrl: LINK,
    platform: 'meet',
    attendees: [
      { email: 'sam@example.com', name: 'Sam Carter' },
      { email: 'guest@other.com', name: null },
    ],
    organizerEmail: 'sam@example.com',
    isDeleted: false,
    bots: [],
    ...over,
  };
}

/** A database that answers what it is told and remembers what it was asked. */
function fakeDb(
  answers: Record<string, { data?: unknown; error?: { message: string } }> = {},
  conn: Connection | null = connection(),
) {
  const calls: { name: string; args: Record<string, unknown> }[] = [];
  const defaults: Record<string, { data?: unknown; error?: { message: string } }> = {
    calendar_for_event: { data: conn ? [conn] : [] },
    calendar_for_user: { data: conn ? [conn] : [] },
    calendar_choices_for: { data: [] },
    bot_note_for_calendar_event: { data: [] },
    bot_notes_for_calendar_events: { data: [] },
    set_calendar_choice_for: { data: null },
    start_calendar_bot_note: { data: [{ bot_name: 'gyan Notetaker (Sam Carter)', max_minutes: 60 }] },
    update_calendar_bot: { data: null },
    fail_bot: { data: null },
  };
  return {
    calls,
    db: {
      rpc(name: string, args: Record<string, unknown>) {
        calls.push({ name, args });
        const given = answers[name] ?? defaults[name] ?? {};
        return Promise.resolve({ data: given.data ?? null, error: given.error ?? null });
      },
    },
  };
}

function fakeProvider(over: Partial<MeetingBotProvider> = {}, events: CalendarEvent[] = [event()]) {
  const asked: { what: string; detail?: unknown }[] = [];
  const base: MeetingBotProvider = {
    name: 'test-service',
    usdPerHour: 0.5,
    startBot: async () => ({ externalId: 'bot-1' }),
    stopBot: async (o) => {
      asked.push({ what: 'stopBot', detail: o.externalId });
    },
    verifyEvent: async () => ({ kind: 'ignore', why: 'not used here' }),
    findAudio: async () => ({ audio: null, everRecorded: false }),
    deleteRecording: async () => undefined,
    connectCalendar: async () => ({ externalId: CAL, status: 'connected', email: null }),
    retrieveCalendar: async () => ({ externalId: CAL, status: 'connected', email: null }),
    deleteCalendar: async () => undefined,
    listCalendarEvents: async (o) => {
      asked.push({ what: 'listCalendarEvents', detail: { from: o.from, changedSince: o.changedSince } });
      return { events, next: null };
    },
    scheduleBotForEvent: async (r) => {
      asked.push({ what: 'scheduleBotForEvent', detail: r.deduplicationKey });
      return { externalId: 'bot-7' };
    },
    unscheduleBotForEvent: async (o) => {
      asked.push({ what: 'unscheduleBotForEvent', detail: o.eventId });
      return undefined;
    },
    verifyCalendarEvent: async () => ({ kind: 'ignore', why: 'not used here' }),
    ...over,
  };
  return { provider: base, asked };
}

const options = (over: Record<string, unknown> = {}) => ({
  apiKey: 'test-key',
  askedBy: 'Sam Carter',
  // Which platforms a bot may be sent to is a table since prompt 15.5, read fresh on every sync.
  platforms: readPlatforms(PLATFORM_ROWS),
  retentionHours: 24,
  now: NOW,
  ...over,
});

// ---------------------------------------------------------------------------
// The switch
// ---------------------------------------------------------------------------

describe('the switch blocks everything', () => {
  test('a sync for an account whose switch is off asks the service nothing at all', async () => {
    const { db, calls } = fakeDb({}, connection({ bot_enabled: false }));
    const { provider, asked } = fakeProvider();
    const result = await runCalendarSync({
      ...options(),
      db,
      provider,
      externalId: CAL,
      since: null,
    });
    expect(asked).toEqual([]);
    expect(result).toMatchObject({ scheduled: 0, cancelled: 0, moved: 0 });
    expect(result.notes[0]).toContain('switch is off');
    // Nothing but the lookup. No events read, no bookings made.
    expect(calls.map((c) => c.name)).toEqual(['calendar_for_event']);
  });

  test('turning one meeting on with the switch off is refused, in plain words', async () => {
    const { db } = fakeDb({}, connection({ bot_enabled: false }));
    const { provider, asked } = fakeProvider();
    const result = await setOneMeeting({
      ...options(),
      db,
      provider,
      connection: connection({ bot_enabled: false }),
      eventId: 'event-1',
      on: true,
    });
    expect(result).toEqual({
      ok: false,
      code: 'bot_not_enabled',
      message: BOT_MESSAGES.calendarNotEnabled,
    });
    expect(asked).toEqual([]);
  });

  test('a disconnected calendar schedules nothing either', async () => {
    const off = connection({ status: 'disconnected' });
    const { db } = fakeDb({}, off);
    const { provider, asked } = fakeProvider();
    const sync = await runCalendarSync({ ...options(), db, provider, externalId: CAL, since: null });
    expect(sync.notes[0]).toContain('disconnected');
    const one = await setOneMeeting({
      ...options(),
      db,
      provider,
      connection: off,
      eventId: 'event-1',
      on: true,
    });
    expect(one.ok).toBe(false);
    expect(asked).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// Consent
// ---------------------------------------------------------------------------

describe('a bot cannot exist without a consent behind it', () => {
  test('a broad rule with no auto-join consent schedules nothing', async () => {
    const noConsent = connection({
      rule: 'any_link',
      consent_version: null,
      consent_text_hash: false,
    });
    const { db } = fakeDb({}, noConsent);
    const { provider, asked } = fakeProvider();
    const result = await runCalendarSync({
      ...options(),
      db,
      provider,
      externalId: CAL,
      since: null,
    });
    expect(result.scheduled).toBe(0);
    expect(result.notes[0]).toContain('no auto-join consent');
    expect(asked).toEqual([]);
  });

  test('turning one meeting on with no consent is refused', async () => {
    const noConsent = connection({ consent_version: null, consent_text_hash: false });
    const { db } = fakeDb({}, noConsent);
    const { provider } = fakeProvider();
    const result = await setOneMeeting({
      ...options(),
      db,
      provider,
      connection: noConsent,
      eventId: 'event-1',
      on: true,
    });
    expect(result).toMatchObject({ code: 'no_consent', message: BOT_MESSAGES.calendarNoConsent });
  });

  test('turning one meeting OFF needs no consent, because it only ever reduces recording', async () => {
    const noConsent = connection({ consent_version: null, consent_text_hash: false });
    const { db, calls } = fakeDb({}, noConsent);
    const { provider } = fakeProvider();
    const result = await setOneMeeting({
      ...options(),
      db,
      provider,
      connection: noConsent,
      eventId: 'event-1',
      on: false,
    });
    expect(result.ok).toBe(true);
    expect(calls.find((c) => c.name === 'set_calendar_choice_for')?.args.p_decision).toBe('off');
  });
});

// ---------------------------------------------------------------------------
// The rules
// ---------------------------------------------------------------------------

describe('which meetings a rule picks up', () => {
  test('the default rule books nothing by itself', async () => {
    const { db } = fakeDb();
    const { provider, asked } = fakeProvider();
    const result = await runCalendarSync({
      ...options(),
      db,
      provider,
      externalId: CAL,
      since: null,
    });
    expect(result.scheduled).toBe(0);
    expect(result.skipped).toBe(1);
    expect(asked.filter((a) => a.what === 'scheduleBotForEvent')).toEqual([]);
  });

  test('the broadest rule books a meeting with a video link', async () => {
    const { db, calls } = fakeDb({}, connection({ rule: 'any_link' }));
    const { provider, asked } = fakeProvider();
    const result = await runCalendarSync({
      ...options(),
      db,
      provider,
      externalId: CAL,
      since: null,
    });
    expect(result.scheduled).toBe(1);
    expect(asked.some((a) => a.what === 'scheduleBotForEvent')).toBe(true);
    // One bot per meeting across the whole of Gyan: the key is the link and the start time.
    expect(asked.find((a) => a.what === 'scheduleBotForEvent')?.detail).toBe(
      deduplicationKeyFor(LINK, SOON),
    );
    // And the note was written FIRST, in the one database step that checks every cap.
    const order = calls.map((c) => c.name);
    expect(order.indexOf('start_calendar_bot_note')).toBeLessThan(order.indexOf('update_calendar_bot'));
  });

  test('the organizer rule leaves somebody else’s meeting alone', async () => {
    const { db } = fakeDb({}, connection({ rule: 'organizer' }));
    const { provider, asked } = fakeProvider({}, [event({ organizerEmail: 'other@place.com' })]);
    const result = await runCalendarSync({
      ...options(),
      db,
      provider,
      externalId: CAL,
      since: null,
    });
    expect(result.scheduled).toBe(0);
    expect(asked.filter((a) => a.what === 'scheduleBotForEvent')).toEqual([]);
  });

  test('a skip word stops a broad rule', async () => {
    const { db } = fakeDb({}, connection({ rule: 'any_link', skip_words: ['private'] }));
    const { provider, asked } = fakeProvider({}, [event({ title: 'Private review' })]);
    const result = await runCalendarSync({
      ...options(),
      db,
      provider,
      externalId: CAL,
      since: null,
    });
    expect(result.scheduled).toBe(0);
    expect(asked.filter((a) => a.what === 'scheduleBotForEvent')).toEqual([]);
  });

  test('an internal meeting is skipped when the person asked for that', async () => {
    const { db } = fakeDb(
      {},
      connection({ rule: 'any_link', skip_without_outside_guests: true }),
    );
    const { provider, asked } = fakeProvider({}, [
      event({
        attendees: [
          { email: 'sam@example.com', name: null },
          { email: 'dev@example.com', name: null },
        ],
      }),
    ]);
    const result = await runCalendarSync({
      ...options(),
      db,
      provider,
      externalId: CAL,
      since: null,
    });
    expect(result.scheduled).toBe(0);
    expect(asked.filter((a) => a.what === 'scheduleBotForEvent')).toEqual([]);
  });

  test('a meeting turned on by hand is booked even under the default rule', async () => {
    const { db } = fakeDb({
      calendar_choices_for: { data: [{ event_external_id: 'event-1', decision: 'on' }] },
    });
    const { provider, asked } = fakeProvider();
    const result = await runCalendarSync({
      ...options(),
      db,
      provider,
      externalId: CAL,
      since: null,
    });
    expect(result.scheduled).toBe(1);
    expect(asked.some((a) => a.what === 'scheduleBotForEvent')).toBe(true);
  });

  test('a meeting turned OFF by hand beats a broad rule, and stays off', async () => {
    // Without this the next sync would put the bot straight back, which is why the choice has to
    // be written down rather than only acted on.
    const { db } = fakeDb(
      { calendar_choices_for: { data: [{ event_external_id: 'event-1', decision: 'off' }] } },
      connection({ rule: 'any_link' }),
    );
    const { provider, asked } = fakeProvider();
    const result = await runCalendarSync({
      ...options(),
      db,
      provider,
      externalId: CAL,
      since: null,
    });
    expect(result.scheduled).toBe(0);
    expect(asked.filter((a) => a.what === 'scheduleBotForEvent')).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// Keeping bookings in step
// ---------------------------------------------------------------------------

describe('when a meeting moves', () => {
  const existing = (over: Record<string, unknown> = {}) => ({
    bot_note_for_calendar_event: {
      data: [
        {
          meeting_id: NOTE,
          shared_bot_key: deduplicationKeyFor(LINK, '2026-12-04T09:00:00Z'),
          phase: 'joining',
          external_id: 'bot-7',
          bot_name: 'gyan Notetaker (Sam Carter)',
          max_minutes: 60,
          ...over,
        },
      ],
    },
  });

  test('the OLD booking is removed before the new one is made', async () => {
    // The key contains the start time, so a moved meeting gets a NEW key and the old booking is
    // left pointing at a time nobody is coming to. A bot sitting in an empty call costs $0.50/hr.
    const moved = event({ startsAt: '2026-12-04T11:00:00Z' });
    const { db, calls } = fakeDb(existing(), connection({ rule: 'any_link' }));
    const { provider, asked } = fakeProvider({}, [moved]);
    const result = await runCalendarSync({
      ...options(),
      db,
      provider,
      externalId: CAL,
      since: null,
    });
    expect(result.moved).toBe(1);
    expect(result.scheduled).toBe(0);

    const order = asked.map((a) => a.what);
    expect(order.indexOf('unscheduleBotForEvent')).toBeLessThan(
      order.indexOf('scheduleBotForEvent'),
    );
    // Booked at the NEW time, under the NEW key.
    expect(asked.find((a) => a.what === 'scheduleBotForEvent')?.detail).toBe(
      deduplicationKeyFor(LINK, '2026-12-04T11:00:00Z'),
    );
    // And the new key is written down, or the next sync would think it had moved all over again.
    expect(calls.find((c) => c.name === 'update_calendar_bot')?.args.p_shared_bot_key).toBe(
      deduplicationKeyFor(LINK, '2026-12-04T11:00:00Z'),
    );
    // THE MEETING IS NOT COUNTED TWICE. The note already exists and the caps have already been
    // spent against, so start_calendar_bot_note must NOT run again.
    expect(calls.filter((c) => c.name === 'start_calendar_bot_note')).toHaveLength(0);
  });

  test('a meeting that has NOT moved is left completely alone', async () => {
    const { db, calls } = fakeDb(existing(), connection({ rule: 'any_link' }));
    const { provider, asked } = fakeProvider();
    const result = await runCalendarSync({
      ...options(),
      db,
      provider,
      externalId: CAL,
      since: null,
    });
    expect(result).toMatchObject({ scheduled: 0, moved: 0, cancelled: 0, skipped: 1 });
    expect(asked.filter((a) => a.what !== 'listCalendarEvents')).toEqual([]);
    expect(calls.filter((c) => c.name === 'fail_bot')).toHaveLength(0);
  });

  test('a second bot is never sent for a meeting that already has one', async () => {
    const { db } = fakeDb(existing(), connection({ rule: 'any_link' }));
    const { provider, asked } = fakeProvider();
    await runCalendarSync({ ...options(), db, provider, externalId: CAL, since: null });
    expect(asked.filter((a) => a.what === 'scheduleBotForEvent')).toEqual([]);
  });
});

describe('when a meeting is cancelled or turned off', () => {
  const existing = (phase = 'joining') => ({
    bot_note_for_calendar_event: {
      data: [
        {
          meeting_id: NOTE,
          shared_bot_key: deduplicationKeyFor(LINK, SOON),
          phase,
          external_id: 'bot-7',
          bot_name: 'gyan Notetaker (Sam Carter)',
          max_minutes: 60,
        },
      ],
    },
  });

  test('a cancelled meeting takes its booking with it, and the note says why', async () => {
    const { db, calls } = fakeDb(existing(), connection({ rule: 'any_link' }));
    const { provider, asked } = fakeProvider({}, [event({ isDeleted: true })]);
    const result = await runCalendarSync({
      ...options(),
      db,
      provider,
      externalId: CAL,
      since: null,
    });
    expect(result.cancelled).toBe(1);
    expect(asked.some((a) => a.what === 'unscheduleBotForEvent')).toBe(true);
    // A failed note does not count against anybody's monthly meetings, which is right: nothing
    // was recorded.
    const failed = calls.find((c) => c.name === 'fail_bot');
    expect(failed?.args.p_meeting_id).toBe(NOTE);
    expect(String(failed?.args.p_reason)).toContain('cancelled');
  });

  test('a bot ALREADY IN THE CALL is told to leave, not just unbooked', async () => {
    // Removing a booking does nothing to a bot that has already joined. Without this it would sit
    // in the meeting recording a call nobody wanted recorded.
    const { db } = fakeDb(existing('recording'), connection({ rule: 'any_link' }));
    const { provider, asked } = fakeProvider({}, [event({ isDeleted: true })]);
    await runCalendarSync({ ...options(), db, provider, externalId: CAL, since: null });
    expect(asked.map((a) => a.what)).toContain('stopBot');
    expect(asked.find((a) => a.what === 'stopBot')?.detail).toBe('bot-7');
  });

  test('a bot that has not set off yet is only unbooked', async () => {
    const { db } = fakeDb(existing('joining'), connection({ rule: 'any_link' }));
    const { provider, asked } = fakeProvider({}, [event({ isDeleted: true })]);
    await runCalendarSync({ ...options(), db, provider, externalId: CAL, since: null });
    expect(asked.map((a) => a.what)).not.toContain('stopBot');
  });

  test('turning one meeting off cancels its booking and says who did it', async () => {
    const { db, calls } = fakeDb(existing());
    const { provider, asked } = fakeProvider();
    const result = await setOneMeeting({
      ...options(),
      db,
      provider,
      connection: connection(),
      eventId: 'event-1',
      on: false,
    });
    expect(result).toEqual({ ok: true, scheduled: false, noteId: null });
    expect(asked.some((a) => a.what === 'unscheduleBotForEvent')).toBe(true);
    expect(calls.find((c) => c.name === 'fail_bot')?.args.p_reason).toBe(CANCELLED_BY_HAND);
  });

  test('the choice is written down BEFORE the booking is touched', async () => {
    // If the booking call fails, the choice still stands, so the next sync tries again rather
    // than the whole thing being silently forgotten.
    const { db, calls } = fakeDb();
    const { provider } = fakeProvider();
    await setOneMeeting({
      ...options(),
      db,
      provider,
      connection: connection(),
      eventId: 'event-1',
      on: true,
    });
    const order = calls.map((c) => c.name);
    expect(order.indexOf('set_calendar_choice_for')).toBeLessThan(
      order.indexOf('start_calendar_bot_note'),
    );
  });
});

// ---------------------------------------------------------------------------
// A meeting that is already under way
// ---------------------------------------------------------------------------

describe('a meeting that has already started', () => {
  test('is left exactly as it is, booked or not', async () => {
    // Booking a bot for the past is refused by the service anyway, and cancelling one that is in
    // the call would throw away a recording somebody is relying on.
    const started = event({ startsAt: '2026-12-03T07:00:00Z' });
    const { db, calls } = fakeDb({}, connection({ rule: 'any_link' }));
    const { provider, asked } = fakeProvider({}, [started]);
    const result = await runCalendarSync({
      ...options(),
      db,
      provider,
      externalId: CAL,
      since: null,
    });
    expect(result).toMatchObject({ scheduled: 0, cancelled: 0, moved: 0, skipped: 1 });
    expect(asked.filter((a) => a.what !== 'listCalendarEvents')).toEqual([]);
    expect(calls.filter((c) => c.name === 'fail_bot')).toHaveLength(0);
  });
});

// ---------------------------------------------------------------------------
// Nothing is written down
// ---------------------------------------------------------------------------

describe('no calendar content reaches the database', () => {
  test('the only thing stored about a meeting is the choice and the note’s own title', async () => {
    const { db, calls } = fakeDb({}, connection({ rule: 'any_link' }));
    const { provider } = fakeProvider();
    await runCalendarSync({ ...options(), db, provider, externalId: CAL, since: null });

    const written = JSON.stringify(calls.map((c) => c.args));
    // The title goes on `meetings`, where every note's title already lives, because a note with
    // no name is useless to the person it is for.
    expect(calls.find((c) => c.name === 'start_calendar_bot_note')?.args.p_title).toBe(
      'Weekly catch-up',
    );
    // NO attendee reaches the database. These are the addresses of people who have never heard
    // of Gyan, and docs/security/vendors.md is written to keep it that way.
    expect(written).not.toContain('guest@other.com');
    expect(written).not.toContain('@other.com');
  });

  test('a choice stores the event id, the series id and ONE timestamp, and nothing else', async () => {
    const { db, calls } = fakeDb();
    const { provider } = fakeProvider();
    await setOneMeeting({
      ...options(),
      db,
      provider,
      connection: connection(),
      eventId: 'event-1',
      on: true,
    });
    const choice = calls.find((c) => c.name === 'set_calendar_choice_for');
    expect(Object.keys(choice?.args ?? {}).sort()).toEqual([
      'p_connection_id',
      'p_decision',
      'p_event_id',
      'p_ical_uid',
      'p_starts_at',
    ]);
    // starts_at exists only so the purge can find an old row.
    expect(choice?.args.p_starts_at).toBe(SOON);
  });
});

// ---------------------------------------------------------------------------
// The Upcoming meetings screen
// ---------------------------------------------------------------------------

describe('the Upcoming meetings list', () => {
  test('shows only meetings a bot could join, soonest first', async () => {
    const { db } = fakeDb();
    const { provider, asked } = fakeProvider({}, [
      event({ id: 'later', startsAt: '2026-12-06T09:00:00Z' }),
      event({ id: 'no-link', meetingUrl: null, platform: null }),
      event({ id: 'cancelled', isDeleted: true }),
      event({ id: 'sooner', startsAt: '2026-12-04T09:00:00Z' }),
    ]);
    const rows = await listUpcoming({ ...options(), db, provider, connection: connection() });
    expect(rows.map((r) => r.id)).toEqual(['sooner', 'later']);
    // Asked for from now onwards, not for the whole calendar.
    expect(asked[0].detail).toMatchObject({ from: NOW.toISOString() });
  });

  test('each row says whether a bot is booked, and which note it is for', async () => {
    const booked = {
      calendar_event_id: 'event-1',
      meeting_id: NOTE,
      shared_bot_key: deduplicationKeyFor(LINK, SOON),
      phase: 'joining',
      external_id: 'bot-7',
      bot_name: 'gyan Notetaker (Sam Carter)',
      max_minutes: 60,
    };
    const { db } = fakeDb({
      bot_note_for_calendar_event: { data: [booked] },
      // The screen asks for a whole screenful at once rather than one row at a time.
      bot_notes_for_calendar_events: { data: [booked] },
    });
    const { provider } = fakeProvider();
    const rows = await listUpcoming({ ...options(), db, provider, connection: connection() });
    expect(rows[0]).toMatchObject({ scheduled: true, noteId: NOTE, phase: 'joining' });
  });

  test('each row says WHY, in plain words, so the screen never has to guess', async () => {
    const { db } = fakeDb();
    const { provider } = fakeProvider();
    const rows = await listUpcoming({ ...options(), db, provider, connection: connection() });
    expect(rows[0].why).toBe('you have not turned this meeting on');
    expect(rows[0].scheduled).toBe(false);
    expect(rows[0].chosen).toBeNull();
  });

  test('and whether this person organised it, which is what the organizer rule turns on', async () => {
    const { db } = fakeDb();
    const { provider } = fakeProvider({}, [
      event({ id: 'mine', organizerEmail: 'SAM@example.com' }),
      event({ id: 'theirs', organizerEmail: 'other@place.com', startsAt: '2026-12-05T09:00:00Z' }),
    ]);
    const rows = await listUpcoming({ ...options(), db, provider, connection: connection() });
    expect(rows.find((r) => r.id === 'mine')?.mine).toBe(true);
    expect(rows.find((r) => r.id === 'theirs')?.mine).toBe(false);
  });

  test('the attendees are handed to the screen but never to the database', async () => {
    const { db, calls } = fakeDb();
    const { provider } = fakeProvider();
    const rows = await listUpcoming({ ...options(), db, provider, connection: connection() });
    expect(rows[0].attendees).toHaveLength(2);
    expect(JSON.stringify(calls.map((c) => c.args))).not.toContain('guest@other.com');
  });
});

// ---------------------------------------------------------------------------
// When the service or the database says no
// ---------------------------------------------------------------------------

describe('when something refuses', () => {
  test('a refused booking fails the note rather than leaving it looking busy', async () => {
    const { db, calls } = fakeDb({}, connection({ rule: 'any_link' }));
    const { provider } = fakeProvider({
      scheduleBotForEvent: async () => {
        throw new Error('nope');
      },
    });
    const result = await runCalendarSync({
      ...options(),
      db,
      provider,
      externalId: CAL,
      since: null,
    });
    expect(result.scheduled).toBe(0);
    expect(result.notes[0]).toContain('could not book');
    // A note on "Joining" for ever is the worst outcome there is.
    expect(calls.find((c) => c.name === 'fail_bot')?.args.p_meeting_id).toBeTruthy();
  });

  test('every refusal from the database gets its own sentence', async () => {
    const pairs: [string, string][] = [
      ['bot_not_enabled', BOT_MESSAGES.calendarNotEnabled],
      ['bot_no_hours', BOT_MESSAGES.noHours],
      ['bot_hours_used', BOT_MESSAGES.hoursUsed],
      ['bot_day_cap_account', BOT_MESSAGES.dayCapAccount],
      ['bot_day_cap_service', BOT_MESSAGES.dayCapService],
      ['no_auto_join_consent', BOT_MESSAGES.calendarNoConsent],
      ['calendar_disconnected', BOT_MESSAGES.calendarDisconnected],
      ['no_calendar', BOT_MESSAGES.calendarNone],
    ];
    for (const [code, message] of pairs) {
      expect(messageForCalendarCode(code)).toBe(message);
    }
    expect(messageForCalendarCode('limit_reached')).toContain('all your meetings');
    // Nothing falls through to a code on a screen.
    expect(messageForCalendarCode('something_nobody_has_seen')).toBe(BOT_MESSAGES.scheduleFailed);
  });

  test('each refusal gets the HTTP answer that means what happened', async () => {
    expect(statusForCalendarCode('bot_not_enabled')).toBe(403);
    expect(statusForCalendarCode('bot_hours_used')).toBe(402);
    expect(statusForCalendarCode('limit_reached')).toBe(402);
    expect(statusForCalendarCode('no_calendar')).toBe(404);
    expect(statusForCalendarCode('no_auto_join_consent')).toBe(400);
    // The service behind us refused. That is not Gyan crashing, and a 500 made exactly that
    // mistake look like one for a whole evening on 2026-11-30.
    expect(statusForCalendarCode('provider_refused')).toBe(502);
  });

  test('a sync for a calendar Gyan has no record of does nothing and says so', async () => {
    const { db } = fakeDb({}, null);
    const { provider, asked } = fakeProvider();
    const result = await runCalendarSync({
      ...options(),
      db,
      provider,
      externalId: 'who-knows',
      since: null,
    });
    expect(result.notes[0]).toContain('no record of');
    expect(asked).toEqual([]);
  });

  test('a sync asks only for what changed, when the service says what that is', async () => {
    const { db } = fakeDb({}, connection({ rule: 'any_link' }));
    const { provider, asked } = fakeProvider();
    await runCalendarSync({
      ...options(),
      db,
      provider,
      externalId: CAL,
      since: '2026-12-03T07:30:00Z',
    });
    expect(asked[0].detail).toEqual({ from: undefined, changedSince: '2026-12-03T07:30:00Z' });
  });
});

// ---------------------------------------------------------------------------
// The audit log
// ---------------------------------------------------------------------------

describe('the record of what happened to a calendar', () => {
  // These three things have to move together: the union in src/lib/audit.ts, sentenceFor, and
  // the audit_log.action check constraint in the migration. A word in one and not the others is
  // either a row the database refuses to write or a row the screen cannot read.
  const { sentenceFor } = jest.requireActual('../src/lib/audit') as {
    sentenceFor: (e: Record<string, unknown>) => string;
  };
  const entry = (action: string, detail: Record<string, unknown> = {}) => ({
    id: 1,
    action,
    actorName: 'Sam Carter',
    isYou: false,
    detail,
    at: new Date().toISOString(),
  });

  test('connecting and disconnecting each read as a sentence', () => {
    expect(sentenceFor(entry('calendar_connect', { provider: 'google' }))).toBe(
      'Sam Carter connected Google Calendar',
    );
    expect(sentenceFor(entry('calendar_disconnect', { provider: 'microsoft' }))).toBe(
      'Sam Carter disconnected Outlook',
    );
  });

  test('a service nobody recognises still reads as a sentence, not a code', () => {
    expect(sentenceFor(entry('calendar_connect', {}))).toBe('Sam Carter connected a calendar');
  });

  test('THE RECORD NEVER CARRIES THE MAILBOX, only which service', () => {
    // docs/security/vendors.md and the audit log's own design both say it holds no contact
    // details, and a connected address is a contact detail.
    const said = sentenceFor(
      entry('calendar_connect', { provider: 'google', email: 'sam@example.com' }),
    );
    expect(said).not.toContain('@');
    expect(said).not.toContain('sam');
  });

  test('changing a rule reads as a change to a setting people can name', () => {
    expect(sentenceFor(entry('settings_change', { setting: 'calendar_rule', rule: 'any_link' }))).toBe(
      'Sam Carter changed when Gyan joins meetings by itself',
    );
  });

  /**
   * THIS READS THE NEWEST DEFINITION OF THE CONSTRAINT, not one file's.
   *
   * It used to read 20261203100000_calendar.sql, which was right on the day and wrong the
   * moment anybody added another action: a text check has no "add one value", so each round
   * that adds one drops the constraint and writes the whole list out again. Pinned to the
   * calendar file, this test broke on 2026-12-15 when share links added three words -- and it
   * broke by claiming the app knew about actions the database refused, which is the opposite
   * of what had happened. The migrations are read in order and the LAST block wins, which is
   * exactly what Postgres does with them.
   */
  test('every action the database allows has a sentence, and the other way round', () => {
    const fs = jest.requireActual('fs') as typeof import('fs');
    const path = jest.requireActual('path') as typeof import('path');
    const dir = path.join(__dirname, '..', 'supabase/migrations');
    const sql = fs
      .readdirSync(dir)
      .filter((f: string) => f.endsWith('.sql'))
      .sort()
      .map((f: string) => fs.readFileSync(path.join(dir, f), 'utf8'))
      .join('\n');
    const marker = 'audit_log_action_check check (action in (';
    const block = sql.slice(sql.lastIndexOf(marker));
    const allowed = [...block.slice(0, block.indexOf('));')).matchAll(/'(\w+)'/g)].map((m) => m[1]);
    expect(allowed).toContain('calendar_connect');
    expect(allowed).toContain('calendar_disconnect');
    // Prompt 20. `note_share` already meant "emailed a recap", so a public link got its own words.
    expect(allowed).toContain('share_create');
    expect(allowed).toContain('share_view');
    expect(allowed).toContain('share_revoke');

    for (const action of allowed) {
      // "did something" is the fallback, so hitting it means this action has no words.
      expect(sentenceFor(entry(action))).not.toContain('did something');
    }

    const lib = fs.readFileSync(path.join(__dirname, '..', 'src/lib/audit.ts'), 'utf8');
    const union = lib.slice(lib.indexOf('export type AuditAction ='));
    const named = [...union.slice(0, union.indexOf(';')).matchAll(/'(\w+)'/g)].map((m) => m[1]);
    expect(named.sort()).toEqual(allowed.sort());
  });
});

/**
 * What a booking is allowed to reserve against the month's bot hours.
 *
 * Until 2026-12-04 every booking reserved the plan's LONGEST allowed meeting -- three hours on
 * Pro -- from the moment somebody flipped the switch until the meeting ended. Four switched-on
 * meetings used a ten-hour allowance, having recorded nothing. The database now does the
 * arithmetic (20261204100000_bot_hours.sql); this is about handing it the right two numbers.
 */
describe('a booking tells the database how long the meeting is', () => {
  test('a half-hour meeting is sent as thirty minutes, with its start time', async () => {
    const { db, calls } = fakeDb();
    const { provider } = fakeProvider({}, [event()]);
    await setOneMeeting({
      ...options(),
      db,
      provider,
      connection: connection(),
      eventId: 'event-1',
      on: true,
    });
    const booking = calls.find((c) => c.name === 'start_calendar_bot_note');
    expect(booking?.args.p_expected_minutes).toBe(30);
    expect(booking?.args.p_starts_at).toBe(SOON);
  });

  test('no end time sends null, so the database keeps the old number', async () => {
    // Guessing low here would let somebody book past an allowance that exists to stop a bill.
    const { db, calls } = fakeDb();
    const { provider } = fakeProvider({}, [event({ endsAt: null })]);
    await setOneMeeting({
      ...options(),
      db,
      provider,
      connection: connection(),
      eventId: 'event-1',
      on: true,
    });
    expect(calls.find((c) => c.name === 'start_calendar_bot_note')?.args.p_expected_minutes).toBeNull();
  });

  test('an end time before the start is treated as no end time', async () => {
    const { db, calls } = fakeDb();
    const { provider } = fakeProvider({}, [event({ endsAt: '2026-12-04T08:00:00Z' })]);
    await setOneMeeting({
      ...options(),
      db,
      provider,
      connection: connection(),
      eventId: 'event-1',
      on: true,
    });
    expect(calls.find((c) => c.name === 'start_calendar_bot_note')?.args.p_expected_minutes).toBeNull();
  });

  test('a long meeting is sent as it is, and the database caps it', async () => {
    // The ceiling is the plan's, so it belongs in SQL where the plan is. This only has to be
    // honest about the meeting.
    const { db, calls } = fakeDb();
    const { provider } = fakeProvider({}, [event({ endsAt: '2026-12-04T14:00:00Z' })]);
    await setOneMeeting({
      ...options(),
      db,
      provider,
      connection: connection(),
      eventId: 'event-1',
      on: true,
    });
    expect(calls.find((c) => c.name === 'start_calendar_bot_note')?.args.p_expected_minutes).toBe(300);
  });

  test('a moved meeting takes its new time and length with it', async () => {
    // update_calendar_bot runs on every booking, which is why the time goes there too: without
    // it, a meeting dragged to next week would keep reserving against the old day.
    const { db, calls } = fakeDb();
    const { provider } = fakeProvider({}, [event()]);
    await setOneMeeting({
      ...options(),
      db,
      provider,
      connection: connection(),
      eventId: 'event-1',
      on: true,
    });
    const update = calls.find((c) => c.name === 'update_calendar_bot');
    expect(update?.args.p_starts_at).toBe(SOON);
    expect(update?.args.p_expected_minutes).toBe(30);
  });
});

/**
 * What a refusal says about the database, which is not the same as what it says to the person.
 *
 * Some refusals happen before the choice is written; some happen after it on purpose, so the next
 * sync can try the booking again. The screen cannot tell those apart from the message, and
 * getting it wrong means a switch reading Off about a meeting that is going to record itself.
 * That is exactly what the founder saw on 4 December.
 */
describe('a refusal says what the database kept', () => {
  test('a booking Gyan could not make is still turned on', async () => {
    const { db } = fakeDb({ start_calendar_bot_note: { error: { message: 'bot_hours_used' } } });
    const { provider } = fakeProvider({}, [event()]);
    const result = await setOneMeeting({
      ...options(),
      db,
      provider,
      connection: connection(),
      eventId: 'event-1',
      on: true,
    });
    expect(result.ok).toBe(false);
    if (result.ok) throw new Error('expected a refusal');
    expect(result.message).toBe(BOT_MESSAGES.hoursUsed);
    // The half that matters: the choice was written before the booking was attempted, and it
    // stands, so the switch must stay on.
    expect(result.chosen).toBe('on');
  });

  test('a refusal that saved nothing says nothing, so the switch goes back', async () => {
    const { db } = fakeDb();
    const { provider } = fakeProvider({}, [event()]);
    const result = await setOneMeeting({
      ...options(),
      db,
      provider,
      connection: connection({ bot_enabled: false }),
      eventId: 'event-1',
      on: true,
    });
    expect(result.ok).toBe(false);
    if (result.ok) throw new Error('expected a refusal');
    // Refused before the choice was ever written, so there is nothing for the switch to keep.
    expect(result.chosen).toBeUndefined();
  });

  test('a cancel that the service refused still counts as off', async () => {
    // The choice is already 'off' and stays that way: the next sync sees a bot nobody wants and
    // takes it away. Keeping it on would put the notetaker straight back.
    const { db } = fakeDb({
      bot_note_for_calendar_event: {
        data: [{ meeting_id: 'note-1', phase: 'joining', external_id: 'bot-1', shared_bot_key: 'k' }],
      },
    });
    const { provider } = fakeProvider(
      {
        unscheduleBotForEvent: async () => {
          throw new ProviderError(BOT_MESSAGES.cancelFailed, false);
        },
      },
      [event()],
    );
    const result = await setOneMeeting({
      ...options(),
      db,
      provider,
      connection: connection(),
      eventId: 'event-1',
      on: false,
    });
    if (result.ok) throw new Error('expected a refusal');
    expect(result.chosen).toBe('off');
  });
});
