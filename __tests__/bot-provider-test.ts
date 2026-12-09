/**
 * @jest-environment node
 */
/**
 * What Gyan asks the bot service for, and what it makes of the answers.
 *
 * Three things are worth proving here rather than reading:
 *
 *   1. The request asks for AUDIO ONLY and NO TRANSCRIPTION. Deepgram already does that job and
 *      is already paid for; asking the bot service as well would quietly double the bill and send
 *      every recording through a second speech provider.
 *   2. An unknown status code is IGNORED, never failed. The service's own documentation says not
 *      to treat its codes as a fixed list, and a code nobody has seen before must not turn
 *      somebody's meeting into a failed note.
 *   3. The audio is FOUND BY LOOKING, not by a guessed key name. Their download-schemas page does
 *      not document an audio shortcut at all, so the name is not something to rely on.
 *
 * No network call is made: a stand-in fetch answers everything.
 */
import { FAILURE_CODES as APP_FAILURE_CODES } from '@/content/bot-failures';
import { FAILURE_CODES } from '../supabase/functions/_shared/meeting-bot/provider';
import {
  audioFromBot,
  failureForSubCode,
  messageForStartStatus,
  provider,
  readEvent,
  reasonForSubCode,
} from '../supabase/functions/_shared/meeting-bot/recall';

const KEY = 'test-key-not-a-real-one';

/** A stand-in fetch that records what it was asked and answers what it is told to. */
function fakeFetch(answer: { ok?: boolean; status?: number; body?: unknown }) {
  const calls: { url: string; init?: RequestInit }[] = [];
  const go = (async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), init });
    return {
      ok: answer.ok ?? true,
      status: answer.status ?? 200,
      json: async () => answer.body ?? {},
    } as Response;
  }) as unknown as typeof fetch;
  return { go, calls };
}

const request = {
  meetingUrl: 'https://meet.google.com/abc-defg-hij',
  platform: 'meet',
  botName: 'gyan Notetaker (Sam Carter)',
  noteId: '33333333-3333-4333-8333-333333333333',
  maxMinutes: 60,
  consentMessage: 'gyan Notetaker is recording this meeting.',
  // Both of these come from the platform's own row since prompt 15.5, not from a table inside
  // the vendor's file. Google Meet's 600 is the number that used to be hardcoded there.
  chatNotice: true,
  waitingRoomSeconds: 600,
  retentionHours: 24,
  apiKey: KEY,
};

