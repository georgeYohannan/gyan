/**
 * Data and privacy: the two ways to make something go away for good.
 *
 * Everything here is about being hard to do by accident, and honest about what happens.
 */
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import React from 'react';

import DataPrivacyScreen from '@/app/(app)/settings/data';

const mockPush = jest.fn();
const mockReplace = jest.fn();
jest.mock('expo-router', () => ({
  useRouter: () => ({ push: mockPush, replace: mockReplace }),
  useLocalSearchParams: () => ({}),
  useFocusEffect: (cb: () => void) => {
    const { useEffect } = jest.requireActual('react');
    useEffect(cb, [cb]);
  },
}));

const mockSignOut = jest.fn(async () => ({}));
jest.mock('@/lib/auth', () => ({
  useAuth: () => ({ session: { user: { id: 'u1', email: 'sam@example.test' } }, signOut: mockSignOut }),
}));

const mockFindNotes = jest.fn();
jest.mock('@/lib/notes-search', () => ({
  ...jest.requireActual('@/lib/notes-search'),
  findNotes: (...a: unknown[]) => mockFindNotes(...a),
}));

const mockCanDelete = jest.fn();
const mockDeleteNote = jest.fn();
const mockDeleteAccount = jest.fn();
jest.mock('@/lib/account', () => ({
  ...jest.requireActual('@/lib/account'),
  canDeleteAccount: (...a: unknown[]) => mockCanDelete(...a),
  deleteNote: (...a: unknown[]) => mockDeleteNote(...a),
  deleteAccount: (...a: unknown[]) => mockDeleteAccount(...a),
}));

const note = (over: Record<string, unknown> = {}) => ({
  id: 'n1',
  title: 'Monday planning call',
  source: 'upload',
  status: 'Ready',
  error_message: null,
  created_at: '2026-11-18T10:00:00.000Z',
  hasOpenActions: false,
  canDelete: true,
  matchedIn: [],
  ...over,
});

/** One page of notes, as the paged read hands it back. */
const page = (notes: ReturnType<typeof note>[], total = notes.length) => ({ notes, total });

/** Notes n1, n2, n3 ... so a page of ten can be built without writing ten of them out. */
const many = (count: number, from = 1) =>
  Array.from({ length: count }, (_, i) => note({ id: `n${from + i}`, title: `Note ${from + i}` }));

const canDelete = (over: Record<string, unknown> = {}) => ({
  isOwner: true,
  canDelete: true,
  whatGoes: 'Everything goes: your login, your name, all 3 of your notes.',
  noteCount: 3,
  otherMemberCount: 0,
  pendingInviteCount: 0,
  ...over,
});

beforeEach(() => {
  mockPush.mockReset();
  mockReplace.mockReset();
  mockSignOut.mockReset().mockResolvedValue({});
  mockFindNotes.mockReset().mockResolvedValue(page([note()]));
  mockCanDelete.mockReset().mockResolvedValue(canDelete());
  mockDeleteNote.mockReset().mockResolvedValue(undefined);
  mockDeleteAccount.mockReset().mockResolvedValue({ ok: true });
});


/**
 * Opens one of the folded-away panels.
 *
 * The four panels below the first fold shut on 2026-12-15, so that the shape of this screen
 * can be seen without scrolling seven phone screens -- and so that the end of that scroll is
 * not **Delete your account**, which cannot be undone. Everything these tests check is still
 * exactly where it was; it just takes the press a person now takes.
 */
async function open(testID: string) {
  await act(async () => fireEvent.press(await screen.findByTestId(testID)));
}

