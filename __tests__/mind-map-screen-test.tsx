/**
 * The Mind map tab: every state a person can see, and what each control does.
 * The real server and the real AI are never called here.
 */
import { act, fireEvent, render as rawRender, screen, waitFor } from '@testing-library/react-native';
import type { ReactElement } from 'react';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import { MindMapTab } from '@/components/notes/mind-map-tab';
import { MindMapView } from '@/components/notes/mind-map';
import { MESSAGES, type MindMap } from '@/lib/mind-maps';
import { type TranscriptLine } from '@/lib/transcripts';

const mockGet = jest.fn();
const mockBuild = jest.fn();

jest.mock('@/lib/mind-maps', () => ({
  ...jest.requireActual('@/lib/mind-maps'),
  getMindMap: (...a: unknown[]) => mockGet(...a),
  buildMindMap: (...a: unknown[]) => mockBuild(...a),
}));

const map: MindMap = {
  language: 'en',
  tree: {
    label: 'Weekly team call',
    start_ms: 0,
    children: [
      {
        label: 'Sign up screen',
        start_ms: 1000,
        children: [{ label: 'Slow on phones', start_ms: 1500, children: [] }],
      },
      { label: 'Pricing', start_ms: 30000, children: [] },
    ],
  },
};

const lines: TranscriptLine[] = [
  { id: 'a', speaker_label: 'Speaker 1', start_ms: 1000, end_ms: 1400, text: 'Lets look at the sign up screen.' },
  { id: 'b', speaker_label: 'Speaker 2', start_ms: 1500, end_ms: 2000, text: 'It is slow on phones.' },
  { id: 'c', speaker_label: 'Speaker 1', start_ms: 30000, end_ms: 31000, text: 'Now pricing.' },
];

const props = { meetingId: 'm1', lines, language: 'en', canMap: true, isText: false, onJump: jest.fn() };

/**
 * The map drags and pinches, so it needs the same root the real app has around it
 * (src/app/_layout.tsx wraps everything in one). Without it Gesture Handler refuses to set up
 * a detector at all, which is a useful thing for it to insist on.
 */
const render = (ui: ReactElement) => rawRender(<GestureHandlerRootView>{ui}</GestureHandlerRootView>);

beforeEach(() => {
  jest.clearAllMocks();
  mockGet.mockResolvedValue(undefined);
  mockBuild.mockResolvedValue(undefined);
});

describe('the tab before there is a map', () => {
  test('a note with no words says so, and offers no button to spend money with', async () => {
    await render(<MindMapTab {...props} canMap={false} />);
    expect(await screen.findByText('Nothing to map yet')).toBeTruthy();
    expect(screen.queryByTestId('mind-map-draw')).toBeNull();
    // Nothing is even read for a note that cannot be mapped.
    expect(mockGet).not.toHaveBeenCalled();
  });

  test('a pasted-text note with no words gets its own wording, not a sentence about transcripts', async () => {
    await render(<MindMapTab {...props} canMap={false} isText />);
    expect(await screen.findByText(/This note has no words yet/)).toBeTruthy();
  });

  test('a note that has never been mapped says what the button will do before it is pressed', async () => {
    await render(<MindMapTab {...props} />);
    expect(await screen.findByText('No mind map yet')).toBeTruthy();
    expect(screen.getByText(/Gyan draws one when you ask for it/)).toBeTruthy();
    expect(screen.getByTestId('mind-map-draw')).toBeTruthy();
  });

  test('pressing Draw the map asks the server once, and says what is happening', async () => {
    await render(<MindMapTab {...props} />);
    await fireEvent.press(await screen.findByTestId('mind-map-draw'));
    await waitFor(() => expect(mockBuild).toHaveBeenCalledWith('m1'));
    expect(mockBuild).toHaveBeenCalledTimes(1);
    expect(await screen.findByText('Drawing the map')).toBeTruthy();
    // Walking away does not lose the work: the server finishes it either way.
    expect(screen.getByText(/You can leave this page/)).toBeTruthy();
  });

  test('a map that is already being drawn says so rather than spinning for ever', async () => {
    mockBuild.mockRejectedValue(new Error(MESSAGES.busy));
    await render(<MindMapTab {...props} />);
    await fireEvent.press(await screen.findByTestId('mind-map-draw'));
    expect(await screen.findByText(MESSAGES.busy)).toBeTruthy();
    expect(screen.getByTestId('mind-map-retry')).toBeTruthy();
  });

  test('a map saved in this language is read and drawn straight away', async () => {
    mockGet.mockResolvedValue(map);
    await render(<MindMapTab {...props} language="hi" />);
    expect(await screen.findByText('Weekly team call')).toBeTruthy();
    expect(mockGet).toHaveBeenCalledWith('m1', 'hi');
  });
});

