import { buildListenUrl, costFor, MESSAGES, messageForStatus, parseDeepgram, TranscribeError, transcribeUrl } from '../supabase/functions/transcribe/deepgram';
import { runTranscription, type AdminLike } from '../supabase/functions/transcribe/pipeline';

// A fake Deepgram answer for a 2 person talk. No real Deepgram call is ever made in tests.
const twoPeople = {
  metadata: { duration: 12.4 },
  results: {
    channels: [{ detected_language: 'en' }],
    utterances: [
      { start: 0.5, end: 3.2, transcript: 'Hi, thanks for joining.', speaker: 0 },
      { start: 3.6, end: 7.1, transcript: 'Happy to be here.', speaker: 1 },
      { start: 7.4, end: 12.4, transcript: 'Let us start with the budget.', speaker: 0 },
    ],
  },
};

const okResponse = (body: unknown) => ({ ok: true, status: 200, json: async () => body }) as Response;
const errResponse = (status: number) => ({ ok: false, status, json: async () => ({}) }) as Response;

describe('Deepgram request', () => {
  test('uses Nova-3, speaker labels, and language detection, and never carries a key', () => {
    const url = new URL(buildListenUrl('nova-3'));
    expect(url.origin + url.pathname).toBe('https://api.deepgram.com/v1/listen');
    expect(url.searchParams.get('model')).toBe('nova-3');
    expect(url.searchParams.get('diarize_model')).toBe('latest');
    expect(url.searchParams.has('diarize')).toBe(false); // Deepgram rejects both together
    expect(url.searchParams.get('detect_language')).toBe('true');
    expect(url.searchParams.get('utterances')).toBe('true');
    expect(url.toString()).not.toMatch(/token|key/i);
  });

  test('OUR CUSTOMERS\u2019 MEETINGS ARE KEPT OUT OF DEEPGRAM\u2019S TRAINING DATA', () => {
    // Not a preference, and it must never be removed. Deepgram's own documentation says
    // requests take part in its Model Improvement Program BY DEFAULT and that it keeps
    // them -- the audio and the transcript. For an app whose whole job is private
    // conversations, that is not an acceptable default.
    //
    // With this set, Deepgram says the data is kept only as long as it takes to answer.
    const url = new URL(buildListenUrl('nova-3'));
    expect(url.searchParams.get('mip_opt_out')).toBe('true');
  });

  test('A NAMED LANGUAGE TURNS DETECTION OFF, because the two cannot both be sent', () => {
    // This is the whole of "Transcribe again as Malayalam". Deepgram's language-detection page
    // says detection "will override the `language` option specified", so sending both would
    // quietly ignore the language somebody just paid to choose. Checked 2026-11-30.
    const url = new URL(buildListenUrl('nova-3', 'ml'));
    expect(url.searchParams.get('language')).toBe('ml');
    expect(url.searchParams.has('detect_language')).toBe(false);
    // Everything else is exactly as it always was.
    expect(url.searchParams.get('model')).toBe('nova-3');
    expect(url.searchParams.get('diarize_model')).toBe('latest');
    expect(url.searchParams.get('utterances')).toBe('true');
    expect(url.searchParams.get('smart_format')).toBe('true');
    expect(url.searchParams.get('mip_opt_out')).toBe('true');
  });

  test('and NOTHING changes for anybody who never names one', () => {
    // The ordinary path must be untouched: detection on, no language parameter at all.
    for (const nothing of [undefined, null, '', '   ']) {
      const url = new URL(buildListenUrl('nova-3', nothing));
      expect(url.searchParams.get('detect_language')).toBe('true');
      expect(url.searchParams.has('language')).toBe(false);
    }
  });

  test('a named language is remembered even though nothing detected it', async () => {
    // With detection off there is no `detected_language` in the answer. Without the fallback
    // the note would lose the very thing somebody chose, and the screen would say nothing.
    const noDetection = { ...twoPeople, results: { ...twoPeople.results, channels: [{}] } };
    const fetcher = jest.fn().mockResolvedValue(okResponse(noDetection));
    const result = await transcribeUrl('https://example.test/a.mp3', 'FAKE-KEY', 'nova-3', fetcher, 'ml');
    expect(result.language).toBe('ml');
    expect(new URL(String(fetcher.mock.calls[0][0])).searchParams.get('language')).toBe('ml');
  });

  test('every single request carries the opt-out, not just the first', async () => {
    // A per-request setting is only worth anything if it is on every request. This checks
    // the address really sent, rather than the one the builder makes.
    const fetcher = jest.fn().mockResolvedValue(okResponse(twoPeople));
    for (const file of ['a.mp3', 'b.mp3', 'c.mp3']) {
      await transcribeUrl(`https://example.test/${file}`, 'FAKE-KEY', 'nova-3', fetcher);
    }
    expect(fetcher).toHaveBeenCalledTimes(3);
    for (const [address] of fetcher.mock.calls) {
      expect(new URL(String(address)).searchParams.get('mip_opt_out')).toBe('true');
    }
  });

  test('the key goes in a header and the file goes in as a link', async () => {
    const fetcher = jest.fn().mockResolvedValue(okResponse(twoPeople));
    await transcribeUrl('https://example.test/file.mp3', 'FAKE-KEY', 'nova-3', fetcher);
    const [, init] = fetcher.mock.calls[0];
    expect(init.headers.Authorization).toBe('Token FAKE-KEY');
    expect(JSON.parse(init.body)).toEqual({ url: 'https://example.test/file.mp3' });
  });
});