describe('sending a bot', () => {
  test('asks for AUDIO ONLY, with no transcription and no video', async () => {
    const { go, calls } = fakeFetch({ body: { id: 'bot-1' } });
    await provider.startBot({ ...request, fetcher: go });
    const sent = JSON.parse(String(calls[0].init?.body));

    expect(sent.recording_config.audio_mixed_mp3).toEqual({});
    // Not merely absent: explicitly null, because video is on by default at the service.
    expect(sent.recording_config.video_mixed_mp4).toBeNull();
    // THE IMPORTANT ONE. Their transcription costs $0.15 an hour and Gyan does not want it.
    // The key is ABSENT rather than null: their schema defaults it to null, and sending an
    // explicit null is a shape their own pages never show (2026-11-30).
    expect(Object.keys(sent.recording_config)).not.toContain('transcript');
  });

  // -------------------------------------------------------------------------
  // RECORDING ACTUALLY STARTING (2026-12-09)
  // -------------------------------------------------------------------------
  // From a real GoTo Meeting call. The bot joined, was visible in the participant list beside
  // the host, and never started recording: it sat in in_call_not_recording until it timed out
  // and the note failed. The service's default for when to start is `participant_join`, which
  // waits for it to notice a person in the call -- and on GoTo it never noticed one.
  test('RECORDS FROM THE MOMENT IT IS IN THE CALL, rather than waiting to notice a person', async () => {
    const { go, calls } = fakeFetch({ body: { id: 'bot-1' } });
    await provider.startBot({ ...request, fetcher: go });
    const sent = JSON.parse(String(calls[0].init?.body));
    // Their default here is 'participant_join'. Leaving it out is what cost a whole meeting.
    expect(sent.recording_config.start_recording_on).toBe('call_join');
  });

  test('and gives up after five minutes of being in a call without recording', async () => {
    const { go, calls } = fakeFetch({ body: { id: 'bot-1' } });
    await provider.startBot({ ...request, fetcher: go });
    const sent = JSON.parse(String(calls[0].init?.body));
    // Their default is 3600: an hour of bot time, charged by the second, achieving nothing.
    expect(sent.automatic_leave.in_call_not_recording_timeout).toBe(300);
    expect(sent.automatic_leave.in_call_not_recording_timeout).toBeLessThan(3600);
  });

  test('tells the service to delete its own copy after a day', async () => {
    const { go, calls } = fakeFetch({ body: { id: 'bot-1' } });
    await provider.startBot({ ...request, fetcher: go });
    const sent = JSON.parse(String(calls[0].init?.body));
    // Leaving this out would mean "keep it indefinitely", which is the service's own default.
    expect(sent.recording_config.retention).toEqual({ type: 'timed', hours: 24 });
  });

  test('MAKES THE BOT LEAVE AT THE LIMIT THE PLAN ALLOWS, so a long call cannot run up a bill', async () => {
    const { go, calls } = fakeFetch({ body: { id: 'bot-1' } });
    await provider.startBot({ ...request, maxMinutes: 60, fetcher: go });
    const sent = JSON.parse(String(calls[0].init?.body));
    expect(sent.automatic_leave.in_call_recording_timeout).toBe(3600);
  });

  test('and leaves that out entirely when the plan has no limit', async () => {
    const { go, calls } = fakeFetch({ body: { id: 'bot-1' } });
    await provider.startBot({ ...request, maxMinutes: null, fetcher: go });
    const sent = JSON.parse(String(calls[0].init?.body));
    expect(sent.automatic_leave.in_call_recording_timeout).toBeUndefined();
  });

  test('says in the meeting chat that it is recording, to everybody, and again to each arrival', async () => {
    const { go, calls } = fakeFetch({ body: { id: 'bot-1' } });
    await provider.startBot({ ...request, fetcher: go });
    const sent = JSON.parse(String(calls[0].init?.body));
    expect(sent.chat.on_bot_join).toEqual({ send_to: 'everyone', message: request.consentMessage });
    // Somebody who joins after the first message never sees it, so it is said again.
    // `exclude_host` is REQUIRED by the service and documented nowhere. Omitting it had every
    // single bot refused with a 400 until 2026-11-30, so this assertion is the thing that stops
    // it being quietly dropped again. False: the host is owed the notice like everybody else.
    expect(sent.chat.on_participant_join).toEqual({
      message: request.consentMessage,
      exclude_host: false,
    });
  });

  test('carries the note id, so an event can be matched before the bot has an id of its own', async () => {
    const { go, calls } = fakeFetch({ body: { id: 'bot-1' } });
    await provider.startBot({ ...request, fetcher: go });
    const sent = JSON.parse(String(calls[0].init?.body));
    expect(sent.metadata.note_id).toBe(request.noteId);
  });

  test('waits exactly as long in the waiting room as the platform row says', async () => {
    // The three numbers that used to be hardcoded in the vendor's file, now columns. The point of
    // the test is no longer the numbers: it is that whatever the row says is what is sent.
    for (const [platform, seconds] of [
      ['meet', 600],
      ['teams', 1800],
      ['zoom', 1200],
      ['webex', 1200],
    ] as const) {
      const { go, calls } = fakeFetch({ body: { id: 'bot-1' } });
      await provider.startBot({ ...request, platform, waitingRoomSeconds: seconds, fetcher: go });
      const sent = JSON.parse(String(calls[0].init?.body));
      expect(sent.automatic_leave.waiting_room_timeout).toBe(seconds);
    }
  });

  test('and says nothing about the waiting room when the row does not know', async () => {
    const { go, calls } = fakeFetch({ body: { id: 'bot-1' } });
    await provider.startBot({ ...request, waitingRoomSeconds: null, fetcher: go });
    const sent = JSON.parse(String(calls[0].init?.body));
    // Absent, so the service uses its own default. Sending null or zero would be claiming to know
    // something the row does not say.
    expect(sent.automatic_leave.waiting_room_timeout).toBeUndefined();
  });

  test('SENDS NO CHAT SETTINGS AT ALL for a platform that cannot carry the notice', async () => {
    // GoTo Meeting does not let a bot send chat messages. Sending these anyway would get the
    // whole request refused and no bot would go -- and the person was asked to confirm different,
    // blunter words for exactly this case (QUIET_BOT_CONSENT_LINES).
    const { go, calls } = fakeFetch({ body: { id: 'bot-1' } });
    await provider.startBot({ ...request, platform: 'goto', chatNotice: false, fetcher: go });
    const sent = JSON.parse(String(calls[0].init?.body));
    expect(Object.keys(sent)).not.toContain('chat');
  });

  test('refuses to believe an answer with no bot id in it', async () => {
    const { go } = fakeFetch({ body: { not_an_id: true } });
    await expect(provider.startBot({ ...request, fetcher: go })).rejects.toThrow();
  });

  test('a refusal comes back as words, and says whether trying again is worth it', async () => {
    const { go } = fakeFetch({ ok: false, status: 507 });
    await expect(provider.startBot({ ...request, fetcher: go })).rejects.toMatchObject({
      retryable: true,
    });
    const flat = fakeFetch({ ok: false, status: 400 });
    await expect(provider.startBot({ ...request, fetcher: flat.go })).rejects.toMatchObject({
      retryable: false,
    });
  });

  test('no refusal message has a status code or a vendor name in it', () => {
    for (const status of [400, 401, 403, 404, 422, 429, 500, 507]) {
      const message = messageForStartStatus(status);
      expect(message).not.toMatch(/\d{3}/);
      expect(message.toLowerCase()).not.toContain('recall');
      expect(message.endsWith('.')).toBe(true);
    }
  });
});

