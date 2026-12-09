/**
 * @jest-environment node
 */
/**
 * What Gyan asks the calendar half of the bot service for, and what it makes of the answers.
 *
 * Five things are worth proving here rather than reading:
 *
 *   1. Calendars are on a DIFFERENT API VERSION from bots. Same host, same key, /api/v2/ instead
 *      of /api/v1/. Getting it wrong is a 404 with nothing on screen saying why.
 *   2. The schedule request carries the WHOLE bot config every time. Their guide says the endpoint
 *      "does not support partial updates", so anything left out of a second call is silently
 *      dropped -- including the chat notice, which is the consent everybody in the call gets.
 *   3. The title and the attendees are read from BOTH Google's and Microsoft's spellings. Their
 *      own event schema has no field for either; it is all inside `raw`, in the calendar
 *      provider's own shape, and the two name everything differently.
 *   4. The paging cursor is followed EXACTLY as handed over. Their webhooks page says not to
 *      change its query parameters.
 *   5. ONE BOT PER MEETING across the whole of Gyan: the key is built from the link and the start
 *      time and nothing else, so two different accounts in one call get one notetaker between
 *      them.
 *
 * No network call is made: a stand-in fetch answers everything.
 */
import {
  messageForScheduleStatus,
  provider,
  readCalendarEvent,
  readCalendarWebhook,
  readEventFields,
} from '../supabase/functions/_shared/meeting-bot/recall';
import {
  BOT_MESSAGES,
  deduplicationKeyFor,
  hasOutsideGuest,
  wantsBot,
  type CalendarEvent,
} from '../supabase/functions/_shared/meeting-bot/provider';
import { PLATFORM_ROWS } from '../__mocks__/platform-rows';
import { readPlatforms } from '../supabase/functions/_shared/meeting-bot/platforms';

/** The real seed rows. readCalendarEvent works out a platform from a link with these. */
const PLATFORMS = readPlatforms(PLATFORM_ROWS);

const KEY = 'test-key-not-a-real-one';
const CAL = 'cal-abc-123';
const LINK = 'https://meet.google.com/abc-defg-hij';

/** A stand-in fetch that records what it was asked and answers a queue of replies. */
function fakeFetch(answers: { ok?: boolean; status?: number; body?: unknown; text?: string }[]) {
  const calls: { url: string; init?: RequestInit }[] = [];
  let at = 0;
  const go = (async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), init });
    const answer = answers[Math.min(at++, answers.length - 1)] ?? {};
    return {
      ok: answer.ok ?? true,
      status: answer.status ?? 200,
      json: async () => answer.body ?? {},
      text: async () => answer.text ?? JSON.stringify(answer.body ?? {}),
    } as Response;
  }) as unknown as typeof fetch;
  return { go, calls };
}

const bodyOf = (init?: RequestInit) => JSON.parse(String(init?.body ?? '{}'));

