/**
 * The page behind a share link: the one screen in Gyan anybody can open without a login.
 *
 * WHAT THIS FILE IS REALLY FOR. Not "does it draw the summary" -- that is the easy half. It is
 * for the things that must NOT be on that page: a route to another note, a way to change
 * anything, the recording, or any Gyan id at all. Those are the things that would turn one
 * shared note into a way into somebody's account, and they are the things a screenshot cannot
 * show you are missing.
 */
import { render, screen, waitFor } from '@testing-library/react-native';

import SharedNoteScreen from '@/app/(public)/s/[token]';
import type { SharedResult } from '@/lib/sharing';

const mockRead = jest.fn();
jest.mock('@/lib/sharing', () => ({
  ...jest.requireActual('@/lib/sharing'),
  readSharedNote: (...a: unknown[]) => mockRead(...a),
}));
jest.mock('expo-router', () => ({
  useLocalSearchParams: () => ({ token: 'a'.repeat(64) }),
}));

const NOTE_ID = '11111111-2222-4333-8444-555555555555';
const ACCOUNT_ID = '99999999-8888-4777-8666-555555555555';

function good(over: Partial<SharedResult & { ok: true }> = {}): SharedResult {
  return {
    ok: true,
    shared: {
      includeTranscript: true,
      note: {
        title: 'Pricing call with Acme',
        created_at: '2026-12-16T09:00:00Z',
        spoken_language: 'en',
        duration_seconds: 600,
      },
      summary: {
        language: 'en',
        overview: 'We agreed to hold the price.',
        key_points: ['The price holds at forty pounds'],
        decisions: ['Hold the price'],
        open_questions: ['Who tells the reseller?'],
        sections: null,
        template_name: null,
      },
      speakers: {},
      actionItems: [{ text: 'Email the reseller', owner_name: 'Sam', due_text: 'Friday', done: false }],
      highlights: [{ quote: 'hold the price at forty pounds', note: 'Check with Sam', start_ms: 65_000 }],
      transcript: [
        { speaker_label: 'Speaker 1', start_ms: 0, text: 'Hi, thanks for joining.' },
        { speaker_label: 'Speaker 2', start_ms: 65_000, text: 'We agreed to hold the price at forty pounds.' },
      ],
    },
    ...over,
  } as SharedResult;
}

beforeEach(() => {
  mockRead.mockReset();
});

describe('a working share link', () => {
  test('shows the note: its title, highlights, summary, to-dos and transcript', async () => {
    mockRead.mockResolvedValue(good());
    await render(<SharedNoteScreen />);

    expect(await screen.findByText('Pricing call with Acme')).toBeTruthy();
    // Two facts, two lines -- never joined with a middle dot. See docs/decisions.md.
    expect(screen.getByText('Dec 16, 2026')).toBeTruthy();
    expect(screen.getByText('Spoken language: English')).toBeTruthy();
    expect(screen.getByTestId('shared-highlights')).toBeTruthy();
    expect(screen.getByText('Check with Sam')).toBeTruthy();
    expect(screen.getByText('We agreed to hold the price.')).toBeTruthy();
    expect(screen.getByText('The price holds at forty pounds')).toBeTruthy();
    expect(screen.getByText('Email the reseller')).toBeTruthy();
    expect(screen.getByText('Sam, Friday')).toBeTruthy();
    expect(screen.getByText('Hi, thanks for joining.')).toBeTruthy();
  });

  test('it says plainly that it is one note somebody chose to show you', async () => {
    mockRead.mockResolvedValue(good());
    await render(<SharedNoteScreen />);
    await screen.findByText('Pricing call with Acme');
    expect(screen.getByText(/one note somebody chose to show you/)).toBeTruthy();
    expect(screen.getByText(/the recording is not\s+shared/)).toBeTruthy();
  });

  /**
   * THE ONE THAT MATTERS. Nothing on this page can be pressed to change anything, so an action
   * item is a ring and not a tick box -- a control that looks pressable and is not is a lie.
   */
  test('nothing on the page can be changed', async () => {
    mockRead.mockResolvedValue(good());
    await render(<SharedNoteScreen />);
    await screen.findByText('Pricing call with Acme');
    expect(screen.queryAllByRole('checkbox')).toEqual([]);
    expect(screen.queryAllByRole('button')).toEqual([]);
    expect(screen.queryAllByRole('link')).toEqual([]);
  });

  test('there is no route to any other note, and no Gyan navigation at all', async () => {
    mockRead.mockResolvedValue(good());
    await render(<SharedNoteScreen />);
    await screen.findByText('Pricing call with Acme');
    for (const where of ['nav-home', 'nav-search', 'nav-new-note', 'nav-ask', 'nav-settings', 'note-more']) {
      expect(screen.queryByTestId(where)).toBeNull();
    }
  });

  /**
   * NO GYAN ID ANYWHERE ON THE PAGE. The SQL function is what makes this true -- it returns no
   * note id and no account id -- and this is the check that the page does not put one back by
   * reading the address, which is exactly the kind of thing a later edit would do.
   */
  test('no note id and no account id appear anywhere on the page', async () => {
    mockRead.mockResolvedValue(good());
    const tree = await render(<SharedNoteScreen />);
    await screen.findByText('Pricing call with Acme');
    const drawn = JSON.stringify(tree.toJSON());
    expect(drawn).not.toContain(NOTE_ID);
    expect(drawn).not.toContain(ACCOUNT_ID);
    // And not the token either: an address in the page is an address somebody can copy out of
    // a screenshot.
    expect(drawn).not.toContain('a'.repeat(64));
  });
});