describe('reading a status event', () => {
  const event = (code: string, subCode: string | null = null, name = `bot.${code}`) =>
    readEvent(JSON.stringify({ event: name, data: { data: { code, sub_code: subCode }, bot: { id: 'b1' } } }));

  test.each([
    ['joining_call', 'joining'],
    ['in_waiting_room', 'waiting'],
    ['in_call_not_recording', 'joined'],
    ['recording_permission_allowed', 'recording'],
    ['in_call_recording', 'recording'],
    ['call_ended', 'processing'],
    ['fatal', 'failed'],
    ['recording_permission_denied', 'failed'],
  ])('%s means %s', (code, phase) => {
    expect(event(code)).toMatchObject({ kind: 'phase', phase });
  });

  test('"done" is the one event that is not a phase: the recording can be fetched', () => {
    expect(event('done')).toMatchObject({ kind: 'recording_ready', externalId: 'b1' });
  });

  test('A CODE NOBODY HAS SEEN BEFORE IS IGNORED, never turned into a failure', () => {
    // Their documentation says plainly not to treat the codes as a fixed list. A new one must
    // not become a failed note on somebody's meeting.
    expect(event('some_new_thing_they_added').kind).toBe('ignore');
    expect(event('').kind).toBe('ignore');
  });

  test('the code in the body wins over the name of the event', () => {
    // The name is only a fallback for an event shaped differently from their one example.
    expect(event('in_call_recording', null, 'bot.something_else')).toMatchObject({ phase: 'recording' });
  });

  test('a failure always arrives with a plain reason on it', () => {
    const failed = event('fatal', 'meeting_link_invalid');
    expect(failed).toMatchObject({ phase: 'failed' });
    expect((failed as { reason: string }).reason).toContain('link');
  });
});