describe('connecting a calendar', () => {
  test('goes to the calendar API, which is a different version from the bot API', async () => {
    const { go, calls } = fakeFetch([{ body: { id: CAL, status: 'connected', platform_email: 'a@b.com' } }]);
    await provider.connectCalendar({
      provider: 'google',
      oauthClientId: 'client-id',
      oauthClientSecret: 'client-secret',
      oauthRefreshToken: 'refresh-token',
      email: 'a@b.com',
      apiKey: KEY,
      fetcher: go,
    });
    expect(calls[0].url).toBe('https://us-west-2.recall.ai/api/v2/calendars/');
    // Not /api/v1/. The bot half is still on v1 and must stay there.
    expect(calls[0].url).not.toContain('/api/v1/');
    expect(calls[0].init?.method).toBe('POST');
    // The prefix is Token, not Bearer.
    expect((calls[0].init?.headers as Record<string, string>).Authorization).toBe(`Token ${KEY}`);
  });

  test('sends the refresh token through, and the two platforms are named their way not ours', async () => {
    const { go, calls } = fakeFetch([{ body: { id: CAL, status: 'connected' } }]);
    await provider.connectCalendar({
      provider: 'microsoft',
      oauthClientId: 'client-id',
      oauthClientSecret: 'client-secret',
      oauthRefreshToken: 'refresh-token',
      email: 'a@b.com',
      apiKey: KEY,
      fetcher: go,
    });
    const body = bodyOf(calls[0].init);
    expect(body.platform).toBe('microsoft_outlook');
    expect(body.oauth_refresh_token).toBe('refresh-token');

    const { go: go2, calls: calls2 } = fakeFetch([{ body: { id: CAL, status: 'connected' } }]);
    await provider.connectCalendar({
      provider: 'google',
      oauthClientId: 'c',
      oauthClientSecret: 's',
      oauthRefreshToken: 'r',
      email: 'a@b.com',
      apiKey: KEY,
      fetcher: go2,
    });
    expect(bodyOf(calls2[0].init).platform).toBe('google_calendar');
  });

  test('a status nobody recognises is treated as not working, not as working', async () => {
    const { go } = fakeFetch([{ body: { id: CAL, status: 'something_new' } }]);
    const got = await provider.connectCalendar({
      provider: 'google',
      oauthClientId: 'c',
      oauthClientSecret: 's',
      oauthRefreshToken: 'r',
      email: 'a@b.com',
      apiKey: KEY,
      fetcher: go,
    });
    // Safe way round: a calendar Gyan is unsure about schedules nothing.
    expect(got.status).toBe('disconnected');
  });

  test('a refusal says so in Gyan’s words, never the service’s', async () => {
    const { go } = fakeFetch([{ ok: false, status: 400, text: 'oauth_client_id: invalid' }]);
    await expect(
      provider.connectCalendar({
        provider: 'google',
        oauthClientId: 'c',
        oauthClientSecret: 's',
        oauthRefreshToken: 'r',
        email: 'a@b.com',
        apiKey: KEY,
        fetcher: go,
      }),
    ).rejects.toThrow(BOT_MESSAGES.calendarCouldNotConnect);
  });
});

describe('reading a calendar', () => {
  test('a calendar the service has forgotten reads as disconnected, not as an error', async () => {
    const { go } = fakeFetch([{ ok: false, status: 404 }]);
    const got = await provider.retrieveCalendar({ externalId: CAL, apiKey: KEY, fetcher: go });
    expect(got.status).toBe('disconnected');
  });

  test('disconnecting treats already-gone as the outcome it asked for', async () => {
    const { go, calls } = fakeFetch([{ ok: false, status: 404 }]);
    await expect(
      provider.deleteCalendar({ externalId: CAL, apiKey: KEY, fetcher: go }),
    ).resolves.toBeUndefined();
    expect(calls[0].init?.method).toBe('DELETE');
    expect(calls[0].url).toBe(`https://us-west-2.recall.ai/api/v2/calendars/${CAL}/`);
  });
});

