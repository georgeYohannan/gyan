/**
 * Reading a note's mind map, asking the server to draw one, and working out where every topic
 * sits on the screen. The Anthropic key is never here. It lives only on the server.
 *
 * The layout is PURE, with no React and no drawing in it, so the shape of a map can be tested
 * without rendering anything -- which matters, because a tree laid out wrongly is the kind of
 * bug that looks fine in a snapshot and is obvious to a person.
 */
import { getSupabase } from '@/lib/supabase';
import { MinTouchTarget, Spacing } from '@/constants/theme';

/** One topic in the map. `children` is always an array, empty at the bottom. */
export type MindNode = { label: string; start_ms: number; children: MindNode[] };

/** A saved map, as it comes out of the database. */
export type MindMap = { language: string; tree: MindNode };

export const MESSAGES = {
  failed: 'Gyan could not draw a mind map for this note. Please try again.',
  noWords: 'This note has no words yet, so there is nothing to map.',
  busy: 'Gyan is already drawing a map for this note. Give it a moment.',
  tooMany: 'You have asked for a lot of mind maps in the last hour. Please try again shortly.',
} as const;

// ---------------------------------------------------------------------------
// Reading and asking
// ---------------------------------------------------------------------------

/**
 * Reads whatever a node that came out of the database says, and hands back a tree that is
 * certainly the right shape.
 *
 * WHY THIS IS NOT JUST `data.tree as MindNode`. The tree is a jsonb column, so the database
 * promises nothing about what is inside it, and the words came from an AI reading a transcript
 * somebody else may have written. A label is drawn on screen and tapped, so a null, a number or
 * a nested array in the wrong place must not reach the layout. The same reasoning as `asList`
 * in summaries.ts, one level deeper.
 */
function readNode(raw: unknown, depth = 1): MindNode | undefined {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return undefined;
  const node = raw as Record<string, unknown>;
  const label = typeof node.label === 'string' ? node.label.replace(/\s+/g, ' ').trim() : '';
  if (label === '') return undefined;
  const startMs = typeof node.start_ms === 'number' && Number.isFinite(node.start_ms) ? Math.max(0, Math.round(node.start_ms)) : 0;
  // Three levels is what the prompt asks for. Anything deeper is dropped rather than drawn,
  // so a map can never grow without end on screen.
  const children =
    depth >= 3 || !Array.isArray(node.children)
      ? []
      : node.children.map((child) => readNode(child, depth + 1)).filter((child): child is MindNode => child !== undefined);
  return { label, start_ms: startMs, children };
}

/** The saved map for a note in one language, or undefined when there is none yet. */
export async function getMindMap(meetingId: string, language: string): Promise<MindMap | undefined> {
  const { data, error } = await getSupabase()
    .from('mind_maps')
    .select('language, tree')
    .eq('meeting_id', meetingId)
    .eq('language', language)
    .maybeSingle();
  if (error) throw error;
  if (!data) return undefined;
  const tree = readNode(data.tree);
  if (!tree) return undefined;
  return { language: (data.language as string) ?? language, tree };
}

/**
 * Asks the server to draw the map. Resolves when the server has accepted the job; the map
 * itself arrives a few seconds later, which is why the screen watches for it afterwards.
 *
 * A 409 is NOT swallowed, unlike `startTranscription`'s. Here it means somebody is already
 * drawing one, and the person pressing the button is owed that sentence rather than a spinner
 * that never resolves.
 */
export async function buildMindMap(meetingId: string): Promise<void> {
  const { error, response } = (await getSupabase().functions.invoke('mind-map', {
    body: { meeting_id: meetingId },
  })) as { error: { message?: string } | null; response?: Response };
  if (!error) return;
  if (response?.status === 409) throw new Error(MESSAGES.busy);
  if (response?.status === 429) throw new Error(MESSAGES.tooMany);
  if (response?.status === 400) throw new Error(MESSAGES.noWords);
  throw new Error(MESSAGES.failed);
}

// ---------------------------------------------------------------------------
// Layout
// ---------------------------------------------------------------------------

/** How big a topic box is, and how much room goes between them. */
export const NODE_WIDTH = 168;
export const NODE_HEIGHT = MinTouchTarget; // 44: the smallest a phone may offer to a finger.
export const COLUMN_GAP = 56; // Room for the elbow between a parent and its children.
export const ROW_GAP = Spacing.two; // 8