describe('a link that hides the transcript', () => {
  test('says so, and not one spoken line is on the page', async () => {
    const base = good();
    if (!base.ok) throw new Error('fixture');
    mockRead.mockResolvedValue({
      ok: true,
      shared: { ...base.shared, includeTranscript: false, transcript: null },
    } satisfies SharedResult);
    await render(<SharedNoteScreen />);
    await screen.findByText('Pricing call with Acme');

    expect(screen.getByTestId('shared-no-transcript')).toBeTruthy();
    expect(screen.queryByTestId('shared-transcript')).toBeNull();
    expect(screen.queryByText('Hi, thanks for joining.')).toBeNull();
    // The summary and the to-dos are still there: that is what the owner chose to share.
    expect(screen.getByText('We agreed to hold the price.')).toBeTruthy();
    expect(screen.getByText('Email the reseller')).toBeTruthy();
  });
});

describe('a link that does not work', () => {
  test.each([
    ['expired', 'This link has expired', 'This link has expired. Ask whoever sent it for a new one.'],
    [
      'turned_off',
      'This link has been turned off',
      'This link has been turned off by its owner. Ask them for a new one.',
    ],
    ['not_found', 'This link does not work', 'This link does not work. Check it was copied in full.'],
    ['problem', 'Gyan could not open this link', 'Try again in a minute.'],
  ])('a %s link says what happened, in its own words', async (reason, heading, message) => {
    mockRead.mockResolvedValue({ ok: false, reason, message } as SharedResult);
    await render(<SharedNoteScreen />);
    // The heading and the sentence under it begin with the same words on purpose -- the
    // heading is the short version of the message -- so both are looked up by role.
    expect(await screen.findByRole('header', { name: heading })).toBeTruthy();
    expect(screen.getByText(message)).toBeTruthy();
  });

  /**
   * NO WAY INTO GYAN FROM A DEAD LINK. Somebody holding one has no account here, and a button
   * to Home would be an invitation to try their luck at an address they are not meant to have.
   */
  test('a dead link offers no way into Gyan', async () => {
    mockRead.mockResolvedValue({ ok: false, reason: 'expired', message: 'Gone.' } as SharedResult);
    await render(<SharedNoteScreen />);
    await screen.findByRole('header', { name: 'This link has expired' });
    expect(screen.queryAllByRole('button')).toEqual([]);
    expect(screen.queryAllByRole('link')).toEqual([]);
  });

  test('not one word of the note is on the page', async () => {
    mockRead.mockResolvedValue({ ok: false, reason: 'turned_off', message: 'Gone.' } as SharedResult);
    const tree = await render(<SharedNoteScreen />);
    await screen.findByRole('header', { name: 'This link has been turned off' });
    expect(JSON.stringify(tree.toJSON())).not.toContain('Pricing call');
  });
});

describe('while it is loading', () => {
  test('it says it is loading rather than showing an empty note', async () => {
    mockRead.mockReturnValue(new Promise(() => {}));
    await render(<SharedNoteScreen />);
    expect(screen.getByLabelText('Loading this shared note')).toBeTruthy();
    expect(screen.queryByTestId('shared-note-body')).toBeNull();
    expect(screen.queryByTestId('shared-note-problem')).toBeNull();
  });

  test('the token in the address is what it asks for', async () => {
    mockRead.mockResolvedValue(good());
    await render(<SharedNoteScreen />);
    await waitFor(() => expect(mockRead).toHaveBeenCalledWith('a'.repeat(64)));
  });
});