describe('listing meetings', () => {
  test('asks for one calendar, skips deleted ones, and starts from a time', async () => {
    const { go, calls } = fakeFetch([{ body: { results: [], next: null } }]);
    await provider.listCalendarEvents({
      externalId: CAL,
      platforms: PLATFORMS,
      apiKey: KEY,
      from: '2026-12-03T00:00:00Z',
      fetcher: go,
    });
    const url = new URL(calls[0].url);
    expect(url.pathname).toBe('/api/v2/calendar-events/');
    expect(url.searchParams.get('calendar_id')).toBe(CAL);
    expect(url.searchParams.get('is_deleted')).toBe('false');
    expect(url.searchParams.get('start_time__gte')).toBe('2026-12-03T00:00:00Z');
  });

  test('a sync asks by what has changed, and does NOT skip deleted ones', async () => {
    // A cancelled meeting is the whole reason a sync exists: its bot has to come off.
    const { go, calls } = fakeFetch([{ body: { results: [], next: null } }]);
    await provider.listCalendarEvents({
      externalId: CAL,
      platforms: PLATFORMS,
      apiKey: KEY,
      changedSince: '2026-12-03T10:00:00Z',
      fetcher: go,
    });
    const url = new URL(calls[0].url);
    expect(url.searchParams.get('updated_at__gte')).toBe('2026-12-03T10:00:00Z');
    expect(url.searchParams.get('is_deleted')).toBeNull();
  });

  test('a cursor is requested EXACTLY as handed over, with nothing added to it', async () => {
    // Their webhooks page says to request the `next` URL without changing its query parameters.
    const cursor = 'https://us-west-2.recall.ai/api/v2/calendar-events/?cursor=opaque-value-here';
    const { go, calls } = fakeFetch([{ body: { results: [], next: null } }]);
    await provider.listCalendarEvents({
      externalId: CAL,
      platforms: PLATFORMS,
      apiKey: KEY,
      // Every one of these is ignored while a cursor is in hand, because adding any of them to
      // the URL they gave us is the thing their page warns against.
      from: '2026-12-03T00:00:00Z',
      changedSince: '2026-12-03T10:00:00Z',
      next: cursor,
      fetcher: go,
    });
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe(cursor);
  });

  test('the cursor is handed back when there is another page, and null when there is not', async () => {
    const cursor = 'https://us-west-2.recall.ai/api/v2/calendar-events/?cursor=more';
    const more = fakeFetch([{ body: { results: [], next: cursor } }]);
    expect((await provider.listCalendarEvents({ externalId: CAL, apiKey: KEY, platforms: PLATFORMS, fetcher: more.go })).next)
      .toBe(cursor);

    const done = fakeFetch([{ body: { results: [], next: '' } }]);
    expect((await provider.listCalendarEvents({ externalId: CAL, apiKey: KEY, platforms: PLATFORMS, fetcher: done.go })).next)
      .toBeNull();
  });

  test('being rate limited is worth trying again for', async () => {
    const { go } = fakeFetch([{ ok: false, status: 429 }]);
    await expect(
      provider.listCalendarEvents({ externalId: CAL, apiKey: KEY, platforms: PLATFORMS, fetcher: go }),
    ).rejects.toMatchObject({ retryable: true });
  });
});

