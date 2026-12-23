/**
 * @jest-environment node
 */
/**
 * Sending a bot, and taking in the recording it made, end to end with nothing real.
 *
 * The stand-in database answers like a real Supabase call -- a builder with a `then` and nothing
 * else -- because standing in with a real promise is what hid a crash for a whole day on
 * 2026-11-20. See __mocks__/supabase-answer.ts.
 */
import { PLATFORM_ROWS, rowsWithOff } from '../__mocks__/platform-rows';
import { answer } from '../__mocks__/supabase-answer';
import { BOT_FAILURES, BOT_MESSAGES } from '../supabase/functions/_shared/meeting-bot/provider';
import { readPlatforms } from '../supabase/functions/_shared/meeting-bot/platforms';
import {
  costFor,
  messageForCode,
  runBotRecording,
  runSharedBotRecording,
  runStartBot,
  reasonCodeFor,
  statusForCode,
} from '../supabase/functions/bot/pipeline';
import type { MeetingBotProvider } from '../supabase/functions/_shared/meeting-bot/provider';
import { ProviderError } from '../supabase/functions/_shared/meeting-bot/provider';

const NOTE = '33333333-3333-4333-8333-333333333333';
const ACCOUNT = '22222222-2222-4222-8222-222222222222';
const USER = '11111111-1111-4111-8111-111111111111';
const LINK = 'https://meet.google.com/abc-defg-hij';

/** A database that answers what it is told and remembers what it was asked. */
function fakeDb(answers: Record<string, { data?: unknown; error?: { message: string } }> = {}) {
  const calls: { name: string; args: Record<string, unknown> }[] = [];
  return {
    calls,
    db: {
      rpc(name: string, args: Record<string, unknown>) {
        calls.push({ name, args });
        const given = answers[name];
        return answer({ data: given?.data ?? null, error: given?.error ?? null });
      },
    },
  };
}

function fakeProvider(over: Partial<MeetingBotProvider> = {}): MeetingBotProvider {
  return {
    name: 'test-service',
    usdPerHour: 0.5,
    startBot: async () => ({ externalId: 'bot-1' }),
    stopBot: async () => undefined,
    verifyEvent: async () => ({ kind: 'ignore', why: 'not used here' }),
    findAudio: async () => ({
      audio: { url: 'https://files.example/a', contentType: 'audio/mpeg', seconds: 600 },
      everRecorded: true,
    }),
    deleteRecording: async () => undefined,
    // The calendar half (prompt 15). None of it is reached by the link-pasting pipeline this
    // file tests, so these only exist to satisfy the contract.
    connectCalendar: async () => ({ externalId: 'cal-1', status: 'connected' as const, email: null }),
    retrieveCalendar: async () => ({ externalId: 'cal-1', status: 'connected' as const, email: null }),
    deleteCalendar: async () => undefined,
    listCalendarEvents: async () => ({ events: [], next: null }),
    scheduleBotForEvent: async () => ({ externalId: 'bot-1' }),
    unscheduleBotForEvent: async () => undefined,
    verifyCalendarEvent: async () => ({ kind: 'ignore' as const, why: 'not used here' }),
    ...over,
  };
}

const startOptions = (over: Record<string, unknown> = {}) => ({
  noteId: NOTE,
  accountId: ACCOUNT,
  userId: USER,
  link: LINK,
  // The real seed rows, read the way the server reads them. Which platforms exist is a table now,
  // so the pipeline is handed the rows rather than knowing three words (prompt 15.5).
  platforms: readPlatforms(PLATFORM_ROWS),
  consentVersion: 'v1',
  consentHash: 'v1-abc-100',
  askedBy: 'Sam Carter',
  apiKey: 'test-key',
  retentionHours: 24,
  ...over,
});

const started = { start_bot_note: { data: [{ bot_name: 'gyan Notetaker (Sam Carter)', max_minutes: 60 }] } };

