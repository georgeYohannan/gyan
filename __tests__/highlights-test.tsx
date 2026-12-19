/**
 * Highlights: the star, the list at the top of a note, and the one thing people need telling.
 *
 * THE THING PEOPLE NEED TELLING, and the reason it is asserted here as well as said in the
 * help: a highlight is a QUOTE from the transcript, so a share link that hides the transcript
 * still carries the lines somebody highlighted. A live database check found that -- the first
 * version of it asserted the opposite and failed, correctly -- and it is the kind of fact that
 * is obvious once you know and surprising until you do.
 */
import { act, fireEvent, render, screen } from '@testing-library/react-native';

import { HighlightList } from '@/components/notes/highlight-list';
import { HighlightStar } from '@/components/notes/highlight-star';
import {
  deleteHighlight,
  isHighlightBusy,
  listHighlights,
  saveHighlight,
  setHighlightNote,
  type Highlight,
} from '@/lib/highlights';
import { CAN_SELECT_TEXT, useTranscriptSelection } from '@/lib/text-selection';

let mockRpc: { data?: unknown; error?: unknown };
let mockRows: { data?: unknown; error?: unknown };
let mockCalls: { name: string; args?: unknown }[];

jest.mock('@/lib/supabase', () => ({
  getSupabase: () => ({
    rpc: async (name: string, args: unknown) => {
      mockCalls.push({ name, args });
      return mockRpc;
    },
    from: (table: string) => {
      const chain: Record<string, unknown> = {};
      for (const m of ['select', 'eq', 'order']) chain[m] = () => chain;
      chain.then = (resolve: (v: unknown) => void) => {
        mockCalls.push({ name: `from:${table}` });
        resolve(mockRows);
      };
      return chain;
    },
  }),
}));

beforeEach(() => {
  mockCalls = [];
  mockRpc = { data: 'h-new', error: null };
  mockRows = { data: [], error: null };
});

function highlight(over: Partial<Highlight> = {}): Highlight {
  return {
    id: 'h1',
    segmentId: 's2',
    startMs: 65_000,
    quote: 'hold the price at forty pounds',
    note: null,
    createdBy: 'u1',
    createdAt: '2026-12-16T09:00:00Z',
    ...over,
  };
}

describe('saving and removing a highlight', () => {
  test('marking a line names the note, the line and the words', async () => {
    await saveHighlight({ meetingId: 'n1', segmentId: 's2', quote: 'hold the price' });
    expect(mockCalls[0]).toEqual({
      name: 'save_highlight',
      args: { p_meeting_id: 'n1', p_segment_id: 's2', p_quote: 'hold the price', p_note: null },
    });
  });

  test('a note on a highlight travels with it', async () => {
    await saveHighlight({ meetingId: 'n1', segmentId: 's2', quote: 'x', note: 'Ask Sam' });
    expect((mockCalls[0].args as Record<string, unknown>).p_note).toBe('Ask Sam');
  });

  test('a refusal is raised rather than silently doing nothing', async () => {
    mockRpc = { data: null, error: new Error('quote_not_in_line') };
    await expect(saveHighlight({ meetingId: 'n1', segmentId: 's2', quote: 'never said' })).rejects.toThrow(
      'quote_not_in_line',
    );
  });

  test('clearing a note is an empty string, not a removal of the highlight', async () => {
    mockRpc = { data: null, error: null };
    await setHighlightNote('h1', '');
    expect(mockCalls[0]).toEqual({ name: 'set_highlight_note', args: { p_id: 'h1', p_note: '' } });
  });

  test('removing one names only the highlight', async () => {
    mockRpc = { data: null, error: null };
    await deleteHighlight('h1');
    expect(mockCalls[0]).toEqual({ name: 'delete_highlight', args: { p_id: 'h1' } });
  });

  test('the list comes back in the order things were said', async () => {
    mockRows = {
      data: [
        { id: 'h1', segment_id: 's1', start_ms: 1000, quote: 'first', note: null, created_by: 'u1', created_at: 'x' },
        { id: 'h2', segment_id: 's2', start_ms: 9000, quote: 'second', note: 'why', created_by: 'u1', created_at: 'y' },
      ],
      error: null,
    };
    const list = await listHighlights('n1');
    expect(list.map((h) => h.quote)).toEqual(['first', 'second']);
    expect(list[1].note).toBe('why');
  });

  test('a row with no note at all comes back as no note, not as "null"', async () => {
    mockRows = {
      data: [{ id: 'h1', segment_id: 's1', start_ms: null, quote: 'q', note: null, created_by: null, created_at: 'x' }],
      error: null,
    };
    const list = await listHighlights('n1');
    expect(list[0].note).toBeNull();
    expect(list[0].startMs).toBe(0);
  });
});