describe('a failure said in plain words', () => {
  test.each([
    ['meeting_link_invalid', 'link'],
    ['meeting_not_found', 'link'],
    ['bot_kicked_from_waiting_room', 'let Gyan into'],
    ['timeout_exceeded_waiting_room', 'let Gyan into'],
    ['meeting_ended', 'already ended'],
    ['meeting_not_started', 'never started'],
    ['timeout_exceeded_in_call_recording', 'longer than your plan allows'],
    ['zoom_sdk_credentials_missing', 'ours to put right'],
    ['zoom_local_recording_disabled', 'somebody has to approve the request to record'],
    ['google_meet_knocking_disabled', 'turned off letting new people in'],
    // Prompt 15.5: Webex and the two codes a person can act on.
    ['webex_pin_required', 'needs a PIN'],
    ['webex_password_required', 'needs a password'],
    ['webex_join_meeting_error', 'ours to put right'],
    ['webex_service_app_unauthorized', 'ours to put right'],
  ])('%s says "%s"', (subCode, words) => {
    expect(reasonForSubCode('fatal', subCode)).toContain(words);
  });

  // -------------------------------------------------------------------------
  // IN THE MEETING, AND NEVER RECORDED (2026-12-09)
  // -------------------------------------------------------------------------
  // The founder watched a notetaker sit in their GoTo participant list for a whole meeting, and
  // was then told nobody had let it in. These two sub codes mean the bot GOT IN and never
  // recorded, which is a different thing and sends somebody somewhere different.
  describe('a bot that was in the meeting and never recorded', () => {
    test.each(['timeout_exceeded_in_call_not_recording', 'timeout_exceeded_recording_permission_denied'])(
      '%s is NOT "nobody let Gyan in"',
      (sub) => {
        const failure = failureForSubCode('fatal', sub);
        expect(failure.code).toBe('never_recorded');
        expect(failure.code).not.toBe('not_admitted');
        // The exact words that were wrong. None of them may come back for these two.
        expect(failure.reason).not.toContain('let Gyan into');
        expect(failure.reason).not.toContain('waiting room');
        expect(failure.reason).not.toContain('admit');
      },
    );

    test('it says the bot was in the meeting, which is the part that was wrong', () => {
      expect(failureForSubCode('fatal', 'timeout_exceeded_in_call_not_recording').reason).toContain(
        'in the meeting',
      );
    });

    test('and a Zoom host who never answered gets told what they missed', () => {
      const reason = failureForSubCode('fatal', 'timeout_exceeded_recording_permission_denied').reason;
      expect(reason).toContain('in the meeting');
      expect(reason).toContain('approve the request to record');
    });

    test('the waiting-room codes still say what they always said', () => {
      // The other half of the same change: nothing that really IS about being let in moved.
      for (const sub of [
        'bot_not_accepted',
        'bot_kicked_from_waiting_room',
        'timeout_exceeded_waiting_room',
        'call_ended_by_platform_waiting_room_timeout',
      ]) {
        expect(failureForSubCode('fatal', sub).code).toBe('not_admitted');
      }
    });
  });

  test('EVERY failure carries one of the eleven codes, and the app knows all eleven', () => {
    // The code is what lets a failed note offer a way forward instead of a dead end. A sub code
    // nobody has seen before still gets one, because the service's own pages say the list grows.
    const codes = [
      'meeting_link_invalid', 'meeting_password_incorrect', 'meeting_requires_sign_in',
      'webex_pin_required', 'webex_join_meeting_error', 'zoom_local_recording_disabled',
      'google_meet_knocking_disabled', 'microsoft_teams_captcha_error', 'meeting_ended',
      'timeout_exceeded_waiting_room', 'timeout_exceeded_in_call_recording',
      'something_nobody_has_seen', '',
    ];
    for (const sub of codes) {
      const failure = failureForSubCode('fatal', sub);
      expect(FAILURE_CODES).toContain(failure.code);
      // And the app's own list is the same list, so the next-step words can never be missing.
      expect(APP_FAILURE_CODES).toContain(failure.code);
    }
  });

  test('the two lists of failure codes are the same list', () => {
    // One on the server (it writes them), one in the app (it turns them into something to do).
    expect([...APP_FAILURE_CODES].sort()).toEqual([...FAILURE_CODES].sort());
  });

  test('every reason is a sentence, with no code in it for anybody to puzzle over', () => {
    const codes = [
      'meeting_link_invalid', 'meeting_password_incorrect', 'meeting_requires_sign_in',
      'meeting_not_accessible', 'meeting_full', 'meeting_ended', 'meeting_not_started',
      'bot_not_accepted', 'bot_kicked_from_call', 'timeout_exceeded_noone_joined',
      'timeout_exceeded_everyone_left', 'timeout_exceeded_silence_detected',
      'timeout_exceeded_in_call_recording', 'recording_permission_denied',
      'zoom_local_recording_disabled', 'something_nobody_has_seen', '',
    ];
    for (const code of codes) {
      const reason = reasonForSubCode('fatal', code);
      expect(reason.endsWith('.')).toBe(true);
      expect(reason).not.toContain('_');
      expect(reason.toLowerCase()).not.toContain('recall');
    }
  });
});