describe('what one meeting looks like once Gyan has read it', () => {
  const googleRow = {
    id: 'event-1',
    ical_uid: 'uid-1',
    start_time: '2026-12-04T09:00:00Z',
    end_time: '2026-12-04T09:30:00Z',
    meeting_url: LINK,
    is_deleted: false,
    bots: [{ bot_id: 'bot-9', deduplication_key: 'k', start_time: '2026-12-04T09:00:00Z' }],
    raw: {
      summary: 'Weekly catch-up',
      organizer: { email: 'Sam@Example.com' },
      attendees: [
        { email: 'Sam@Example.com', displayName: 'Sam Carter' },
        { email: 'guest@other.com' },
      ],
    },
  };

  test('Google’s spellings', () => {
    const got = readCalendarEvent(googleRow, PLATFORMS);
    expect(got).not.toBeNull();
    expect(got!.title).toBe('Weekly catch-up');
    expect(got!.organizerEmail).toBe('sam@example.com');
    expect(got!.attendees).toEqual([
      { email: 'sam@example.com', name: 'Sam Carter' },
      { email: 'guest@other.com', name: null },
    ]);
    expect(got!.platform).toBe('meet');
    expect(got!.bots[0].externalId).toBe('bot-9');
  });

  test('Microsoft’s spellings, which are different for every single field', () => {
    const got = readEventFields({
      subject: 'Board review',
      isCancelled: true,
      organizer: { emailAddress: { address: 'Chair@Example.com', name: 'The Chair' } },
      attendees: [{ emailAddress: { address: 'Guest@Other.com', name: 'A Guest' } }],
    });
    expect(got.title).toBe('Board review');
    expect(got.organizerEmail).toBe('chair@example.com');
    expect(got.attendees).toEqual([{ email: 'guest@other.com', name: 'A Guest' }]);
    expect(got.cancelled).toBe(true);
  });

  test('a cancelled meeting is cancelled whichever way the calendar says it', () => {
    expect(readCalendarEvent({ ...googleRow, is_deleted: true }, PLATFORMS)!.isDeleted).toBe(true);
    expect(
      readCalendarEvent({ ...googleRow, raw: { ...googleRow.raw, status: 'cancelled' } }, PLATFORMS)!.isDeleted,
    ).toBe(true);
  });

  test('the platform comes from Gyan’s own link reader, not from their field', () => {
    // Their enum lists platforms Gyan cannot send a bot to. Which three Gyan supports is a
    // product decision (docs/product-spec.md feature 10), not a vendor's list.
    const got = readCalendarEvent({
      ...googleRow,
      meeting_platform: 'google_meet',
      meeting_url: 'https://webex.com/meet/nope',
    }, PLATFORMS);
    expect(got!.platform).toBeNull();
  });

  test('a meeting with no title still draws, and a row with no id or no time is dropped', () => {
    expect(readCalendarEvent({ ...googleRow, raw: {} }, PLATFORMS)!.title).toBe('Untitled meeting');
    expect(readCalendarEvent({ ...googleRow, id: '' }, PLATFORMS)).toBeNull();
    expect(readCalendarEvent({ ...googleRow, start_time: undefined }, PLATFORMS)).toBeNull();
    expect(readCalendarEvent(null, PLATFORMS)).toBeNull();
  });
});