describe('sending a bot', () => {
  test('writes the note and the bot row BEFORE anything is spent', async () => {
    const { db, calls } = fakeDb(started);
    const result = await runStartBot({ ...startOptions(), db, provider: fakeProvider() });
    expect(result.ok).toBe(true);
    // The database decides, then the money is spent, then the id is written down.
    expect(calls.map((c) => c.name)).toEqual(['start_bot_note', 'attach_bot']);
  });

  test('tells the database which platform the link is for, not the app', async () => {
    const { db, calls } = fakeDb(started);
    await runStartBot({ ...startOptions(), db, provider: fakeProvider() });
    expect(calls[0].args.p_platform).toBe('meet');
    expect(calls[0].args.p_meeting_url).toBe(LINK);
  });

  test('the consent travels with it, and is what the database stores', async () => {
    const { db, calls } = fakeDb(started);
    await runStartBot({ ...startOptions(), db, provider: fakeProvider() });
    expect(calls[0].args.p_consent_version).toBe('v1');
    expect(calls[0].args.p_consent_hash).toBe('v1-abc-100');
  });

  test('A LINK WE DO NOT SUPPORT NEVER REACHES THE DATABASE, let alone the service', async () => {
    for (const bad of [
      'not a link at all',
      'https://example.com/meeting/1',
      'http://meet.google.com/abc-defg-hij',
      'https://zoom.us/about',
      '',
    ]) {
      const { db, calls } = fakeDb(started);
      const result = await runStartBot({ ...startOptions({ link: bad }), db, provider: fakeProvider() });
      expect(result.ok).toBe(false);
      expect(calls).toEqual([]);
    }
  });

  test('A PLATFORM THE FOUNDER HAS SWITCHED OFF NEVER REACHES THE DATABASE either', async () => {
    // The promise of the platforms table (prompt 15.5): one click in the Supabase dashboard and
    // nothing can send a bot to that kind of call. The message is its own, because a platform
    // that is off this week is not the same thing as a link Gyan has never understood.
    let asked = false;
    const { db, calls } = fakeDb(started);
    const result = await runStartBot({
      ...startOptions({
        link: 'https://acme.webex.com/meet/sam',
        platforms: readPlatforms(rowsWithOff('webex')),
      }),
      db,
      provider: fakeProvider({
        startBot: async () => {
          asked = true;
          return { externalId: 'bot-1' };
        },
      }),
    });
    expect(result).toMatchObject({ ok: false, code: 'platform_off' });
    expect(result.ok === false && result.message).toContain('Webex');
    expect(calls).toEqual([]);
    expect(asked).toBe(false);
  });

  test('and the same link works when it is switched on', async () => {
    const { db, calls } = fakeDb(started);
    const result = await runStartBot({
      ...startOptions({ link: 'https://acme.webex.com/meet/sam' }),
      db,
      provider: fakeProvider(),
    });
    expect(result.ok).toBe(true);
    expect(calls[0].args.p_platform).toBe('webex');
  });

  test('a message about a bad link names the platforms that ARE on, not three from 2026', async () => {
    const { db } = fakeDb(started);
    const result = await runStartBot({
      ...startOptions({ link: 'https://join.skype.com/abc' }),
      db,
      provider: fakeProvider(),
    });
    expect(result.ok).toBe(false);
    const said = result.ok === false ? result.message : '';
    for (const label of ['Zoom', 'Google Meet', 'Microsoft Teams', 'Webex', 'GoTo Meeting']) {
      expect(said).toContain(label);
    }
  });

  test('WITH NO PLATFORMS AT ALL, it does not blame the link', async () => {
    // The only way to get here is the meeting_platforms table being missing or empty -- a
    // database that has not had `supabase db push --remote` run on it. It happened on
    // 2026-12-09, to a perfectly good Zoom link, and the message sent the founder hunting for a
    // typo in a link that was fine. An empty table is not a fact about the link.
    const { db, calls } = fakeDb(started);
    const result = await runStartBot({
      ...startOptions({ link: 'https://us06web.zoom.us/w/83452245027?tk=abc', platforms: [] }),
      db,
      provider: fakeProvider(),
    });

    expect(result.ok).toBe(false);
    const said = result.ok === false ? result.message : '';
    expect(said).toBe(BOT_MESSAGES.noPlatformsSetUp);
    expect(said).toContain('not with your link');
    expect(said).not.toContain('could not read that as a meeting link');
    // And the broken English the first version of this produced: "to a a video call call".
    expect(said).not.toMatch(/\ba a\b/);
    expect(calls).toEqual([]);
  });

  test('and the same is true when every platform is switched off', async () => {
    const allOff = readPlatforms(
      PLATFORM_ROWS.map((row) => ({ ...row, enabled: false })),
    );
    const { db } = fakeDb(started);
    const result = await runStartBot({
      ...startOptions({ link: 'https://zoom.us/j/1234567890', platforms: allOff }),
      db,
      provider: fakeProvider(),
    });
    expect(result.ok).toBe(false);
    // Zoom IS known, so this is the "switched off" message -- and it must not go on to offer a
    // list of other platforms when there are none left to offer.
    const said = result.ok === false ? result.message : '';
    expect(said).toBe('Gyan has Zoom switched off just now.');
    expect(said).not.toMatch(/\ba a\b/);
  });

  test('THE PLATFORM ROW DECIDES whether the notice is sent and how long it waits', async () => {
    // Both used to be tables inside the vendor's file. GoTo cannot carry the notice at all, so
    // the request must not even try -- see __tests__/bot-provider-test.ts for the wire shape.
    const seen: { chatNotice?: boolean; waitingRoomSeconds?: number | null }[] = [];
    for (const link of ['https://zoom.us/j/1234567890', 'https://gotomeet.me/samcarter']) {
      const { db } = fakeDb(started);
      await runStartBot({
        ...startOptions({ link }),
        db,
        provider: fakeProvider({
          startBot: async (request: { chatNotice: boolean; waitingRoomSeconds: number | null }) => {
            seen.push({
              chatNotice: request.chatNotice,
              waitingRoomSeconds: request.waitingRoomSeconds,
            });
            return { externalId: 'bot-1' };
          },
        }),
      });
    }
    expect(seen).toEqual([
      { chatNotice: true, waitingRoomSeconds: 1200 },
      { chatNotice: false, waitingRoomSeconds: 1200 },
    ]);
  });

  test('a bot the service refuses is failed WITH A CODE, so the note can offer a way forward', async () => {
    const { db, calls } = fakeDb(started);
    await runStartBot({
      ...startOptions(),
      db,
      provider: fakeProvider({
        startBot: async () => {
          throw new Error('nope');
        },
      }),
    });
    const failed = calls.find((c) => c.name === 'fail_bot');
    expect(failed?.args.p_failure_code).toBe('unknown');
    expect(failed?.args.p_reason).toBe(BOT_MESSAGES.couldNotStart);
  });

  test('THE SWITCH BEING OFF STOPS IT, and nothing is spent', async () => {
    let asked = false;
    const { db, calls } = fakeDb({ start_bot_note: { error: { message: 'bot_not_enabled' } } });
    const result = await runStartBot({
      ...startOptions(),
      db,
      provider: fakeProvider({
        startBot: async () => {
          asked = true;
          return { externalId: 'bot-1' };
        },
      }),
    });
    expect(result).toMatchObject({ ok: false, message: expect.stringContaining('not switched on') });
    // THE POINT OF THIS TEST: the paid service was never asked. Nothing was spent.
    expect(asked).toBe(false);
    // The refusal is written down, which costs nothing and is new as of 2026-12-22: until then
    // `bot_attempts` had a 'refused' result that nothing ever wrote, so the one place built to
    // show a cap being hit read zero for ever.
    expect(calls.map((c) => c.name)).toEqual(['start_bot_note', 'record_bot_attempt']);
    const written = calls.find((c) => c.name === 'record_bot_attempt');
    expect(written?.args).toMatchObject({ p_result: 'refused', p_reason_code: 'not_enabled' });
  });

  test.each([
    ['bot_no_hours', 'does not include'],
    ['bot_hours_used', 'used all your meeting bot hours'],
    ['bot_day_cap_account', 'used its meeting bot time for today'],
    ['bot_day_cap_service', 'safety limit'],
    ['limit_reached', 'all your meetings for this month'],
  ])('%s stops it, and says which limit it was', async (code, words) => {
    const { db } = fakeDb({ start_bot_note: { error: { message: `error: ${code}` } } });
    const result = await runStartBot({ ...startOptions(), db, provider: fakeProvider() });
    expect(result).toMatchObject({ ok: false, message: expect.stringContaining(words) });
  });

  test('A NOTE IS NEVER LEFT LOOKING BUSY when the service refuses', async () => {
    // The worst outcome would be a note sitting on "Joining" for ever, which looks like it is
    // working and never will be. So the note is told the truth immediately.
    const { db, calls } = fakeDb(started);
    const result = await runStartBot({
      ...startOptions(),
      db,
      provider: fakeProvider({
        startBot: async () => {
          throw new ProviderError('That link did not work. Check you pasted the whole invitation link.');
        },
      }),
    });
    expect(result).toMatchObject({ ok: false, message: 'That link did not work. Check you pasted the whole invitation link.' });
    expect(calls.map((c) => c.name)).toEqual(['start_bot_note', 'fail_bot']);
    expect(calls[1].args.p_reason).toBe('That link did not work. Check you pasted the whole invitation link.');
  });

  test('a problem that is not the service saying no still fails the note, with plain words', async () => {
    const { db, calls } = fakeDb(started);
    const result = await runStartBot({
      ...startOptions(),
      db,
      provider: fakeProvider({
        startBot: async () => {
          throw new Error('socket hang up');
        },
      }),
    });
    expect(result.ok).toBe(false);
    // Never the raw problem. A person does not need to read "socket hang up".
    expect((result as { message: string }).message).not.toContain('socket');
    expect(calls[1].name).toBe('fail_bot');
  });

  test('the bot is named by the DATABASE, never by this code', async () => {
    const { db } = fakeDb({ start_bot_note: { data: [{ bot_name: 'A Different Name', max_minutes: null }] } });
    const result = await runStartBot({ ...startOptions(), db, provider: fakeProvider() });
    expect(result).toMatchObject({ ok: true, botName: 'A Different Name' });
  });

  test('the notice said in the meeting is cut to what the strictest platform accepts', async () => {
    let said = '';
    const { db } = fakeDb({
      start_bot_note: { data: [{ bot_name: 'x'.repeat(400), max_minutes: 60 }] },
    });
    await runStartBot({
      ...startOptions({ askedBy: 'y'.repeat(400) }),
      db,
      provider: fakeProvider({
        startBot: async (r) => {
          said = r.consentMessage;
          return { externalId: 'bot-1' };
        },
      }),
    });
    // Google Meet refuses anything longer, and a notice that silently fails on one platform
    // would be worse than no feature at all.
    expect(said.length).toBeLessThanOrEqual(500);
  });
});