describe('the star on a line', () => {
  /**
   * `aria-checked` IS ASSERTED ELSEWHERE, AND IT HAS TO BE. The star passes both it and
   * `accessibilityState`, because react-native-web 0.21 reads the first and ignores the second
   * -- but React Native folds `aria-checked` INTO `accessibilityState` before a test can see
   * it, so there is nothing to read back here. `__tests__/accessibility-state-test.ts` is what
   * checks the pair is there, by reading the source, and it fails the build if either half
   * goes missing. Jest also runs this project as an iPhone and nothing else, so the browser
   * half of anything is the browser scripts' job.
   */
  test('says whether it is on', async () => {
    await render(<HighlightStar testID="star" on={false} onPress={() => {}} />);
    const off = screen.getByTestId('star');
    expect(off.props.accessibilityState).toMatchObject({ checked: false });
    expect(off.props.accessibilityLabel).toBe('Highlight this line');
  });

  test('and says what pressing it would do when it is already on', async () => {
    await render(<HighlightStar testID="star" on onPress={() => {}} />);
    const on = screen.getByTestId('star');
    expect(on.props.accessibilityState).toMatchObject({ checked: true });
    expect(on.props.accessibilityLabel).toContain('Press to remove');
  });

  test('a star being saved cannot be pressed again', async () => {
    const pressed = jest.fn();
    await render(<HighlightStar testID="star" on={false} busy onPress={pressed} />);
    await act(async () => fireEvent.press(screen.getByTestId('star')));
    expect(pressed).not.toHaveBeenCalled();
  });
});

