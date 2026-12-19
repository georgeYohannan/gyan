/**
 * The audio player, and the sums behind keeping it in step with the transcript.
 *
 * THE ONE THAT MATTERS MOST is the renewal. A playing address lasts ten minutes and a meeting
 * can be an hour, so a player that signs once stops dead part way through the thing it was
 * made for -- and it stops with no error, because nothing has gone wrong: the address simply
 * expired. That failure would not show up in a two minute test recording, which is exactly
 * why it is tested here rather than hoped about.
 */
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';

import * as ExpoAudio from 'expo-audio';

import { AudioPlayer } from '@/components/notes/audio-player';

import {
  audioPathFor,
  clamp,
  clock,
  isVideoFile,
  lineAtMs,
  nextSpeed,
  RENEW_AFTER_MS,
  SIGNED_LINK_SECONDS,
  SKIP_SECONDS,
  SPEEDS,
} from '@/lib/note-audio';
import type { NoteDetail, TranscriptLine } from '@/lib/transcripts';

/**
 * The stand-in player's own dial, from `__mocks__/expo-audio.js`.
 *
 * Reached through a plain import rather than `jest.requireMock`, because the two are not the
 * same object: requireMock hands back its own copy of the module, so the component was writing
 * to one `calls` array while the test read another -- and every assertion about what the
 * player was asked to do compared an empty list against an empty expectation. That exact
 * mistake is written up in docs/decisions.md for 2026-12-11, in a different file.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const audio = ExpoAudio as unknown as {
  __player: {
    calls: string[];
    duration: number;
    playing: boolean;
    currentTime: number;
    playbackRate: number;
    failSeek: boolean;
  };
  __resetPlayer: () => void;
};

/** What `createSignedUrl` answers. A test can make it fail, or hand back a new address. */
let mockSignResult: { data: { signedUrl: string } | null; error: unknown };
let mockSignCalls: { path: string; seconds: number }[];
jest.mock('@/lib/supabase', () => ({
  getSupabase: () => ({
    storage: {
      from: () => ({
        createSignedUrl: async (path: string, seconds: number) => {
          mockSignCalls.push({ path, seconds });
          return mockSignResult;
        },
      }),
    },
  }),
}));



const LINES: TranscriptLine[] = [
  { id: 'a', speaker_label: 'Speaker 1', start_ms: 0, end_ms: 4000, text: 'One.' },
  { id: 'b', speaker_label: 'Speaker 2', start_ms: 10_000, end_ms: 14_000, text: 'Two.' },
  { id: 'c', speaker_label: 'Speaker 1', start_ms: 30_000, end_ms: 33_000, text: 'Three.' },
];

function note(over: Partial<NoteDetail> = {}): NoteDetail {
  return {
    id: 'note-1',
    title: 'Weekly team call',
    source: 'upload',
    status: 'Ready',
    error_message: null,
    created_at: '2026-12-15T10:00:00Z',
    spoken_language: 'en',
    duration_seconds: 120,
    account_id: 'account-1',
    file_path: 'acc-1/note-1/abc.mp3',
    ...over,
  };
}


/**
 * Waits until the bar has an address and its controls really work.
 *
 * `mockSignCalls` filling up is NOT enough, and that caught me out while writing these: the
 * count goes up inside `createSignedUrl`, which is before the promise has resolved and before
 * the player has been handed the address. A press in that gap does nothing, because the
 * controls are disabled until there is something to play.
 */
async function playable() {
  await waitFor(() =>
    expect(screen.getByTestId('note-player-play').props.accessibilityState?.disabled).toBe(false),
  );
}

beforeEach(() => {
  audio.__resetPlayer();
  mockSignCalls = [];
  mockSignResult = { data: { signedUrl: 'https://example.test/one.mp3?token=first' }, error: null };
});

// ---------------------------------------------------------------------------
// The sums
// ---------------------------------------------------------------------------