describe('which answer the app gets', () => {
  test.each([
    ['bot_not_enabled', 403],
    ['not_allowed', 403],
    ['bot_no_hours', 402],
    ['bot_hours_used', 402],
    ['bot_day_cap_account', 402],
    ['bot_day_cap_service', 402],
    ['limit_reached', 402],
    ['bad_platform', 400],
    ['no_consent', 400],
    // The bot service refusing is not Gyan crashing, and the status says so.
    ['provider_refused', 502],
    ['something_else', 500],
  ])('%s answers %i', (code, status) => {
    expect(statusForCode(code)).toBe(status);
  });

  test('every refusal is a sentence, with no code in it', () => {
    for (const code of [
      'bot_not_enabled', 'bot_no_hours', 'bot_hours_used', 'bot_day_cap_account',
      'bot_day_cap_service', 'limit_reached', 'bad_platform', 'not_allowed', 'anything_else',
    ]) {
      const message = messageForCode(code);
      expect(message.endsWith('.')).toBe(true);
      expect(message).not.toContain('_');
    }
  });
});

describe('taking in the recording', () => {
  const files = () => {
    const uploads: { path: string; contentType: string }[] = [];
    return {
      uploads,
      files: {
        upload: (path: string, _body: unknown, contentType: string) => {
          uploads.push({ path, contentType });
          return answer({ error: null });
        },
      },
    };
  };

  /** A fetch that hands back some bytes, standing in for the download. */
  const downloader = (() => {
    const calls: string[] = [];
    const go = (async (url: string | URL | Request) => {
      calls.push(String(url));
      return { ok: true, status: 200, arrayBuffer: async () => new ArrayBuffer(1024) } as Response;
    }) as unknown as typeof fetch;
    return { go, calls };
  })();

  const options = (over: Record<string, unknown> = {}) => ({
    noteId: NOTE,
    accountId: ACCOUNT,
    externalId: 'bot-1',
    apiKey: 'test-key',
    fetcher: downloader.go,
    startTranscript: async () => undefined,
    ...over,
  });

  test('OUR OWN COPY COMES FIRST, and only then is the service\'s copy deleted', async () => {
    const order: string[] = [];
    const { db } = fakeDb();
    const f = files();
    const result = await runBotRecording({
      ...options(),
      db,
      files: {
        upload: (path, body, contentType) => {
          order.push('upload');
          return f.files.upload(path, body, contentType);
        },
      },
      provider: fakeProvider({
        deleteRecording: async () => {
          order.push('delete at the service');
        },
      }),
      startTranscript: async () => {
        order.push('start the transcript');
      },
    });
    expect(result.ok).toBe(true);
    expect(order).toEqual(['upload', 'delete at the service', 'start the transcript']);
  });

  test('stores it inside the account\'s own folder, as audio', async () => {
    const { db } = fakeDb();
    const f = files();
    await runBotRecording({ ...options(), db, files: f.files, provider: fakeProvider() });
    expect(f.uploads).toEqual([
      { path: `${ACCOUNT}/${NOTE}/meeting.mp3`, contentType: 'audio/mpeg' },
    ]);
  });

  test('hands the note to the ordinary pipeline, with the cost in minutes', async () => {
    const { db, calls } = fakeDb();
    const f = files();
    await runBotRecording({ ...options(), db, files: f.files, provider: fakeProvider() });
    const ready = calls.find((c) => c.name === 'bot_recording_ready');
    expect(ready?.args).toMatchObject({
      p_meeting_id: NOTE,
      p_file_path: `${ACCOUNT}/${NOTE}/meeting.mp3`,
      p_recording_seconds: 600,
      p_provider: 'test-service',
    });
    // Ten minutes at fifty cents an hour.
    expect(ready?.args.p_cost).toBeCloseTo(0.083333, 5);
  });

  test('a call with no recording fails the note with plain words, rather than hanging', async () => {
    const { db, calls } = fakeDb();
    const f = files();
    const result = await runBotRecording({
      ...options(),
      db,
      files: f.files,
      provider: fakeProvider({ findAudio: async () => ({ audio: null, everRecorded: true }) }),
    });
    expect(result.ok).toBe(false);
    expect(calls.map((c) => c.name)).toEqual(['fail_bot']);
    expect(f.uploads).toEqual([]);
    // It DID record, so the reason is about the recording.
    expect(calls[0].args.p_reason).toBe(BOT_MESSAGES.noAudio);
  });

  test('A BOT NOBODY LET IN says exactly that, and does not blame the recording', async () => {
    // The real failure of 2026-11-30: the bot sat in the waiting room, the call ended around it,
    // and the note said "could not get the recording" -- which sent somebody looking for a bug in
    // Gyan when all that had happened is that nobody pressed Admit.
    const { db, calls } = fakeDb();
    const f = files();
    const result = await runBotRecording({
      ...options(),
      db,
      files: f.files,
      provider: fakeProvider({ findAudio: async () => ({ audio: null, everRecorded: false }) }),
    });
    if (result.ok) throw new Error('the note should have failed');
    expect(result.message).toBe(BOT_MESSAGES.neverAdmitted);
    expect(calls[0].args.p_reason).toBe(BOT_MESSAGES.neverAdmitted);
    // Says what to do differently, which "could not get the recording" never did.
    expect(result.message).toMatch(/waiting room/i);
    expect(f.uploads).toEqual([]);
  });

  test('a recording too big to store fails the note, and says what to think about it', async () => {
    const { db, calls } = fakeDb();
    const result = await runBotRecording({
      ...options(),
      db,
      files: { upload: () => answer({ error: { message: 'exceeded the maximum allowed size' } }) },
      provider: fakeProvider(),
    });
    expect(result).toMatchObject({ ok: false, message: expect.stringContaining('longer than Gyan can store') });
    expect(calls.map((c) => c.name)).toEqual(['fail_bot']);
  });

  test('a download that will not come fails the note rather than storing nothing quietly', async () => {
    const broken = (async () => ({ ok: false, status: 403 }) as Response) as unknown as typeof fetch;
    const { db, calls } = fakeDb();
    const f = files();
    const result = await runBotRecording({
      ...options({ fetcher: broken }),
      db,
      files: f.files,
      provider: fakeProvider(),
    });
    expect(result.ok).toBe(false);
    expect(calls.map((c) => c.name)).toEqual(['fail_bot']);
  });

  test('A FAILURE TO DELETE THE SERVICE\'S COPY NEVER UNDOES THE NOTE', async () => {
    // The note is already safe and queued. The retention set when the bot was sent clears the
    // copy by itself within a day, so this is written down and swallowed.
    const { db, calls } = fakeDb();
    const f = files();
    const result = await runBotRecording({
      ...options(),
      db,
      files: f.files,
      provider: fakeProvider({
        deleteRecording: async () => {
          throw new Error('nope');
        },
      }),
    });
    expect(result).toMatchObject({ ok: true, deletedAtProvider: false });
    expect(calls.map((c) => c.name)).toContain('bot_recording_ready');
    expect(calls.map((c) => c.name)).not.toContain('mark_bot_media_deleted');
  });

  test('and a transcript that will not start does not undo it either', async () => {
    const { db } = fakeDb();
    const f = files();
    const result = await runBotRecording({
      ...options({
        startTranscript: async () => {
          throw new Error('nope');
        },
      }),
      db,
      files: f.files,
      provider: fakeProvider(),
    });
    expect(result.ok).toBe(true);
  });

  test('uses its own guess at the length only when the service did not say', async () => {
    const { db, calls } = fakeDb();
    const f = files();
    await runBotRecording({
      ...options({ fallbackSeconds: 300 }),
      db,
      files: f.files,
      provider: fakeProvider({
        findAudio: async () => ({
          audio: { url: 'https://files.example/a', contentType: 'audio/mpeg', seconds: null },
          everRecorded: true,
        }),
      }),
    });
    expect(calls.find((c) => c.name === 'bot_recording_ready')?.args.p_recording_seconds).toBe(300);
  });
});