describe('deleting one note', () => {
  test('it names the note, lists what goes, and asks before anything happens', async () => {
    await act(async () => {
      render(<DataPrivacyScreen />);
    });
    await open('data-delete-note');
    await act(async () => fireEvent.press(await screen.findByRole('button', { name: 'Delete' })));

    expect(await screen.findByText('Monday planning call will be gone for good.')).toBeTruthy();
    expect(screen.getByText('•  The transcript and who said what')).toBeTruthy();
    expect(screen.getByText('•  It does not give you the meeting back this month')).toBeTruthy();
    expect(mockDeleteNote).not.toHaveBeenCalled();
  });

  test('confirming deletes it and says so', async () => {
    await act(async () => {
      render(<DataPrivacyScreen />);
    });
    await open('data-delete-note');
    await act(async () => fireEvent.press(await screen.findByRole('button', { name: 'Delete' })));
    await act(async () => fireEvent.press(screen.getByRole('button', { name: 'Delete this note' })));

    expect(mockDeleteNote).toHaveBeenCalledWith('n1');
    expect(await screen.findByText('Monday planning call is deleted.')).toBeTruthy();
  });

  test('the deleted note leaves the list without re-reading the whole thing', async () => {
    await act(async () => {
      render(<DataPrivacyScreen />);
    });
    await open('data-delete-note');
    expect(await screen.findByText('Monday planning call')).toBeTruthy();
    const readsBefore = mockFindNotes.mock.calls.length;

    await act(async () => fireEvent.press(await screen.findByRole('button', { name: 'Delete' })));
    await act(async () => fireEvent.press(screen.getByRole('button', { name: 'Delete this note' })));

    expect(screen.queryByText('Monday planning call')).toBeNull();
    expect(screen.getByText('You have no notes yet.')).toBeTruthy();
    // The row goes locally. Asking the server for the list again would throw away every page
    // the person had pressed Show more for.
    expect(mockFindNotes.mock.calls.length).toBe(readsBefore);
  });

  test('cancelling deletes nothing', async () => {
    await act(async () => {
      render(<DataPrivacyScreen />);
    });
    await open('data-delete-note');
    await act(async () => fireEvent.press(await screen.findByRole('button', { name: 'Delete' })));
    await act(async () => fireEvent.press(screen.getByRole('button', { name: 'Cancel' })));
    expect(mockDeleteNote).not.toHaveBeenCalled();
  });

  test('a note somebody else made says so in plain words', async () => {
    mockDeleteNote.mockRejectedValue(
      new Error('You can only delete a note you made. Ask the account owner to delete this one.'),
    );
    await act(async () => {
      render(<DataPrivacyScreen />);
    });
    await open('data-delete-note');
    await act(async () => fireEvent.press(await screen.findByRole('button', { name: 'Delete' })));
    await act(async () => fireEvent.press(screen.getByRole('button', { name: 'Delete this note' })));
    expect(await screen.findByText(/You can only delete a note you made/)).toBeTruthy();
  });

  test('a pasted note with no title is still named something', async () => {
    mockFindNotes.mockResolvedValue(page([note({ title: null, source: 'text' })]));
    await act(async () => {
      render(<DataPrivacyScreen />);
    });
    await open('data-delete-note');
    expect(await screen.findByText('Pasted text')).toBeTruthy();
  });

  test('a note a teammate made is not offered a Delete button at all', async () => {
    mockFindNotes.mockResolvedValue(
      page([note({ id: 'mine', title: 'Mine' }), note({ id: 'theirs', title: 'Theirs', canDelete: false })]),
    );
    await act(async () => {
      render(<DataPrivacyScreen />);
    });
    await open('data-delete-note');

    expect(await screen.findByText('Theirs')).toBeTruthy();
    expect(screen.getByText('Somebody else made this note, so you cannot delete it.')).toBeTruthy();
    // One button for the one note that can go, not two.
    expect(screen.getAllByRole('button', { name: 'Delete' })).toHaveLength(1);
  });
});

/**
 * This panel used to draw EVERY note with a Delete button beside it. At four hundred notes that
 * is four hundred rows and one enormous request, which is what these tests are here to stop
 * coming back.
 */