describe('which line is being spoken', () => {
  test('nothing at all before the first line starts', () => {
    expect(lineAtMs([{ ...LINES[0], start_ms: 2000 }], 0)).toBeUndefined();
  });

  test('the line that has started, at its first millisecond and part way through', () => {
    expect(lineAtMs(LINES, 0)).toBe('a');
    expect(lineAtMs(LINES, 2000)).toBe('a');
    expect(lineAtMs(LINES, 10_000)).toBe('b');
    expect(lineAtMs(LINES, 13_999)).toBe('b');
  });

  /**
   * A PAUSE KEEPS THE LAST LINE LIT, and that is a decision rather than a rounding error.
   * Transcripts have gaps in them -- somebody thinking, a cough, a slide changing -- and
   * through one of those the honest answer is "the last thing said", not "nothing". Returning
   * nothing would also flicker the blue edge off and on all the way down a conversation.
   */
  test('a gap between lines keeps the last line that was spoken', () => {
    expect(lineAtMs(LINES, 5000)).toBe('a');
    expect(lineAtMs(LINES, 20_000)).toBe('b');
  });

  test('after the end, the last line stays', () => {
    expect(lineAtMs(LINES, 9_999_999)).toBe('c');
  });

  test('an empty transcript has no line', () => {
    expect(lineAtMs([], 1000)).toBeUndefined();
  });

  test('it finds the right line in a long transcript, the same as reading every row would', () => {
    const many: TranscriptLine[] = Array.from({ length: 4000 }, (_, i) => ({
      id: `l${i}`,
      speaker_label: 'Speaker 1',
      start_ms: i * 5000,
      end_ms: i * 5000 + 4000,
      text: 'x',
    }));
    const slowly = (ms: number) => [...many].reverse().find((l) => l.start_ms <= ms)?.id;
    for (const ms of [0, 1, 4999, 5000, 2_500_000, 19_995_000, 20_000_000]) {
      expect(lineAtMs(many, ms)).toBe(slowly(ms));
    }
  });
});

describe('the small sums', () => {
  test('the speed button goes round in a circle', () => {
    expect(SPEEDS).toEqual([0.75, 1, 1.25, 1.5, 2]);
    expect(nextSpeed(0.75)).toBe(1);
    expect(nextSpeed(1.5)).toBe(2);
    expect(nextSpeed(2)).toBe(0.75);
  });

  test.each([
    [0, '0:00'],
    [9, '0:09'],
    [42, '0:42'],
    [60, '1:00'],
    [3065, '51:05'],
    [3600, '1:00:00'],
    [3725, '1:02:05'],
  ])('%i seconds reads as %s', (seconds, text) => {
    expect(clock(seconds)).toBe(text);
  });

  test('a seek is kept inside the recording', () => {
    expect(clamp(-30, 120)).toBe(0);
    expect(clamp(200, 120)).toBe(120);
    expect(clamp(60, 120)).toBe(60);
    // A length nothing knows yet must not clamp everything to zero.
    expect(clamp(60, 0)).toBe(60);
    expect(clamp(Number.NaN, 120)).toBe(0);
  });

  test('the renewal happens before the address lapses, not after', () => {
    expect(RENEW_AFTER_MS).toBeLessThan(SIGNED_LINK_SECONDS * 1000);
  });
});