describe('the map itself', () => {
  test('it opens on the main topic and its branches, not on every leaf', async () => {
    await render(<MindMapView tree={map.tree} lines={lines} language="en" onJump={jest.fn()} />);
    expect(screen.getByText('Weekly team call')).toBeTruthy();
    expect(screen.getByText('Sign up screen')).toBeTruthy();
    expect(screen.getByText('Pricing')).toBeTruthy();
    // A whole three-level map is a wall of boxes on a phone, so the third level starts folded.
    expect(screen.queryByText('Slow on phones')).toBeNull();
  });

  test('a folded branch says how many branches it is hiding, which a plus sign would not', async () => {
    await render(<MindMapView tree={map.tree} lines={lines} language="en" onJump={jest.fn()} />);
    const toggle = screen.getByTestId('mind-map-node-0.0-toggle');
    expect(toggle.props.accessibilityLabel).toBe('Open Sign up screen, 1 branch');
    // Pricing has no branches, so it has no disc at all.
    expect(screen.queryByTestId('mind-map-node-0.1-toggle')).toBeNull();
  });

  test('opening a branch shows what is under it, and closing it puts it away again', async () => {
    await render(<MindMapView tree={map.tree} lines={lines} language="en" onJump={jest.fn()} />);
    await fireEvent.press(screen.getByTestId('mind-map-node-0.0-toggle'));
    expect(screen.getByText('Slow on phones')).toBeTruthy();
    expect(screen.getByTestId('mind-map-node-0.0-toggle').props.accessibilityLabel).toBe('Close Sign up screen');
    await fireEvent.press(screen.getByTestId('mind-map-node-0.0-toggle'));
    expect(screen.queryByText('Slow on phones')).toBeNull();
  });

  test('every topic tells a screen reader what it is, when it came up and whether it is open', async () => {
    await render(<MindMapView tree={map.tree} lines={lines} language="en" onJump={jest.fn()} />);
    expect(screen.getByTestId('mind-map-node-0').props.accessibilityLabel).toBe(
      'Topic: Weekly team call, at 0:00, 2 branches, open',
    );
    expect(screen.getByTestId('mind-map-node-0.0').props.accessibilityLabel).toBe(
      'Topic: Sign up screen, at 0:01, 1 branch, closed',
    );
    expect(screen.getByTestId('mind-map-node-0.1').props.accessibilityLabel).toBe('Topic: Pricing, at 0:30');
  });

  test('tapping a topic shows the words behind it and offers to open the transcript', async () => {
    const onJump = jest.fn();
    await render(<MindMapView tree={map.tree} lines={lines} language="en" onJump={onJump} />);
    await fireEvent.press(screen.getByTestId('mind-map-node-0.1'));
    expect(await screen.findByText('First came up at 0:30')).toBeTruthy();
    expect(screen.getByText('Now pricing.')).toBeTruthy();

    await fireEvent.press(screen.getByTestId('mind-map-open-transcript'));
    // The line id, which is what the Transcript tab scrolls to and lights up -- the same
    // landing a citation in the chat makes.
    expect(onJump).toHaveBeenCalledWith('c');
  });

  test('the zoom buttons work, and say how far out the map is', async () => {
    await render(<MindMapView tree={map.tree} lines={lines} language="en" onJump={jest.fn()} />);
    expect(screen.getByTestId('mind-map-zoom-level').props.children).toBe('100%');
    await fireEvent.press(screen.getByTestId('mind-map-zoom-in'));
    expect(screen.getByTestId('mind-map-zoom-level').props.children).toBe('125%');
    await fireEvent.press(screen.getByTestId('mind-map-zoom-out'));
    await fireEvent.press(screen.getByTestId('mind-map-zoom-out'));
    expect(screen.getByTestId('mind-map-zoom-level').props.children).toBe('75%');
    await fireEvent.press(screen.getByTestId('mind-map-reset'));
    expect(screen.getByTestId('mind-map-zoom-level').props.children).toBe('100%');
  });

  test('zoom stops at both ends rather than running away', async () => {
    await render(<MindMapView tree={map.tree} lines={lines} language="en" onJump={jest.fn()} />);
    for (let i = 0; i < 20; i += 1) await fireEvent.press(screen.getByTestId('mind-map-zoom-in'));
    expect(screen.getByTestId('mind-map-zoom-level').props.children).toBe('250%');
    for (let i = 0; i < 20; i += 1) await fireEvent.press(screen.getByTestId('mind-map-zoom-out'));
    expect(screen.getByTestId('mind-map-zoom-level').props.children).toBe('50%');
  });

  test('a map of a note with no times leaves the times out instead of showing 0:00 everywhere', async () => {
    const flat = { label: 'Pasted notes', start_ms: 0, children: [{ label: 'Pricing', start_ms: 0, children: [] }] };
    await render(<MindMapView tree={flat} lines={[]} language="en" onJump={jest.fn()} />);
    expect(screen.getByTestId('mind-map-node-0').props.accessibilityLabel).toBe('Topic: Pasted notes, 1 branch, open');
    expect(screen.queryByText(/Top to bottom is the order/)).toBeNull();
  });
});

describe('drawing it again', () => {
  test('asks first, because it costs money, and says what is not touched', async () => {
    mockGet.mockResolvedValue(map);
    await render(<MindMapTab {...props} />);
    await fireEvent.press(await screen.findByTestId('mind-map-regenerate'));

    expect(await screen.findByText('Draw this map again?')).toBeTruthy();
    expect(screen.getByText(/This costs money/)).toBeTruthy();
    // ConfirmDialog bullets each detail line, so match the words rather than the bullet.
    expect(screen.getByText(/The note, its summary, its to-dos and its chat are not touched\./)).toBeTruthy();
    expect(mockBuild).not.toHaveBeenCalled();
  });

  test('saying no changes nothing', async () => {
    mockGet.mockResolvedValue(map);
    await render(<MindMapTab {...props} />);
    await fireEvent.press(await screen.findByTestId('mind-map-regenerate'));
    await act(async () => {
      await fireEvent.press(screen.getByTestId('mind-map-again-cancel'));
    });
    expect(mockBuild).not.toHaveBeenCalled();
    expect(screen.getByText('Weekly team call')).toBeTruthy();
  });

  test('saying yes draws a new one', async () => {
    mockGet.mockResolvedValue(map);
    await render(<MindMapTab {...props} />);
    await fireEvent.press(await screen.findByTestId('mind-map-regenerate'));
    await fireEvent.press(await screen.findByTestId('mind-map-again-confirm'));
    await waitFor(() => expect(mockBuild).toHaveBeenCalledWith('m1'));
  });
});