describe('booking a notetaker on a meeting', () => {
  const schedule = {
    eventId: 'event-1',
    deduplicationKey: 'key-1',
    botName: 'gyan Notetaker (Sam Carter)',
    joinAt: '2026-12-04T09:00:00Z',
    maxMinutes: 60,
    consentMessage: 'This meeting is being recorded by Gyan.',
    // From the platform's own row since prompt 15.5, exactly as a pasted-link bot carries them,
    // so a booking behaves identically to a bot somebody sent by hand.
    chatNotice: true,
    waitingRoomSeconds: 600,
    retentionHours: 24,
    platform: 'meet',
    apiKey: KEY,
  };

  test('the WHOLE config goes every time, because the endpoint does no partial updates', async () => {
    const { go, calls } = fakeFetch([
      { body: { bots: [{ bot_id: 'bot-7', deduplication_key: 'key-1' }] } },
    ]);
    await provider.scheduleBotForEvent({ ...schedule, fetcher: go });
    const body = bodyOf(calls[0].init);

    expect(calls[0].url).toBe('https://us-west-2.recall.ai/api/v2/calendar-events/event-1/bot/');
    expect(body.deduplication_key).toBe('key-1');
    expect(body.bot_config.bot_name).toBe('gyan Notetaker (Sam Carter)');
    expect(body.bot_config.join_at).toBe('2026-12-04T09:00:00Z');
    // Audio only, and the retention the founder chose.
    expect(body.bot_config.recording_config.audio_mixed_mp3).toEqual({});
    expect(body.bot_config.recording_config.video_mixed_mp4).toBeNull();
    expect(body.bot_config.recording_config.retention).toEqual({ type: 'timed', hours: 24 });
    // NO TRANSCRIPTION. Deepgram does that job and is already paid for.
    expect(body.bot_config.recording_config).not.toHaveProperty('transcript');
    // A BOOKING MUST BEHAVE LIKE A PASTED LINK. Both of these fix the 2026-12-09 GoTo call where
    // the bot was in the meeting and never recorded; a booking left on the old defaults would be
    // the same bug waiting in a different code path.
    expect(body.bot_config.recording_config.start_recording_on).toBe('call_join');
    expect(body.bot_config.automatic_leave.in_call_not_recording_timeout).toBe(300);
    // THE CONSENT NOTICE, said to everybody, and again to each late arrival.
    expect(body.bot_config.chat.on_bot_join.message).toBe(schedule.consentMessage);
    expect(body.bot_config.chat.on_bot_join.send_to).toBe('everyone');
    expect(body.bot_config.chat.on_participant_join.message).toBe(schedule.consentMessage);
    expect(body.bot_config.chat.on_participant_join.exclude_host).toBe(false);
    // The plan's longest meeting bites on a calendar bot too.
    expect(body.bot_config.automatic_leave.in_call_recording_timeout).toBe(3600);
    expect(body.bot_config.automatic_leave.waiting_room_timeout).toBe(600);
  });

  test('a plan with no length limit sends no limit', async () => {
    const { go, calls } = fakeFetch([{ body: { bots: [] } }]);
    await provider.scheduleBotForEvent({ ...schedule, maxMinutes: null, fetcher: go });
    expect(bodyOf(calls[0].init).bot_config.automatic_leave).not.toHaveProperty(
      'in_call_recording_timeout',
    );
  });

  test('the bot id is matched on the key that was sent, not taken as the last in the list', async () => {
    const { go } = fakeFetch([
      {
        body: {
          bots: [
            { bot_id: 'somebody-elses', deduplication_key: 'other-key' },
            { bot_id: 'ours', deduplication_key: 'key-1' },
            { bot_id: 'another', deduplication_key: 'third-key' },
          ],
        },
      },
    ]);
    const got = await provider.scheduleBotForEvent({ ...schedule, fetcher: go });
    expect(got.externalId).toBe('ours');
  });

  test('booked but no id in the answer is not a failure', async () => {
    // The first status event carries the note id in its metadata, which is the window
    // bot_note_for_event's second lookup exists for.
    const { go } = fakeFetch([{ body: { bots: [] } }]);
    const got = await provider.scheduleBotForEvent({ ...schedule, fetcher: go });
    expect(got.externalId).toBeNull();
  });

  test('the three refusals worth another go, and the one that is not', async () => {
    for (const status of [507, 409, 429, 500]) {
      const { go } = fakeFetch([{ ok: false, status, text: '{}' }]);
      await expect(
        provider.scheduleBotForEvent({ ...schedule, fetcher: go }),
      ).rejects.toMatchObject({ retryable: true });
    }
    const { go } = fakeFetch([{ ok: false, status: 400, text: '{}' }]);
    await expect(provider.scheduleBotForEvent({ ...schedule, fetcher: go })).rejects.toMatchObject({
      retryable: false,
    });
  });

  test('their refusal text becomes a sentence a person can act on', () => {
    expect(messageForScheduleStatus(400, 'Cannot schedule bot as calendar event has ended.')).toBe(
      BOT_MESSAGES.scheduleEnded,
    );
    expect(messageForScheduleStatus(400, 'Cannot schedule bot as calendar event is cancelled.')).toBe(
      BOT_MESSAGES.scheduleCancelled,
    );
    expect(
      messageForScheduleStatus(400, 'Cannot schedule bot as calendar event does not have valid meeting url.'),
    ).toBe(BOT_MESSAGES.scheduleNoLink);
    expect(messageForScheduleStatus(400, 'Cannot schedule bot as calendar is not connected.')).toBe(
      BOT_MESSAGES.calendarDisconnected,
    );
    // Anything nobody has seen before falls through to Gyan's own words, never shown raw.
    expect(messageForScheduleStatus(400, 'some brand new error')).toBe(BOT_MESSAGES.scheduleFailed);
  });

  test('cancelling treats nothing-booked as the outcome it asked for', async () => {
    for (const status of [404, 400]) {
      const { go, calls } = fakeFetch([{ ok: false, status }]);
      await expect(
        provider.unscheduleBotForEvent({ eventId: 'event-1', apiKey: KEY, fetcher: go }),
      ).resolves.toBeUndefined();
      expect(calls[0].init?.method).toBe('DELETE');
    }
  });
});

