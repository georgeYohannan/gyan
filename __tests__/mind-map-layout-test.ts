/**
 * Where every topic sits on the map.
 *
 * This is the file that matters most about the map, because a tree laid out wrongly renders
 * perfectly happily -- nothing throws, nothing warns, every box is drawn -- and is obvious to
 * anybody looking at the screen. So the geometry is checked as numbers here rather than left to
 * a screenshot.
 */
import { linesForTopic } from '@/components/notes/mind-map';
import {
  branchIds,
  COLUMN_GAP,
  initiallyCollapsed,
  layoutTree,
  NODE_HEIGHT,
  NODE_WIDTH,
  ROW_GAP,
  type MindNode,
} from '@/lib/mind-maps';

const row = NODE_HEIGHT + ROW_GAP;
const column = NODE_WIDTH + COLUMN_GAP;

/** A map of a meeting: 1 main topic, 3 branches, with 2 and 3 leaves under two of them. */
const tree: MindNode = {
  label: 'Weekly team call',
  start_ms: 0,
  children: [
    {
      label: 'Sign up screen',
      start_ms: 1000,
      children: [
        { label: 'Slow on phones', start_ms: 1500, children: [] },
        { label: 'Ship on Friday', start_ms: 9000, children: [] },
      ],
    },
    { label: 'Pricing', start_ms: 30000, children: [] },
    {
      label: 'Hiring',
      start_ms: 60000,
      children: [
        { label: 'Two engineers', start_ms: 61000, children: [] },
        { label: 'Start in March', start_ms: 70000, children: [] },
        { label: 'Budget agreed', start_ms: 80000, children: [] },
      ],
    },
  ],
};

const by = (id: string, nodes: ReturnType<typeof layoutTree>['nodes']) => nodes.find((n) => n.id === id)!;

describe('laying out a tree with everything open', () => {
  const layout = layoutTree(tree, new Set());

  test('every topic is there, once, with a stable name', () => {
    expect(layout.nodes.map((n) => n.id).sort()).toEqual(
      ['0', '0.0', '0.0.0', '0.0.1', '0.1', '0.2', '0.2.0', '0.2.1', '0.2.2'].sort(),
    );
  });

  test('depth decides the column, so a level always lines up with itself', () => {
    expect(by('0', layout.nodes).x).toBe(0);
    expect(by('0.0', layout.nodes).x).toBe(column);
    expect(by('0.1', layout.nodes).x).toBe(column);
    expect(by('0.0.0', layout.nodes).x).toBe(column * 2);
    expect(by('0.2.2', layout.nodes).x).toBe(column * 2);
  });

  test('the leaves are stacked one row each, in the order they happened', () => {
    // Six leaves in all: 2 under Sign up, Pricing itself, 3 under Hiring.
    expect(by('0.0.0', layout.nodes).y).toBe(0);
    expect(by('0.0.1', layout.nodes).y).toBe(row);
    expect(by('0.1', layout.nodes).y).toBe(row * 2);
    expect(by('0.2.0', layout.nodes).y).toBe(row * 3);
    expect(by('0.2.1', layout.nodes).y).toBe(row * 4);
    expect(by('0.2.2', layout.nodes).y).toBe(row * 5);
  });

  test('a parent sits level with the middle of its own children, not at the top of them', () => {
    // Sign up screen has 2 leaves, at rows 0 and 1, so it sits half a row down.
    expect(by('0.0', layout.nodes).y).toBe(row * 0.5);
    // Hiring has 3 leaves, at rows 3, 4 and 5, so it sits on row 4.
    expect(by('0.2', layout.nodes).y).toBe(row * 4);
    // The main topic is level with the middle of all six rows.
    expect(by('0', layout.nodes).y).toBe(row * 2.5);
  });

  test('no two topics overlap', () => {
    for (const a of layout.nodes) {
      for (const b of layout.nodes) {
        if (a.id === b.id) continue;
        const sameColumn = a.x === b.x;
        const rowsOverlap = a.y < b.y + NODE_HEIGHT && b.y < a.y + NODE_HEIGHT;
        expect(sameColumn && rowsOverlap).toBe(false);
      }
    }
  });

  test('there is one elbow per parent-to-child step, out of one box and into the next', () => {
    expect(layout.edges).toHaveLength(8);
    const edge = layout.edges.find((e) => e.id === '0->0.1')!;
    const parent = by('0', layout.nodes);
    const child = by('0.1', layout.nodes);
    expect(edge.fromX).toBe(parent.x + NODE_WIDTH);
    expect(edge.fromY).toBe(parent.y + NODE_HEIGHT / 2);
    expect(edge.toX).toBe(child.x);
    expect(edge.toY).toBe(child.y + NODE_HEIGHT / 2);
  });

  test('the whole map is as wide as its deepest column and as tall as its rows', () => {
    expect(layout.width).toBe(3 * NODE_WIDTH + 2 * COLUMN_GAP);
    expect(layout.height).toBe(6 * row - ROW_GAP);
  });
});