describe('finding the recording', () => {
  const withShortcut = (name: string, format: string) => ({
    recordings: [
      {
        started_at: '2026-11-25T12:00:00Z',
        completed_at: '2026-11-25T12:10:00Z',
        media_shortcuts: { [name]: { format, data: { download_url: 'https://files.example/a' } } },
      },
    ],
  });

  test('IS FOUND BY LOOKING, whatever the shortcut happens to be called', () => {
    // Their download-schemas page documents no audio shortcut at all, so the key name is not
    // something to build on. Any of these must work.
    for (const name of ['audio_mixed', 'audio_mixed_mp3', 'mixed_audio', 'audio']) {
      expect(audioFromBot(withShortcut(name, 'mp3'))).toEqual({
        audio: { url: 'https://files.example/a', contentType: 'audio/mpeg', seconds: 600 },
        everRecorded: true,
      });
    }
  });

  test('works out how long the recording is from the two times on it', () => {
    expect(audioFromBot(withShortcut('audio_mixed', 'mp3')).audio?.seconds).toBe(600);
  });

  test('says nothing rather than guessing when the times are missing', () => {
    const noTimes = {
      recordings: [{ media_shortcuts: { audio_mixed: { format: 'mp3', data: { download_url: 'https://x/a' } } } }],
    };
    expect(audioFromBot(noTimes).audio?.seconds).toBeNull();
  });

  test('IGNORES A VIDEO, deliberately, rather than handing over a file too big to store', () => {
    // Gyan switched video off. If one turned up anyway it could be hundreds of megabytes, which
    // would not fit the bucket and would not finish inside the time a server function gets.
    // Failing with a plain message is the better outcome than a mystery timeout.
    expect(audioFromBot(withShortcut('video_mixed', 'mp4')).audio).toBeNull();
  });

  test('ignores a format whose container we were never told', () => {
    // `raw` lands here on purpose: their pages never say what container it is.
    expect(audioFromBot(withShortcut('audio_mixed', 'raw')).audio).toBeNull();
  });

  test('ignores a shortcut with no download link on it yet', () => {
    const notReady = { recordings: [{ media_shortcuts: { audio_mixed: { format: 'mp3', data: {} } } }] };
    expect(audioFromBot(notReady).audio).toBeNull();
    // There WAS a recording, so this is not the waiting-room failure.
    expect(audioFromBot(notReady).everRecorded).toBe(true);
  });

  test('AND SAYS A BOT NEVER RECORDED, which is a different failure from a lost recording', () => {
    // This is the shape of a bot that sat in the waiting room until the call ended around it,
    // seen for real on 2026-11-30. The person is owed "nobody let Gyan in", not "could not get
    // the recording", because only one of those is something they can do anything about.
    expect(audioFromBot({})).toEqual({ audio: null, everRecorded: false });
    expect(audioFromBot({ recordings: [] })).toEqual({ audio: null, everRecorded: false });
  });
});