describe('one bot per meeting, across the whole of Gyan', () => {
  test('the key is the link and the start time, and nothing about who asked', () => {
    // This is what makes two different accounts in one call share a single notetaker.
    const a = deduplicationKeyFor(LINK, '2026-12-04T09:00:00Z');
    const b = deduplicationKeyFor(LINK, '2026-12-04T09:00:00.000Z');
    expect(a).toBe(b);
    expect(a).toContain(LINK);
    expect(a).not.toMatch(/@/);
  });

  test('a meeting that moves gets a different key, which is why the old bot is remembered', () => {
    expect(deduplicationKeyFor(LINK, '2026-12-04T09:00:00Z')).not.toBe(
      deduplicationKeyFor(LINK, '2026-12-04T10:00:00Z'),
    );
  });

  test('a start time nobody can parse is used as it came, rather than becoming the word Invalid', () => {
    expect(deduplicationKeyFor(LINK, 'not-a-time')).toBe(`${LINK}-not-a-time`);
  });
});

describe('the webhook body', () => {
  test('a sync event says which calendar and what to re-read from', () => {
    const got = readCalendarWebhook(
      JSON.stringify({
        event: 'calendar.sync_events',
        data: { calendar_id: CAL, last_updated_ts: '2026-12-03T10:00:00Z' },
      }),
    );
    expect(got).toEqual({ kind: 'sync', externalId: CAL, since: '2026-12-03T10:00:00Z' });
  });

  test('a calendar change event says which calendar', () => {
    const got = readCalendarWebhook(
      JSON.stringify({ event: 'calendar.update', data: { calendar_id: CAL } }),
    );
    expect(got).toEqual({ kind: 'calendar', externalId: CAL });
  });

  test('anything else is dropped quietly, never turned into a failure', () => {
    for (const body of [
      'not json at all',
      JSON.stringify({}),
      JSON.stringify({ event: 'calendar.something_new', data: { calendar_id: CAL } }),
      JSON.stringify({ event: 'calendar.sync_events', data: {} }),
      JSON.stringify({ event: 'bot.status_change', data: { calendar_id: CAL } }),
    ]) {
      expect(readCalendarWebhook(body).kind).toBe('ignore');
    }
  });

  test('a forged calendar webhook changes nothing at all', async () => {
    const headers = new Headers({
      'webhook-id': 'msg_1',
      'webhook-timestamp': String(Math.floor(Date.now() / 1000)),
      'webhook-signature': 'v1,this-is-not-a-real-signature',
    });
    const got = await provider.verifyCalendarEvent({
      headers,
      rawBody: JSON.stringify({ event: 'calendar.sync_events', data: { calendar_id: CAL } }),
      secret: 'whsec_dGVzdC1zZWNyZXQtdmFsdWU=',
    });
    expect(got).toBeNull();
  });

  test('a calendar webhook with no signature headers at all is refused', async () => {
    const got = await provider.verifyCalendarEvent({
      headers: new Headers({}),
      rawBody: JSON.stringify({ event: 'calendar.sync_events', data: { calendar_id: CAL } }),
      secret: 'whsec_dGVzdC1zZWNyZXQtdmFsdWU=',
    });
    expect(got).toBeNull();
  });
});