describe('what a bot costs', () => {
  test('is charged by the second, not rounded up to an hour', () => {
    expect(costFor(3600, 0.5)).toBeCloseTo(0.5, 6);
    expect(costFor(1800, 0.5)).toBeCloseTo(0.25, 6);
    expect(costFor(60, 0.5)).toBeCloseTo(0.008333, 6);
  });

  test('a call that never happened costs nothing, and never goes negative', () => {
    expect(costFor(0, 0.5)).toBe(0);
    expect(costFor(-10, 0.5)).toBe(0);
  });
});

describe('a recording of unknown length still costs what it cost', () => {
  test('Gyan falls back to its own clock rather than logging nothing', async () => {
    // The service does not always say how long a recording is. Without a fallback the cost row
    // would be zero, which would under-count the bill AND let the daily caps drift upward,
    // because the caps are counted from those same rows.
    const { db, calls } = fakeDb();
    const uploaded = { upload: () => answer({ error: null }) };
    const go = (async () => ({ ok: true, status: 200, arrayBuffer: async () => new ArrayBuffer(8) }) as Response) as unknown as typeof fetch;
    await runBotRecording({
      db,
      files: uploaded,
      provider: fakeProvider({
        findAudio: async () => ({
          audio: { url: 'https://files.example/a', contentType: 'audio/mpeg', seconds: null },
          everRecorded: true,
        }),
      }),
      noteId: NOTE,
      accountId: ACCOUNT,
      externalId: 'bot-1',
      apiKey: 'test-key',
      fallbackSeconds: 1800,
      fetcher: go,
      startTranscript: async () => undefined,
    });
    const ready = calls.find((c) => c.name === 'bot_recording_ready');
    expect(ready?.args.p_recording_seconds).toBe(1800);
    expect(ready?.args.p_cost).toBeCloseTo(0.25, 5);
  });
});