describe('the list at the top of a note', () => {
  const props = {
    language: 'en',
    onJump: jest.fn(),
    onEditNote: jest.fn(),
    onRemove: jest.fn(),
  };

  test('a note with nothing marked draws no heading at all', async () => {
    await render(<HighlightList highlights={[]} {...props} />);
    expect(screen.queryByTestId('highlight-list')).toBeNull();
  });

  test('one highlight says "1 highlight", several say how many', async () => {
    const { rerender } = await render(<HighlightList highlights={[highlight()]} {...props} />);
    expect(screen.getByText('1 highlight')).toBeTruthy();
    await rerender(<HighlightList highlights={[highlight(), highlight({ id: 'h2' })]} {...props} />);
    expect(screen.getByText('2 highlights')).toBeTruthy();
  });

  test('it shows the words, the note and the moment', async () => {
    await render(<HighlightList highlights={[highlight({ note: 'Ask Sam' })]} {...props} />);
    expect(screen.getByText('hold the price at forty pounds')).toBeTruthy();
    expect(screen.getByText('Ask Sam')).toBeTruthy();
    expect(screen.getByText('1:05')).toBeTruthy();
  });

  /** The fact a live database check turned up, said on the screen rather than only in the help. */
  test('it says that highlights are shown on a share link even when the transcript is hidden', async () => {
    await render(<HighlightList highlights={[highlight()]} {...props} />);
    expect(
      screen.getByText('Highlights are shown on a share link, even one that hides the transcript.'),
    ).toBeTruthy();
  });

  test('tapping the words asks to go to that line', async () => {
    const onJump = jest.fn();
    await render(<HighlightList highlights={[highlight()]} {...props} onJump={onJump} />);
    await act(async () => fireEvent.press(screen.getByTestId('highlight-jump-h1')));
    expect(onJump).toHaveBeenCalledWith(expect.objectContaining({ segmentId: 's2', startMs: 65_000 }));
  });

  test('adding a note opens a panel and saves what was typed', async () => {
    const onEditNote = jest.fn();
    await render(<HighlightList highlights={[highlight()]} {...props} onEditNote={onEditNote} />);
    await act(async () => fireEvent.press(screen.getByTestId('highlight-note-h1')));
    await act(async () => fireEvent.changeText(screen.getByTestId('highlight-note-field'), 'Ask Sam on Friday'));
    await act(async () => fireEvent.press(screen.getByTestId('highlight-note-save')));
    expect(onEditNote).toHaveBeenCalledWith(expect.objectContaining({ id: 'h1' }), 'Ask Sam on Friday');
  });

  test('the button says Add a note, or Change the note when there already is one', async () => {
    const { rerender } = await render(<HighlightList highlights={[highlight()]} {...props} />);
    expect(screen.getByTestId('highlight-note-h1').props.accessibilityLabel).toBe('Add a note');
    await rerender(<HighlightList highlights={[highlight({ note: 'x' })]} {...props} />);
    expect(screen.getByTestId('highlight-note-h1').props.accessibilityLabel).toBe('Change the note');
  });

  test('removing one asks for it to be removed', async () => {
    const onRemove = jest.fn();
    await render(<HighlightList highlights={[highlight()]} {...props} onRemove={onRemove} />);
    await act(async () => fireEvent.press(screen.getByTestId('highlight-remove-h1')));
    expect(onRemove).toHaveBeenCalledWith(expect.objectContaining({ id: 'h1' }));
  });

  test('a problem is said out loud rather than leaving a star that did nothing', async () => {
    await render(<HighlightList highlights={[highlight()]} {...props} error="Could not save that." />);
    expect(screen.getByText('Could not save that.')).toBeTruthy();
  });
});

/**
 * Jest runs this project as an iPhone and nothing else, which is written down in
 * docs/progress.md for 2026-12-15 after the web half of Google sign-in turned out never to
 * have been run by any test. So this is the PHONE half of text selection, and it is the half
 * that deliberately does nothing. The browser half is driven by the Playwright scripts, which
 * are the only thing in this project that is really a browser.
 */
describe('selecting words with a finger, on a phone', () => {
  test('is not possible, and says so rather than pretending', () => {
    expect(CAN_SELECT_TEXT).toBe(false);
  });

  test('and the hook always answers "nothing selected"', () => {
    expect(useTranscriptSelection()).toBeNull();
  });
});

/**
 * THE BUG A BROWSER SCRIPT FOUND, pinned here so it cannot come back.
 *
 * The star on every unmarked line was disabled -- the one control the whole feature depends on,
 * dead on the lines that needed it most -- because the check was written as
 * `busy === lineId || busy === marked.get(lineId)`, and with nothing being saved both sides are
 * `undefined`. It type-checked, it read correctly, and nothing threw.
 */
describe('which star is being saved', () => {
  const marked = new Map<string, string>([['seg-b', 'h1']]);

  test('with nothing being saved, no star is busy -- including an unmarked line', () => {
    expect(isHighlightBusy(undefined, 'seg-a', marked)).toBe(false);
    expect(isHighlightBusy(undefined, 'seg-b', marked)).toBe(false);
    // The line that caught it: unmarked, so `marked.get` is undefined too.
    expect(isHighlightBusy(undefined, 'seg-nowhere', marked)).toBe(false);
  });

  test('a line being marked for the first time is busy, named by its own id', () => {
    expect(isHighlightBusy('seg-a', 'seg-a', marked)).toBe(true);
    expect(isHighlightBusy('seg-a', 'seg-b', marked)).toBe(false);
  });

  test('a highlight being removed is busy, named by the highlight’s id', () => {
    expect(isHighlightBusy('h1', 'seg-b', marked)).toBe(true);
    expect(isHighlightBusy('h1', 'seg-a', marked)).toBe(false);
  });
});