describe('making the bot leave, and deleting its copy', () => {
  test('leaving asks the right place, and is happy when the bot has already gone', async () => {
    const { go, calls } = fakeFetch({});
    await provider.stopBot({ externalId: 'bot-1', apiKey: KEY, fetcher: go });
    expect(calls[0].url).toContain('/bot/bot-1/leave_call/');

    // 400 and 404 both mean "it is not in the call", which is the outcome being asked for.
    for (const status of [400, 404]) {
      const gone = fakeFetch({ ok: false, status });
      await expect(
        provider.stopBot({ externalId: 'bot-1', apiKey: KEY, fetcher: gone.go }),
      ).resolves.toBeUndefined();
    }
  });

  test('deleting the service\'s copy asks the right place, and is happy when it is already gone', async () => {
    const { go, calls } = fakeFetch({});
    await provider.deleteRecording({ externalId: 'bot-1', apiKey: KEY, fetcher: go });
    expect(calls[0].url).toContain('/bot/bot-1/delete_media/');

    for (const status of [404, 409]) {
      const gone = fakeFetch({ ok: false, status });
      await expect(
        provider.deleteRecording({ externalId: 'bot-1', apiKey: KEY, fetcher: gone.go }),
      ).resolves.toBeUndefined();
    }
  });

  test('a bot id is put into the address safely, not pasted in', async () => {
    const { go, calls } = fakeFetch({});
    await provider.stopBot({ externalId: 'a/../../b', apiKey: KEY, fetcher: go });
    expect(calls[0].url).not.toContain('a/../../b');
  });
});

describe('THE REGION MATCHES THE ACCOUNT THAT REALLY EXISTS', () => {
  test('every call goes to us-west-2, which is where the founder\'s account is', async () => {
    // Recall runs four completely separate services and a key from one is simply refused by
    // another -- 401 on every call, with nothing on screen saying why. The plan said US East;
    // the account was made in US West on 2026-11-30. This test is a change detector ON PURPOSE:
    // if somebody edits that line, it fails and sends them to read docs/decisions.md rather than
    // letting the whole feature go quietly dead.
    const { go, calls } = fakeFetch({ body: { id: 'bot-1' } });
    await provider.startBot({ ...request, fetcher: go });
    await provider.stopBot({ externalId: 'bot-1', apiKey: KEY, fetcher: go });
    await provider.findAudio({ externalId: 'bot-1', apiKey: KEY, fetcher: go });
    await provider.deleteRecording({ externalId: 'bot-1', apiKey: KEY, fetcher: go });

    expect(calls).toHaveLength(4);
    for (const call of calls) expect(call.url.startsWith('https://us-west-2.recall.ai/')).toBe(true);
  });
});

describe('what the rest of Gyan is told about the service', () => {
  test('it has a name for the cost rows, and a price per hour', () => {
    expect(provider.name).toBe('recall');
    expect(provider.usdPerHour).toBeGreaterThan(0);
  });

  test('the key is never put anywhere it could be read back', async () => {
    const { go, calls } = fakeFetch({ body: { id: 'bot-1' } });
    await provider.startBot({ ...request, fetcher: go });
    expect(calls[0].url).not.toContain(KEY);
    expect(String(calls[0].init?.body)).not.toContain(KEY);
  });
});