describe('should a bot go to this meeting?', () => {
  const event = (over: Partial<CalendarEvent> = {}): CalendarEvent => ({
    id: 'event-1',
    icalUid: null,
    title: 'Weekly catch-up',
    startsAt: '2026-12-04T09:00:00Z',
    endsAt: null,
    meetingUrl: LINK,
    platform: 'meet',
    attendees: [{ email: 'sam@example.com', name: null }, { email: 'guest@other.com', name: null }],
    organizerEmail: 'sam@example.com',
    isDeleted: false,
    bots: [],
    ...over,
  });

  const rules = (over: Partial<Parameters<typeof wantsBot>[1]> = {}) => ({
    rule: 'chosen' as const,
    skipWords: [],
    skipWithoutOutsideGuests: false,
    connectedEmail: 'sam@example.com',
    ...over,
  });

  test('the default records nothing by itself', () => {
    expect(wantsBot(event(), rules(), null).wanted).toBe(false);
  });

  test('turning one meeting on is enough under the default', () => {
    expect(wantsBot(event(), rules(), 'on').wanted).toBe(true);
  });

  test('turning one meeting OFF beats every rule, in both directions', () => {
    // Without this, the next sync would put the bot straight back.
    expect(wantsBot(event(), rules({ rule: 'any_link' }), 'off').wanted).toBe(false);
    expect(wantsBot(event(), rules({ rule: 'organizer' }), 'off').wanted).toBe(false);
  });

  test('the organizer rule only takes meetings this person organised', () => {
    expect(wantsBot(event(), rules({ rule: 'organizer' }), null).wanted).toBe(true);
    expect(
      wantsBot(event({ organizerEmail: 'someone@else.com' }), rules({ rule: 'organizer' }), null)
        .wanted,
    ).toBe(false);
    // Case and spacing in an address mean nothing.
    expect(
      wantsBot(event({ organizerEmail: ' SAM@Example.com ' }), rules({ rule: 'organizer' }), null)
        .wanted,
    ).toBe(true);
  });

  test('the broadest rule takes anything with a video link, and nothing without one', () => {
    expect(wantsBot(event(), rules({ rule: 'any_link' }), null).wanted).toBe(true);
    expect(
      wantsBot(event({ meetingUrl: null, platform: null }), rules({ rule: 'any_link' }), null).wanted,
    ).toBe(false);
  });

  test('a cancelled meeting is never wanted, whatever anybody chose', () => {
    expect(wantsBot(event({ isDeleted: true }), rules({ rule: 'any_link' }), 'on').wanted).toBe(false);
  });

  test('a skip word stops a rule, and says which word it was', () => {
    const got = wantsBot(
      event({ title: 'Personal: 1:1 with Sam' }),
      rules({ rule: 'any_link', skipWords: ['1:1'] }),
      null,
    );
    expect(got.wanted).toBe(false);
    expect(got.why).toContain('1:1');
  });

  test('a skip word is matched whatever the case, and a blank word matches nothing', () => {
    expect(
      wantsBot(event({ title: 'PRIVATE review' }), rules({ rule: 'any_link', skipWords: ['private'] }), null)
        .wanted,
    ).toBe(false);
    expect(
      wantsBot(event(), rules({ rule: 'any_link', skipWords: ['', '   '] }), null).wanted,
    ).toBe(true);
  });

  test('a skip word does NOT override a meeting the person turned on by hand', () => {
    // They looked at that one meeting and said yes. A list of words is a rule, not a veto.
    expect(
      wantsBot(event({ title: 'Private chat' }), rules({ skipWords: ['private'] }), 'on').wanted,
    ).toBe(true);
  });

  test('skipping internal meetings uses the domain, not the address', () => {
    const internal = event({
      attendees: [{ email: 'sam@example.com', name: null }, { email: 'dev@example.com', name: null }],
    });
    expect(
      wantsBot(internal, rules({ rule: 'any_link', skipWithoutOutsideGuests: true }), null).wanted,
    ).toBe(false);
    expect(
      wantsBot(event(), rules({ rule: 'any_link', skipWithoutOutsideGuests: true }), null).wanted,
    ).toBe(true);
  });

  test('when Gyan cannot tell whose domain is whose, it does not use that as a reason to skip', () => {
    // Silently skipping on a fact nobody is sure of is the worse failure of the two.
    expect(hasOutsideGuest(event(), 'not-an-address')).toBe(true);
    expect(hasOutsideGuest(event({ attendees: [] }), 'sam@example.com')).toBe(false);
  });
});