describe('Deepgram answer', () => {
  test('2 speakers become Speaker 1 and Speaker 2 with times in milliseconds', () => {
    const r = parseDeepgram(twoPeople);
    expect(r.segments.map((s) => s.speaker_label)).toEqual(['Speaker 1', 'Speaker 2', 'Speaker 1']);
    expect(r.segments[0]).toEqual({ speaker_label: 'Speaker 1', start_ms: 500, end_ms: 3200, text: 'Hi, thanks for joining.' });
    expect(r.segments[1].start_ms).toBe(3600);
    expect(r.language).toBe('en');
    expect(r.audioSeconds).toBe(12.4);
  });

  test('no speech gives a clear message', () => {
    expect(() => parseDeepgram({ results: { utterances: [] } })).toThrow(MESSAGES.noSpeech);
    expect(() => parseDeepgram({})).toThrow(TranscribeError);
  });

  test('a missing language is saved as empty, not guessed', () => {
    const body = { ...twoPeople, results: { ...twoPeople.results, channels: [{}] } };
    expect(parseDeepgram(body).language).toBeNull();
  });

  test('cost is minutes times the rate', () => {
    expect(costFor(120, 0.0052)).toBeCloseTo(0.0104, 6);
  });
});

describe('Deepgram errors become plain messages', () => {
  test.each([
    [400, MESSAGES.unreadable],
    [401, MESSAGES.service],
    [402, MESSAGES.service],
    [429, MESSAGES.busy],
    [503, MESSAGES.busy],
    [418, MESSAGES.unknown],
  ])('status %i', (status, message) => {
    expect(messageForStatus(status)).toBe(message);
  });

  test('a network problem says the service is busy', async () => {
    await expect(transcribeUrl('u', 'k', 'nova-3', jest.fn().mockRejectedValue(new Error('boom')))).rejects.toThrow(MESSAGES.busy);
  });
});

/** A fake database. It records every call so tests can check what was (not) saved. */
function fakeAdmin(opts: { signError?: boolean; finishError?: boolean } = {}) {
  const calls: { name: string; args: Record<string, unknown> }[] = [];
  const admin: AdminLike = {
    rpc: async (name, args) => {
      calls.push({ name, args });
      return { error: name === 'finish_transcription' && opts.finishError ? { message: 'db down' } : null };
    },
    storage: {
      from: () => ({
        createSignedUrl: async () =>
          opts.signError ? { data: null, error: { message: 'not found' } } : { data: { signedUrl: 'https://example.test/signed' }, error: null },
      }),
    },
  };
  return { admin, calls };
}

const base = { meetingId: 'm1', filePath: 'a/m1/file.mp3', deepgramKey: 'FAKE', model: 'nova-3', usdPerMinute: 0.0052, bucket: 'notes-files', signedLinkSeconds: 600 };