describe('one bot, several notes', () => {
  // Since 2026-12-03 a single bot can feed more than one note: the founder chose one notetaker
  // per meeting across the whole of Gyan, so two accounts in the same call share a bot and each
  // keep their own note. Without the fan-out the second note would sit on "Joining" for ever.
  const ACCOUNT_B = '55555555-5555-4555-8555-555555555555';
  const NOTE_B = '66666666-6666-4666-8666-666666666666';

  const twoNotes = (over: Record<string, unknown> = {}) => [
    { noteId: NOTE, accountId: ACCOUNT, startTranscript: async () => undefined, ...over },
    { noteId: NOTE_B, accountId: ACCOUNT_B, startTranscript: async () => undefined, ...over },
  ];

  const recorder = () => {
    const uploads: { path: string; contentType: string }[] = [];
    return {
      uploads,
      files: {
        upload: (path: string, _body: unknown, contentType: string) => {
          uploads.push({ path, contentType });
          return answer({ error: null });
        },
      },
    };
  };

  const fetched = () => {
    const calls: string[] = [];
    const go = (async (url: string | URL | Request) => {
      calls.push(String(url));
      return { ok: true, status: 200, arrayBuffer: async () => new ArrayBuffer(1024) } as Response;
    }) as unknown as typeof fetch;
    return { go, calls };
  };

  test('the recording is fetched ONCE, however many notes are waiting on it', async () => {
    const { db } = fakeDb();
    const f = recorder();
    const download = fetched();
    await runSharedBotRecording({
      db,
      files: f.files,
      provider: fakeProvider(),
      externalId: 'bot-1',
      apiKey: 'test-key',
      fetcher: download.go,
      notes: twoNotes(),
    });
    // One download. Paying for a shared bot twice would defeat the whole point of sharing it.
    expect(download.calls).toHaveLength(1);
  });

  test('each note gets its own copy, inside its OWN account\u2019s folder', async () => {
    // A shared file would have to live under one account, and the other account could not read
    // it under Gyan's storage rules -- so the second note would exist and be permanently empty.
    const { db } = fakeDb();
    const f = recorder();
    await runSharedBotRecording({
      db,
      files: f.files,
      provider: fakeProvider(),
      externalId: 'bot-1',
      apiKey: 'test-key',
      fetcher: fetched().go,
      notes: twoNotes(),
    });
    expect(f.uploads.map((u) => u.path)).toEqual([
      `${ACCOUNT}/${NOTE}/meeting.mp3`,
      `${ACCOUNT_B}/${NOTE_B}/meeting.mp3`,
    ]);
  });

  test('every account is charged its own minutes against its own caps', async () => {
    // Deliberate: the caps exist to stop one account spending Gyan's money, and an account that
    // recorded a meeting has recorded a meeting whoever else was also recording it.
    const { db, calls } = fakeDb();
    await runSharedBotRecording({
      db,
      files: recorder().files,
      provider: fakeProvider(),
      externalId: 'bot-1',
      apiKey: 'test-key',
      fetcher: fetched().go,
      notes: twoNotes(),
    });
    const ready = calls.filter((c) => c.name === 'bot_recording_ready');
    expect(ready.map((c) => c.args.p_meeting_id)).toEqual([NOTE, NOTE_B]);
    expect(ready.map((c) => c.args.p_file_path)).toEqual([
      `${ACCOUNT}/${NOTE}/meeting.mp3`,
      `${ACCOUNT_B}/${NOTE_B}/meeting.mp3`,
    ]);
  });

  test('the service\u2019s copy is deleted ONCE, after every note is safe', async () => {
    const order: string[] = [];
    const { db } = fakeDb();
    let deletes = 0;
    await runSharedBotRecording({
      db,
      files: {
        upload: (path) => {
          order.push(`upload ${path.split('/')[0]}`);
          return answer({ error: null });
        },
      },
      provider: fakeProvider({
        deleteRecording: async () => {
          deletes++;
          order.push('delete at the service');
        },
      }),
      externalId: 'bot-1',
      apiKey: 'test-key',
      fetcher: fetched().go,
      notes: twoNotes(),
    });
    expect(deletes).toBe(1);
    expect(order).toEqual([
      `upload ${ACCOUNT}`,
      `upload ${ACCOUNT_B}`,
      'delete at the service',
    ]);
  });

  test('every note is handed to the transcript step', async () => {
    const started: string[] = [];
    const { db } = fakeDb();
    const results = await runSharedBotRecording({
      db,
      files: recorder().files,
      provider: fakeProvider(),
      externalId: 'bot-1',
      apiKey: 'test-key',
      fetcher: fetched().go,
      notes: [
        {
          noteId: NOTE,
          accountId: ACCOUNT,
          startTranscript: async () => {
            started.push(NOTE);
          },
        },
        {
          noteId: NOTE_B,
          accountId: ACCOUNT_B,
          startTranscript: async () => {
            started.push(NOTE_B);
          },
        },
      ],
    });
    expect(started).toEqual([NOTE, NOTE_B]);
    expect(results.every((r) => r.ok)).toBe(true);
  });

  test('one note failing does not take the other down with it', async () => {
    const { db } = fakeDb();
    let first = true;
    const results = await runSharedBotRecording({
      db,
      files: {
        upload: () => {
          if (first) {
            first = false;
            return answer({ error: { message: 'exceeded the maximum allowed size' } });
          }
          return answer({ error: null });
        },
      },
      provider: fakeProvider(),
      externalId: 'bot-1',
      apiKey: 'test-key',
      fetcher: fetched().go,
      notes: twoNotes(),
    });
    expect(results[0].ok).toBe(false);
    expect(results[1].ok).toBe(true);
  });

  test('no audio at all fails EVERY note, each with the right reason', async () => {
    const { db, calls } = fakeDb();
    const results = await runSharedBotRecording({
      db,
      files: recorder().files,
      provider: fakeProvider({
        findAudio: async () => ({ audio: null, everRecorded: false }),
      }),
      externalId: 'bot-1',
      apiKey: 'test-key',
      fetcher: fetched().go,
      notes: twoNotes(),
    });
    expect(results).toHaveLength(2);
    expect(results.every((r) => !r.ok)).toBe(true);
    const failed = calls.filter((c) => c.name === 'fail_bot');
    expect(failed.map((c) => c.args.p_meeting_id)).toEqual([NOTE, NOTE_B]);
    // "Nobody let Gyan in" and "could not get the recording" are different things to the person.
    expect(failed.every((c) => c.args.p_reason === BOT_MESSAGES.neverAdmitted)).toBe(true);
  });

  test('no notes at all does nothing and asks the service nothing', async () => {
    const { db, calls } = fakeDb();
    let asked = 0;
    const results = await runSharedBotRecording({
      db,
      files: recorder().files,
      provider: fakeProvider({
        findAudio: async () => {
          asked++;
          return { audio: null, everRecorded: true };
        },
      }),
      externalId: 'bot-1',
      apiKey: 'test-key',
      notes: [],
    });
    expect(results).toEqual([]);
    expect(asked).toBe(0);
    expect(calls).toEqual([]);
  });
});