describe('what has something to play', () => {
  test('an uploaded recording does', () => {
    expect(audioPathFor(note())).toBe('acc-1/note-1/abc.mp3');
  });

  test('a pasted-text note does not, although it has a file', () => {
    expect(audioPathFor(note({ source: 'text', file_path: 'acc-1/note-1/pasted-text.txt' }))).toBeNull();
  });

  test('an uploaded text file does not either', () => {
    expect(audioPathFor(note({ file_path: 'acc-1/note-1/minutes.txt' }))).toBeNull();
  });

  test('a note whose recording has not arrived yet does not', () => {
    expect(audioPathFor(note({ status: 'Joining' }))).toBeNull();
    expect(audioPathFor(note({ status: 'Recording' }))).toBeNull();
    expect(audioPathFor(note({ status: 'Uploading' }))).toBeNull();
  });

  /**
   * A note that failed WHILE WRITING ITS SUMMARY still has a perfectly good recording, and so
   * does one whose transcript came out in the wrong language. That is exactly the moment
   * somebody wants to listen for themselves, so Failed is in the list on purpose.
   */
  test('a failed note can still be listened to', () => {
    expect(audioPathFor(note({ status: 'Failed' }))).toBe('acc-1/note-1/abc.mp3');
  });

  test('a video is a video, and a browser recording in the same container is not', () => {
    expect(isVideoFile(note({ file_path: 'acc-1/n/talk.mp4' }))).toBe(true);
    expect(isVideoFile(note({ file_path: 'acc-1/n/talk.MOV' }))).toBe(true);
    expect(isVideoFile(note({ file_path: 'acc-1/n/talk.mp3' }))).toBe(false);
    // `webm` is in both lists, so the source settles it: Gyan only ever records sound.
    expect(isVideoFile(note({ source: 'browser', file_path: 'acc-1/n/meeting.webm' }))).toBe(false);
    expect(isVideoFile(note({ source: 'upload', file_path: 'acc-1/n/meeting.webm' }))).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// The bar itself
// ---------------------------------------------------------------------------

describe('the player bar', () => {
  test('a note with nothing to play draws no bar at all', async () => {
    await render(<AudioPlayer note={note({ source: 'text', file_path: 'acc-1/n/pasted-text.txt' })} lines={[]} />);
    expect(screen.queryByTestId('note-player')).toBeNull();
  });

  test('it signs a short-lived address for the note it is given', async () => {
    await render(<AudioPlayer note={note()} lines={LINES} />);
    await playable();
    expect(mockSignCalls).toHaveLength(1);
    expect(mockSignCalls[0]).toEqual({ path: 'acc-1/note-1/abc.mp3', seconds: SIGNED_LINK_SECONDS });
    expect(audio.__player.calls).toContain('replace:https://example.test/one.mp3?token=first');
  });

  test('play and pause', async () => {
    await render(<AudioPlayer note={note()} lines={LINES} />);
    await playable();

    const play = screen.getByTestId('note-player-play');
    expect(play.props.accessibilityLabel).toBe('Play');
    await act(async () => fireEvent.press(play));
    expect(audio.__player.playing).toBe(true);
    expect(screen.getByTestId('note-player-play').props.accessibilityLabel).toBe('Pause');

    await act(async () => fireEvent.press(screen.getByTestId('note-player-play')));
    expect(audio.__player.playing).toBe(false);
  });

  test('fifteen seconds back and forward, and back never goes below zero', async () => {
    await render(<AudioPlayer note={note()} lines={LINES} />);
    await playable();
    audio.__player.duration = 120;

    await act(async () => fireEvent.press(screen.getByTestId('note-player-forward')));
    expect(audio.__player.currentTime).toBe(SKIP_SECONDS);

    await act(async () => fireEvent.press(screen.getByTestId('note-player-back')));
    expect(audio.__player.currentTime).toBe(0);

    // Already at the start: back again stays at the start rather than asking for -15.
    await act(async () => fireEvent.press(screen.getByTestId('note-player-back')));
    expect(audio.__player.currentTime).toBe(0);
  });

  test('the one speed button cycles through all five', async () => {
    await render(<AudioPlayer note={note()} lines={LINES} />);
    await playable();

    const press = async () => act(async () => fireEvent.press(screen.getByTestId('note-player-speed')));
    expect(screen.getByTestId('note-player-speed').props.accessibilityLabel).toContain('1 times');

    for (const expected of [1.25, 1.5, 2, 0.75, 1]) {
      await press();
      expect(audio.__player.playbackRate).toBe(expected);
    }
    expect(audio.__player.calls.filter((c) => c.startsWith('rate:'))).toEqual([
      'rate:1.25',
      'rate:1.5',
      'rate:2',
      'rate:0.75',
      'rate:1',
    ]);
  });

  test('a video says it is playing the sound only', async () => {
    await render(<AudioPlayer note={note({ file_path: 'acc-1/note-1/talk.mp4' })} lines={LINES} />);
    expect(await screen.findByText('This note is a video. Gyan plays the sound only.')).toBeTruthy();
  });

  test('an audio note says nothing about sound', async () => {
    await render(<AudioPlayer note={note()} lines={LINES} />);
    await playable();
    expect(screen.queryByText(/plays the sound only/)).toBeNull();
  });

  test('a recording the database will not sign says so, rather than sitting there dead', async () => {
    mockSignResult = { data: null, error: new Error('no') };
    await render(<AudioPlayer note={note()} lines={LINES} />);
    expect(await screen.findByText('Gyan could not play this recording.')).toBeTruthy();
    // And the controls are not pretending to work.
    expect(screen.getByTestId('note-player-play').props.accessibilityState).toMatchObject({ disabled: true });
  });

  test('the transcript can ask it to jump to a moment, and it plays from there', async () => {
    const api: { current: { seekToMs: (ms: number) => void } | null } = { current: null };
    await render(<AudioPlayer note={note()} lines={LINES} apiRef={api} />);
    await playable();
    audio.__player.duration = 120;

    await act(async () => api.current?.seekToMs(30_000));
    expect(audio.__player.currentTime).toBe(30);
    expect(audio.__player.playing).toBe(true);
  });
});

describe('telling the transcript which line is being spoken', () => {
  /**
   * BEFORE ANYTHING IS PLAYED THE ANSWER IS "NO LINE". A player sitting at zero is sitting on
   * the first line, so without this the bar would light line one the moment a note opened --
   * and it would steal the blue edge from a search result that had just opened the note at
   * line forty.
   */
  test('nothing is reported until something has been played', async () => {
    const seen: (string | undefined)[] = [];
    await render(<AudioPlayer note={note()} lines={LINES} onCurrentLine={(id) => seen.push(id)} />);
    await playable();
    expect(seen.filter(Boolean)).toEqual([]);
  });

  test('once it is playing, the line it reports is the line at that moment', async () => {
    const seen: (string | undefined)[] = [];
    const { rerender } = await render(
      <AudioPlayer note={note()} lines={LINES} onCurrentLine={(id) => seen.push(id)} />,
    );
    await playable();

    await act(async () => fireEvent.press(screen.getByTestId('note-player-play')));
    audio.__player.currentTime = 11;
    await act(async () => {
      await rerender(<AudioPlayer note={note()} lines={LINES} onCurrentLine={(id) => seen.push(id)} />);
    });
    expect(seen.filter(Boolean)).toContain('b');

    audio.__player.currentTime = 31;
    await act(async () => {
      await rerender(<AudioPlayer note={note()} lines={LINES} onCurrentLine={(id) => seen.push(id)} />);
    });
    expect(seen.filter(Boolean)).toContain('c');
  });

  test('it does not report the same line twice, so the transcript is not redrawn four times a second', async () => {
    const seen: (string | undefined)[] = [];
    const draw = () => <AudioPlayer note={note()} lines={LINES} onCurrentLine={(id) => seen.push(id)} />;
    const { rerender } = await render(draw());
    await playable();
    await act(async () => fireEvent.press(screen.getByTestId('note-player-play')));

    audio.__player.currentTime = 11;
    for (let i = 0; i < 5; i += 1) {
      audio.__player.currentTime = 11 + i * 0.25;
      await act(async () => await rerender(draw()));
    }
    expect(seen.filter((id) => id === 'b')).toHaveLength(1);
  });
});

describe('renewing the playing address', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => {
    jest.runOnlyPendingTimers();
    jest.useRealTimers();
  });

  /**
   * THE BUG THIS EXISTS FOR, and it is the kind nothing short of this test finds: the address
   * lasts ten minutes, so listening to a fifty minute meeting would stop at minute ten with
   * nothing on screen saying why, and a two minute test recording would never show it.
   */
  test('a fresh address is asked for before the old one lapses, and the player carries on where it was', async () => {
    await render(<AudioPlayer note={note()} lines={LINES} />);
    await act(async () => {});
    expect(mockSignCalls).toHaveLength(1);

    audio.__player.duration = 3600;
    await act(async () => fireEvent.press(screen.getByTestId('note-player-play')));
    audio.__player.currentTime = 400;
    mockSignResult = { data: { signedUrl: 'https://example.test/one.mp3?token=second' }, error: null };

    await act(async () => {
      jest.advanceTimersByTime(RENEW_AFTER_MS);
    });
    await act(async () => {});

    expect(mockSignCalls).toHaveLength(2);
    expect(audio.__player.calls).toContain('replace:https://example.test/one.mp3?token=second');
    // Put back where it was, and still playing.
    expect(audio.__player.currentTime).toBe(400);
    expect(audio.__player.playing).toBe(true);
  });

  test('a renewal while paused does not start it playing', async () => {
    await render(<AudioPlayer note={note()} lines={LINES} />);
    await act(async () => {});
    audio.__player.duration = 3600;
    audio.__player.currentTime = 90;

    await act(async () => {
      jest.advanceTimersByTime(RENEW_AFTER_MS);
    });
    await act(async () => {});

    expect(mockSignCalls).toHaveLength(2);
    expect(audio.__player.playing).toBe(false);
  });

  test('an address that has already lapsed says so instead of failing in silence', async () => {
    await render(<AudioPlayer note={note()} lines={LINES} />);
    await act(async () => {});
    audio.__player.failSeek = true;

    await act(async () => fireEvent.press(screen.getByTestId('note-player-forward')));
    await act(async () => {});

    expect(screen.getByText('That playing link timed out. Press play to start it again.')).toBeTruthy();
  });
});