/** One topic, with where it sits and what it is. */
export type PlacedNode = {
  /** Its position in the tree, as a path: '0', '0.2', '0.2.1'. Stable, so it can key a map. */
  id: string;
  label: string;
  start_ms: number;
  depth: number;
  x: number;
  y: number;
  /** How many topics are directly under it, whether they are drawn or not. */
  childCount: number;
  /** True when it has children and they are hidden. */
  collapsed: boolean;
};

/** A right-angled line from a parent to one child, as the three straight pieces that draw it. */
export type PlacedEdge = {
  id: string;
  /** Out of the parent's right-hand side. */
  fromX: number;
  fromY: number;
  /** Into the child's left-hand side. */
  toX: number;
  toY: number;
};

export type Layout = {
  nodes: PlacedNode[];
  edges: PlacedEdge[];
  width: number;
  height: number;
};

/** How many rows a subtree needs: one for itself, or the sum of its drawn children. */
function rowsFor(node: MindNode, id: string, collapsed: Set<string>): number {
  if (node.children.length === 0 || collapsed.has(id)) return 1;
  return node.children.reduce((total, child, i) => total + rowsFor(child, `${id}.${i}`, collapsed), 0);
}

/**
 * Works out where every topic goes: the root on the left, its branches stacked to the right of
 * it, each parent sitting level with the middle of its own children.
 *
 * Left to right rather than out from the centre. A centred map looks better in a picture and is
 * worse to use: labels are words, words are wide, and on a 390 point phone a radial map either
 * overlaps itself or needs labels turned on their side. Rows down the page also mean the whole
 * thing can be read top to bottom by a screen reader in an order that makes sense.
 */
export function layoutTree(tree: MindNode, collapsed: Set<string> = new Set()): Layout {
  const nodes: PlacedNode[] = [];
  const edges: PlacedEdge[] = [];
  const rowHeight = NODE_HEIGHT + ROW_GAP;

  /** Places one node and everything under it, starting at row `row`. Returns rows used. */
  function place(node: MindNode, id: string, depth: number, row: number): number {
    const rows = rowsFor(node, id, collapsed);
    const isCollapsed = node.children.length > 0 && collapsed.has(id);
    const x = depth * (NODE_WIDTH + COLUMN_GAP);
    // Level with the middle of the rows this whole subtree occupies.
    const y = (row + (rows - 1) / 2) * rowHeight;

    nodes.push({
      id,
      label: node.label,
      start_ms: node.start_ms,
      depth,
      x,
      y,
      childCount: node.children.length,
      collapsed: isCollapsed,
    });

    if (node.children.length === 0 || isCollapsed) return rows;

    let childRow = row;
    node.children.forEach((child, i) => {
      const childId = `${id}.${i}`;
      const used = place(child, childId, depth + 1, childRow);
      const childRows = used;
      const childY = (childRow + (childRows - 1) / 2) * rowHeight;
      edges.push({
        id: `${id}->${childId}`,
        fromX: x + NODE_WIDTH,
        fromY: y + NODE_HEIGHT / 2,
        toX: x + NODE_WIDTH + COLUMN_GAP,
        toY: childY + NODE_HEIGHT / 2,
      });
      childRow += used;
    });
    return rows;
  }

  const totalRows = place(tree, '0', 0, 0);
  const deepest = nodes.reduce((max, n) => Math.max(max, n.depth), 0);

  return {
    nodes,
    edges,
    width: (deepest + 1) * NODE_WIDTH + deepest * COLUMN_GAP,
    height: Math.max(1, totalRows) * rowHeight - ROW_GAP,
  };
}

/** Every id in a tree that has children, so the map can start with the deeper ones folded away. */
export function branchIds(tree: MindNode, id = '0'): string[] {
  if (tree.children.length === 0) return [];
  return [id, ...tree.children.flatMap((child, i) => branchIds(child, `${id}.${i}`))];
}

/**
 * The ids a map should start with folded away: everything below the second level.
 *
 * A whole three-level map of an hour-long meeting can be fifty boxes, which on a phone is a
 * wall. Opening on the main topic and its branches shows the shape of the meeting in one
 * screenful, and the detail is one tap away.
 */
export function initiallyCollapsed(tree: MindNode): Set<string> {
  const out = new Set<string>();
  tree.children.forEach((child, i) => {
    branchIds(child, `0.${i}`).forEach((id) => out.add(id));
  });
  return out;
}