describe('folding a branch away', () => {
  test('a closed branch takes one row, and its children are not drawn at all', () => {
    const layout = layoutTree(tree, new Set(['0.2']));
    expect(layout.nodes.map((n) => n.id)).not.toContain('0.2.0');
    expect(by('0.2', layout.nodes).collapsed).toBe(true);
    // Four rows now: 2 under Sign up, Pricing, and Hiring as one.
    expect(by('0.2', layout.nodes).y).toBe(row * 3);
    expect(layout.height).toBe(4 * row - ROW_GAP);
  });

  test('a closed branch still says how many branches it is hiding', () => {
    const layout = layoutTree(tree, new Set(['0.2']));
    expect(by('0.2', layout.nodes).childCount).toBe(3);
  });

  test('closing a branch with no children changes nothing', () => {
    const open = layoutTree(tree, new Set());
    const shut = layoutTree(tree, new Set(['0.1']));
    expect(shut.nodes).toEqual(open.nodes);
    expect(by('0.1', shut.nodes).collapsed).toBe(false);
  });

  test('closing everything leaves the main topic and its three branches', () => {
    const layout = layoutTree(tree, initiallyCollapsed(tree));
    expect(layout.nodes.map((n) => n.id)).toEqual(['0', '0.0', '0.1', '0.2']);
    expect(layout.height).toBe(3 * row - ROW_GAP);
  });

  test('a map opens on the shape of the meeting, not on every leaf', () => {
    // A whole three-level map of an hour-long meeting is a wall of boxes on a 390 point phone.
    expect([...initiallyCollapsed(tree)].sort()).toEqual(['0.0', '0.2']);
    expect(branchIds(tree)).toEqual(['0', '0.0', '0.2']);
  });

  test('a map of one topic on its own lays out without complaint', () => {
    const layout = layoutTree({ label: 'Just the one thing', start_ms: 0, children: [] });
    expect(layout.nodes).toHaveLength(1);
    expect(layout.edges).toHaveLength(0);
    expect(layout.width).toBe(NODE_WIDTH);
    expect(layout.height).toBe(NODE_HEIGHT);
    expect(initiallyCollapsed({ label: 'x', start_ms: 0, children: [] }).size).toBe(0);
  });
});

describe('the words behind a topic', () => {
  const nodes = layoutTree(tree, new Set()).nodes;
  const lines = [
    { id: 'a', speaker_label: 'Speaker 1', start_ms: 1000, end_ms: 2000, text: 'The sign up screen.' },
    { id: 'b', speaker_label: 'Speaker 2', start_ms: 1500, end_ms: 2500, text: 'It is slow on phones.' },
    { id: 'c', speaker_label: 'Speaker 1', start_ms: 30000, end_ms: 31000, text: 'Now pricing.' },
    { id: 'd', speaker_label: 'Speaker 2', start_ms: 60000, end_ms: 61000, text: 'We need two engineers.' },
    { id: 'e', speaker_label: 'Speaker 1', start_ms: 80000, end_ms: 81000, text: 'Budget is agreed.' },
  ];

  test('a topic runs from its own moment to the next topic anywhere on the map', () => {
    // Sign up screen starts at 1000. The next moment on the whole map is its own first leaf
    // at 1500, so it holds just the line at 1000.
    const signUp = linesForTopic(by('0.0', nodes), nodes, lines);
    expect(signUp.lines.map((l) => l.id)).toEqual(['a']);
    expect(signUp.exact).toBe(true);
    // Slow on phones starts at 1500 and the next moment anywhere is Ship on Friday at 9000.
    const slow = linesForTopic(by('0.0.0', nodes), nodes, lines);
    expect(slow.lines.map((l) => l.id)).toEqual(['b']);
    expect(slow.exact).toBe(true);
  });

  test('the last topic on the map runs to the end of the note', () => {
    const last = linesForTopic(by('0.2.2', nodes), nodes, lines);
    expect(last.lines.map((l) => l.id)).toEqual(['e']);
    expect(last.exact).toBe(true);
  });

  test('a topic whose moment falls between two lines says so instead of pretending', () => {
    // Ship on Friday is at 9000 and no line begins between 9000 and 30000, because the model
    // writes the time rather than pointing at a line. Showing nothing would read as "nothing
    // was said about this". Showing the next lines as if they were this topic's own would be
    // a small lie, so they come back with exact: false and the panel says why.
    const shipping = linesForTopic(by('0.0.1', nodes), nodes, lines);
    expect(shipping.exact).toBe(false);
    expect(shipping.lines.map((l) => l.id)).toEqual(['c', 'd', 'e']);
  });

  test('a note with no lines at all gives nothing back rather than throwing', () => {
    expect(linesForTopic(by('0', nodes), nodes, []).lines).toEqual([]);
  });
});