/**
 * EVERY REFUSAL GETS ITS OWN SHORT WORD, and none of them is a sentence.
 *
 * `bot_attempts` exists to answer "how often does a bot actually work, per platform", and its
 * standing promise is that no words from any meeting ever reach it: no title, no link, no
 * participant, no address. The database's raw error text is the one place such a thing could
 * leak in, so a refusal is translated into Gyan's own vocabulary before it is written.
 *
 * The column is 40 characters. These are all well inside it.
 */
describe('the word written down for a refused bot', () => {
  test.each([
    ['bot_not_enabled', 'not_enabled'],
    ['bot_no_hours', 'no_hours'],
    ['bot_hours_used', 'hours_used'],
    ['bot_day_cap_account', 'day_cap_account'],
    ['bot_day_cap_service', 'day_cap_service'],
    ['limit_reached', 'monthly_limit'],
    ['platform_off', 'platform_off'],
    ['bad_platform', 'bad_platform'],
    ['no_consent', 'no_consent'],
    ['not_allowed', 'not_allowed'],
  ])('%s is written down as %s', (code, word) => {
    expect(reasonCodeFor(code)).toBe(word);
    expect(reasonCodeFor(code).length).toBeLessThanOrEqual(40);
  });

  test('a code nobody has seen before still gets a word rather than nothing', () => {
    expect(reasonCodeFor('something_entirely_new')).toBe('refused');
  });

  /**
   * THE ONE THAT MATTERS: a database error carrying a meeting's own words must not end up in the
   * table. Postgres puts the offending value into some of its messages, so this is not far-fetched.
   */
  test('a refusal carrying a meeting title does not write the title', () => {
    const nasty = 'not_allowed: while booking "Acme layoffs Q3 - confidential"';
    const written = reasonCodeFor(nasty);
    expect(written).toBe('not_allowed');
    expect(written).not.toContain('Acme');
    expect(written).not.toContain('confidential');
  });
});