describe('the list is paged', () => {
  test('it asks for ten, and says how many there are in all', async () => {
    mockFindNotes.mockResolvedValue(page(many(10), 433));
    await act(async () => {
      render(<DataPrivacyScreen />);
    });
    await open('data-delete-note');

    expect(await screen.findByText('433 notes, showing the 10 newest')).toBeTruthy();
    expect(mockFindNotes).toHaveBeenCalledWith(expect.anything(), { limit: 10 });
    expect(screen.getAllByRole('button', { name: 'Delete' })).toHaveLength(10);
  });

  test('Show more adds twenty, counted from the last note already drawn', async () => {
    mockFindNotes.mockResolvedValueOnce(page(many(10), 433));
    await act(async () => {
      render(<DataPrivacyScreen />);
    });
    await open('data-delete-note');
    expect(await screen.findByText('Note 10')).toBeTruthy();

    mockFindNotes.mockResolvedValueOnce(page(many(20, 11), 433));
    await act(async () => fireEvent.press(screen.getByRole('button', { name: 'Show more' })));

    expect(await screen.findByText('Note 30')).toBeTruthy();
    expect(screen.getByText('433 notes, showing the 30 newest')).toBeTruthy();
    // Counted from the tenth note, not by position, so an arriving note cannot shift the page.
    expect(mockFindNotes).toHaveBeenLastCalledWith(expect.anything(), {
      limit: 20,
      after: expect.objectContaining({ id: 'n10' }),
    });
  });

  test('no request ever asks for more than thirty', async () => {
    mockFindNotes.mockResolvedValue(page(many(10), 433));
    await act(async () => {
      render(<DataPrivacyScreen />);
    });
    await open('data-delete-note');
    await act(async () => fireEvent.press(await screen.findByRole('button', { name: 'Show more' })));

    for (const [, asked] of mockFindNotes.mock.calls) {
      expect((asked as { limit: number }).limit).toBeLessThanOrEqual(30);
    }
  });

  test('Show more goes away once everything is drawn', async () => {
    mockFindNotes.mockResolvedValue(page(many(3), 3));
    await act(async () => {
      render(<DataPrivacyScreen />);
    });
    await open('data-delete-note');

    expect(await screen.findByText('3 notes')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Show more' })).toBeNull();
  });

  test('deleting every note on screen leaves a Show more that still works', async () => {
    // Two notes drawn out of three, both deleted one at a time: there is now no note to count
    // the next page from, and Show more used to do nothing at all.
    mockFindNotes.mockResolvedValue(page(many(2), 3));
    await act(async () => {
      render(<DataPrivacyScreen />);
    });
    await open('data-delete-note');
    expect(await screen.findByText('Note 1')).toBeTruthy();

    for (const title of ['Note 1', 'Note 2']) {
      await act(async () => fireEvent.press(screen.getAllByRole('button', { name: 'Delete' })[0]));
      await act(async () => fireEvent.press(screen.getByRole('button', { name: 'Delete this note' })));
      expect(screen.queryByText(title)).toBeNull();
    }

    mockFindNotes.mockResolvedValue(page(many(1, 3), 1));
    await act(async () => fireEvent.press(screen.getByRole('button', { name: 'Show more' })));

    expect(await screen.findByText('Note 3')).toBeTruthy();
    expect(mockFindNotes).toHaveBeenLastCalledWith(expect.anything(), { limit: 10 });
  });

  test('a Show more that fails says so and keeps what is already drawn', async () => {
    mockFindNotes.mockResolvedValueOnce(page(many(10), 433));
    await act(async () => {
      render(<DataPrivacyScreen />);
    });
    await open('data-delete-note');
    expect(await screen.findByText('Note 1')).toBeTruthy();

    mockFindNotes.mockRejectedValueOnce(new Error('offline'));
    await act(async () => fireEvent.press(screen.getByRole('button', { name: 'Show more' })));

    expect(
      await screen.findByText('We could not load your notes. Check your internet and try again.'),
    ).toBeTruthy();
    expect(screen.getByText('Note 1')).toBeTruthy();
  });
});

describe('deleting the account', () => {
  test('IT WILL NOT GO UNTIL THE WORD IS TYPED', async () => {
    await act(async () => {
      render(<DataPrivacyScreen />);
    });
    await open('data-delete-account');
    await act(async () => fireEvent.press(await screen.findByRole('button', { name: 'Delete my account' })));

    const go = screen.getByRole('button', { name: 'Delete everything' });
    expect(go.props.accessibilityState.disabled).toBe(true);

    // Something close is not close enough.
    await act(async () => fireEvent.changeText(screen.getByLabelText('Type DELETE to confirm'), 'delete'));
    expect(screen.getByRole('button', { name: 'Delete everything' }).props.accessibilityState.disabled).toBe(true);
    await act(async () => fireEvent.press(screen.getByRole('button', { name: 'Delete everything' })));
    expect(mockDeleteAccount).not.toHaveBeenCalled();

    await act(async () => fireEvent.changeText(screen.getByLabelText('Type DELETE to confirm'), 'DELETE'));
    expect(screen.getByRole('button', { name: 'Delete everything' }).props.accessibilityState.disabled).toBe(false);
  });

  test('it lists exactly what goes, and that there is no copy', async () => {
    await act(async () => {
      render(<DataPrivacyScreen />);
    });
    await open('data-delete-account');
    await act(async () => fireEvent.press(await screen.findByRole('button', { name: 'Delete my account' })));

    expect(screen.getByText('•  Every note, recording and transcript')).toBeTruthy();
    expect(screen.getByText('•  Your login, so you cannot sign in again')).toBeTruthy();
    expect(screen.getByText('•  None of it can be put back')).toBeTruthy();
  });

  test('once it is done, the person is signed out and sent away', async () => {
    await act(async () => {
      render(<DataPrivacyScreen />);
    });
    await open('data-delete-account');
    await act(async () => fireEvent.press(await screen.findByRole('button', { name: 'Delete my account' })));
    await act(async () => fireEvent.changeText(screen.getByLabelText('Type DELETE to confirm'), 'DELETE'));
    await act(async () => fireEvent.press(screen.getByRole('button', { name: 'Delete everything' })));

    expect(mockDeleteAccount).toHaveBeenCalled();
    expect(mockSignOut).toHaveBeenCalled();
    expect(mockReplace).toHaveBeenCalledWith('/');
  });

  test('a server refusal is shown, and nothing is claimed to have happened', async () => {
    mockDeleteAccount.mockResolvedValue({ ok: false, message: 'Gyan could not remove your files, so nothing has been deleted.' });
    await act(async () => {
      render(<DataPrivacyScreen />);
    });
    await open('data-delete-account');
    await act(async () => fireEvent.press(await screen.findByRole('button', { name: 'Delete my account' })));
    await act(async () => fireEvent.changeText(screen.getByLabelText('Type DELETE to confirm'), 'DELETE'));
    await act(async () => fireEvent.press(screen.getByRole('button', { name: 'Delete everything' })));

    expect(await screen.findByText(/nothing has been deleted/)).toBeTruthy();
    expect(mockSignOut).not.toHaveBeenCalled();
  });

  test('AN OWNER WITH A TEAM IS STOPPED, and told where to go instead', async () => {
    mockCanDelete.mockResolvedValue(
      canDelete({
        canDelete: false,
        whatGoes: undefined,
        otherMemberCount: 1,
        reason: 'There is 1 other person on your account. Remove them on the Team screen first, then you can delete your account.',
      }),
    );
    await act(async () => {
      render(<DataPrivacyScreen />);
    });
    await open('data-delete-account');

    expect(await screen.findByText(/There is 1 other person on your account/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Delete my account' })).toBeNull();

    await act(async () => fireEvent.press(screen.getByRole('button', { name: 'Go to Team' })));
    expect(mockPush).toHaveBeenCalledWith('/settings/team');
  });

  test('a member is told their notes stay with the account', async () => {
    mockCanDelete.mockResolvedValue(
      canDelete({
        isOwner: false,
        whatGoes: "Your login, your name and your own chats are deleted. The notes you made stay in Sam Carter's workspace, with your name taken off them.",
      }),
    );
    await act(async () => {
      render(<DataPrivacyScreen />);
    });
    await open('data-delete-account');
    expect(await screen.findByText(/The notes you made stay in Sam Carter's workspace/)).toBeTruthy();
  });

  test('the typed word is forgotten when the question is closed and opened again', async () => {
    await act(async () => {
      render(<DataPrivacyScreen />);
    });
    await open('data-delete-account');
    await act(async () => fireEvent.press(await screen.findByRole('button', { name: 'Delete my account' })));
    await act(async () => fireEvent.changeText(screen.getByLabelText('Type DELETE to confirm'), 'DELETE'));
    await act(async () => fireEvent.press(screen.getByRole('button', { name: 'Cancel' })));
    await act(async () => fireEvent.press(screen.getByRole('button', { name: 'Delete my account' })));

    expect(screen.getByRole('button', { name: 'Delete everything' }).props.accessibilityState.disabled).toBe(true);
  });
});

describe('the address a download is opened at', () => {
  // The address comes from our own server, so this is depth rather than a hole being
  // closed. But handing anything to the operating system is the one thing in this app that
  // reaches outside it, and the check costs nothing.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { isOurDownload } = require('@/app/(app)/settings/data') as { isOurDownload: (u: string) => boolean };

  // Set here rather than read from the environment: Jest does not load the .env files, and
  // a test that quietly does nothing because a setting is missing is worse than no test.
  const ours = 'https://ofnspnobzesxmyqjxzad.supabase.co';
  const before = process.env.EXPO_PUBLIC_SUPABASE_URL;
  beforeEach(() => {
    process.env.EXPO_PUBLIC_SUPABASE_URL = ours;
  });
  afterAll(() => {
    process.env.EXPO_PUBLIC_SUPABASE_URL = before;
  });

  test('our own project is allowed', () => {
    expect(isOurDownload(`${ours}/storage/v1/object/sign/notes-files/acc/exports/x.zip?token=abc`)).toBe(true);
  });

  test('IT REFUSES EVERYTHING when the project address is not set at all', () => {
    // Fail closed. A missing setting must not turn the check into "anything goes".
    process.env.EXPO_PUBLIC_SUPABASE_URL = '';
    expect(isOurDownload(`${ours}/x.zip`)).toBe(false);
  });

  test('ANOTHER WEBSITE IS REFUSED, however plausible it looks', () => {
    expect(isOurDownload('https://evil.example/export.zip')).toBe(false);
    // The oldest trick: our address as a prefix of somebody else's.
    expect(isOurDownload(`${ours}.evil.example/export.zip`)).toBe(false);
    expect(isOurDownload(`https://evil.example/?x=${encodeURIComponent(ours)}`)).toBe(false);
  });

  test('ADDRESSES THAT ARE NOT THE WEB AT ALL ARE REFUSED', () => {
    for (const bad of [
      'javascript:alert(1)',
      'data:text/html,<script>alert(1)</script>',
      'file:///etc/passwd',
      `http://${ours.replace('https://', '')}/x.zip`,
      '',
      'not a url',
    ]) {
      expect(isOurDownload(bad)).toBe(false);
    }
  });
});

/**
 * The shape of the screen, which was the fault nothing had ever named.
 *
 * Data and privacy is five settings, a list of notes and an account deletion, one after
 * another: about seven phone screens. Two things follow from that, and both are faults rather
 * than untidiness. Nobody can tell what is on it without scrolling the whole thing -- and the
 * end of that scroll, where a thumb naturally arrives, was **Delete your account**.
 */
describe('the screen can be seen in one look', () => {
  test('the headings are all there, and nothing below the first is open', async () => {
    await act(async () => {
      render(<DataPrivacyScreen />);
    });

    // Every heading is on screen, so nothing has been hidden -- only folded.
    for (const heading of [
      'What recap emails carry',
      'Download a copy of everything',
      'Delete a note',
      'Delete your account',
    ]) {
      expect(await screen.findByText(heading)).toBeTruthy();
    }

    // The first panel stays open: it is a setting with two words of answer, and folding it
    // would cost a press to save nothing.
    expect(screen.getByText('How long notes are kept')).toBeTruthy();

    // And the things inside the folded ones are not drawn at all.
    expect(screen.queryByRole('button', { name: 'Put my copy together' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Delete my account' })).toBeNull();
  });

  test('THE ONE THAT CANNOT BE UNDONE IS NOT WHAT YOU LAND ON', async () => {
    await act(async () => {
      render(<DataPrivacyScreen />);
    });
    // Shut, and it takes a deliberate press to reach. It is not hidden -- the heading and
    // the words "This cannot be undone" are readable without opening anything.
    expect(screen.queryByRole('button', { name: 'Delete my account' })).toBeNull();
    expect(screen.getByText(/Everything you made goes\. This cannot be undone\./)).toBeTruthy();

    await open('data-delete-account');
    expect(await screen.findByRole('button', { name: 'Delete my account' })).toBeTruthy();
  });

  test('a folded panel still answers the question it is about', async () => {
    // The point of folding rather than hiding. Somebody checking what recap emails carry, or
    // how many notes there are, reads the answer without opening anything -- the way the
    // Settings list's own rows already work.
    await act(async () => {
      render(<DataPrivacyScreen />);
    });
    expect(await screen.findByLabelText('What recap emails carry. The whole summary')).toBeTruthy();
    expect(screen.getByLabelText(/^Delete a note\. \d+ notes? on this workspace$/)).toBeTruthy();
  });

  test('and it says out loud whether it is open or shut, on the web as well as a phone', async () => {
    await act(async () => {
      render(<DataPrivacyScreen />);
    });
    const panel = await screen.findByTestId('data-export');
    expect(panel.props.accessibilityState).toMatchObject({ expanded: false });

    await open('data-export');
    expect(screen.getByTestId('data-export').props.accessibilityState).toMatchObject({ expanded: true });

    // The web half cannot be read off the rendered tree: React Native's own Pressable folds
    // an `aria-expanded` prop INTO accessibilityState and drops it, so the only place the two
    // can be seen side by side is the source -- which is exactly how
    // __tests__/accessibility-state-test.ts checks the same rule for checked and selected.
    const source = require('fs').readFileSync(
      require('path').join(__dirname, '..', 'src', 'components', 'ui', 'collapsible-panel.tsx'),
      'utf8',
    );
    expect(source).toContain('accessibilityState={{ expanded: open }}');
    expect(source).toContain('aria-expanded={open}');
  });
});