describe('making a transcript end to end (fake Deepgram, fake database)', () => {
  beforeEach(() => jest.spyOn(console, 'error').mockImplementation(() => {}));
  afterEach(() => jest.restoreAllMocks());

  test('success saves lines, language, audio seconds, and cost in one finish step', async () => {
    const { admin, calls } = fakeAdmin();
    const ok = await runTranscription({ ...base, admin, fetcher: jest.fn().mockResolvedValue(okResponse(twoPeople)) });
    expect(ok).toBe(true);
    expect(calls.map((c) => c.name)).toEqual(['finish_transcription']);
    const args = calls[0].args;
    expect(args.p_language).toBe('en');
    expect(args.p_audio_seconds).toBe(12.4);
    expect(args.p_cost).toBeCloseTo((12.4 / 60) * 0.0052, 6);
    expect(args.p_segments).toHaveLength(3);
  });

  test('FAILED PATH: a broken file ends as Failed with a clear message and nothing is counted', async () => {
    const { admin, calls } = fakeAdmin();
    const ok = await runTranscription({ ...base, admin, fetcher: jest.fn().mockResolvedValue(errResponse(400)) });
    expect(ok).toBe(false);
    expect(calls.map((c) => c.name)).toEqual(['fail_transcription']); // never finish: no usage, no ai_usage
    expect(calls[0].args.p_message).toBe(MESSAGES.unreadable);
  });

  test('FAILED PATH: a file with no speech fails and is not counted', async () => {
    const { admin, calls } = fakeAdmin();
    await runTranscription({ ...base, admin, fetcher: jest.fn().mockResolvedValue(okResponse({ results: { utterances: [] } })) });
    expect(calls.map((c) => c.name)).toEqual(['fail_transcription']);
    expect(calls[0].args.p_message).toBe(MESSAGES.noSpeech);
  });

  test('FAILED PATH: a missing file fails with a plain message and Deepgram is never called', async () => {
    const { admin, calls } = fakeAdmin({ signError: true });
    const fetcher = jest.fn();
    await runTranscription({ ...base, admin, fetcher });
    expect(fetcher).not.toHaveBeenCalled();
    expect(calls[0]).toEqual({ name: 'fail_transcription', args: { p_meeting_id: 'm1', p_message: MESSAGES.missing } });
  });

  test('FAILED PATH: if saving fails, the note is marked Failed with a safe message (no technical words)', async () => {
    const { admin, calls } = fakeAdmin({ finishError: true });
    await runTranscription({ ...base, admin, fetcher: jest.fn().mockResolvedValue(okResponse(twoPeople)) });
    expect(calls.map((c) => c.name)).toEqual(['finish_transcription', 'fail_transcription']);
    expect(calls[1].args.p_message).toBe(MESSAGES.unknown);
  });

  test('once the transcript is saved, the summary step is asked to carry on', async () => {
    const { admin, calls } = fakeAdmin();
    const startSummary = jest.fn().mockResolvedValue(undefined);
    const ok = await runTranscription({ ...base, admin, startSummary, fetcher: jest.fn().mockResolvedValue(okResponse(twoPeople)) });
    expect(ok).toBe(true);
    expect(calls.map((c) => c.name)).toEqual(['finish_transcription']);
    expect(startSummary).toHaveBeenCalledTimes(1);
  });

  test('a good transcript is never turned into a Failed note just because the next step did not start', async () => {
    const { admin, calls } = fakeAdmin();
    const startSummary = jest.fn().mockRejectedValue(new Error('offline'));
    const ok = await runTranscription({ ...base, admin, startSummary, fetcher: jest.fn().mockResolvedValue(okResponse(twoPeople)) });
    expect(ok).toBe(true);
    expect(calls.map((c) => c.name)).toEqual(['finish_transcription']); // no fail_transcription
  });

  test('a failed transcript never asks for a summary', async () => {
    const { admin } = fakeAdmin();
    const startSummary = jest.fn();
    await runTranscription({ ...base, admin, startSummary, fetcher: jest.fn().mockResolvedValue(errResponse(400)) });
    expect(startSummary).not.toHaveBeenCalled();
  });

  test('the key never appears in a saved message or in the logs', async () => {
    const { admin, calls } = fakeAdmin();
    const spy = console.error as jest.Mock;
    await runTranscription({ ...base, admin, deepgramKey: 'SECRET-123', fetcher: jest.fn().mockResolvedValue(errResponse(401)) });
    expect(JSON.stringify(calls)).not.toContain('SECRET-123');
    expect(JSON.stringify(spy.mock.calls)).not.toContain('SECRET-123');
  });
});
