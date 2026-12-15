/**
 * The mind map: a note's topics as a tree you can move around, open up, and use to get to the
 * exact words that were said.
 *
 * DEPTH IS SHOWN, NOT DECORATED. Three levels get three weights -- the meeting's main topic in
 * heavier type, a branch as glass with a 2pt brand-blue left edge, a leaf as quiet text on a
 * hairline. Drawing all three as identical glass cards would have been the easy thing and would
 * have thrown away the one piece of information the map exists to carry.
 *
 * LEFT TO RIGHT, with hairline elbows, rather than the coloured branches radiating from a centre
 * that every other mind map draws. Labels are words, words are wide, and a phone is 390 points
 * across: a radial map either overlaps itself or turns its labels on their side. Rows down the
 * page also give a screen reader an order that means something -- the order things came up in.
 *
 * NOTHING IS DRAWN WITH SVG. An elbow is three thin Views. react-native-svg is a native module,
 * so adding it would mean rebuilding both phone apps and the browser scripts could not drive
 * what it draws -- the same reasoning that made the date calendar hand-built
 * (docs/decisions.md 2026-11-21). Views also give touch targets and screen-reader labels free.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Platform, ScrollView, View, useWindowDimensions } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { runOnJS, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';

import { Body } from '@/components/ui/body';
import { Button } from '@/components/ui/button';
import { Heading } from '@/components/ui/heading';
import { Pressable } from '@/components/ui/pressable';
import { ScriptText } from '@/components/ui/script-text';
import { SlidePanel } from '@/components/ui/slide-panel';
import { Colors, MinTouchTarget, Radius, Spacing, Type, WideBreakpoint } from '@/constants/theme';
import { useMotion } from '@/hooks/use-motion';
import {
  COLUMN_GAP,
  initiallyCollapsed,
  layoutTree,
  NODE_HEIGHT,
  NODE_WIDTH,
  type MindNode,
  type PlacedEdge,
  type PlacedNode,
} from '@/lib/mind-maps';
import { formatTime, type TranscriptLine } from '@/lib/transcripts';

/** How far in and out the map may be taken. */
const MIN_SCALE = 0.5;
const MAX_SCALE = 2.5;
const STEP = 0.25;

/**
 * The smallest the map will shrink ITSELF to in order to fit.
 *
 * A three-level map is about 670 points across and a phone offers 340, so fitting the whole
 * thing means 50% -- and at 50% a 14 point label is 7 points, which is not reading, it is
 * looking at a diagram of some words. So it fits as far as this and then stops, and the rest
 * is dragged into view. Somebody who really does want the whole thing at once can still pinch
 * or press minus down to MIN_SCALE; that is their choice to make, not ours to make for them.
 */
const MIN_FIT = 0.75;

type MindMapViewProps = {
  tree: MindNode;
  /** The note's transcript lines, so a topic can show the words behind it. */
  lines: TranscriptLine[];
  /** The language the labels are in, so the right font is used for them. */
  language: string;
  /** Opens the Transcript tab at this line and lights it up. */
  onJump: (segmentId: string) => void;
  testID?: string;
};

/** Clamps a number into a range. */
function clamp(value: number, low: number, high: number): number {
  return Math.min(high, Math.max(low, value));
}

/** The words behind a topic, and whether they really are its own words. */
export type TopicWords = {
  lines: TranscriptLine[];
  /**
   * False when no line starts inside this topic's own stretch, so what is shown is simply
   * what was said next. The panel says so out loud rather than passing them off as the
   * topic's own, because a line belonging to the NEXT topic presented as this one's is the
   * kind of small lie that makes somebody distrust the whole map.
   */
  exact: boolean;
};

/**
 * The transcript lines a topic is about: from where it starts to where the next topic starts.
 *
 * The model gives every topic the moment it was first discussed and nothing else, so the end of
 * a topic is the start of whichever topic comes next in time -- across the whole map, not just
 * among its own siblings, because a sub-topic of the next branch can come first. When a topic is
 * the last one, it runs to the end of the note.
 *
 * A moment can land between two lines, because the model writes the time rather than pointing at
 * a line. Showing nothing then would read as "nothing was said about this", which is not what
 * happened, so the next few lines are shown with `exact: false` instead.
 */
export function linesForTopic(node: PlacedNode, all: PlacedNode[], lines: TranscriptLine[]): TopicWords {
  const laterStarts = all.map((n) => n.start_ms).filter((ms) => ms > node.start_ms);
  const until = laterStarts.length > 0 ? Math.min(...laterStarts) : Number.POSITIVE_INFINITY;
  const within = lines.filter((l) => l.start_ms >= node.start_ms && l.start_ms < until);
  if (within.length > 0) return { lines: within, exact: true };
  const nearest = lines.filter((l) => l.start_ms >= node.start_ms).slice(0, 3);
  return { lines: nearest.length > 0 ? nearest : lines.slice(-3), exact: false };
}

/** One right-angled line from a parent to a child, drawn as three thin Views. */
function Elbow({ edge, lit }: { edge: PlacedEdge; lit: boolean }) {
  const color = lit ? Colors.link : Colors.glassBorder;
  const midX = edge.fromX + COLUMN_GAP / 2;
  const top = Math.min(edge.fromY, edge.toY);
  const height = Math.abs(edge.toY - edge.fromY);
  return (
    <>
      <View
        pointerEvents="none"
        style={{ position: 'absolute', left: edge.fromX, top: edge.fromY, width: COLUMN_GAP / 2, height: 1, backgroundColor: color }}
      />
      {height > 0 ? (
        <View
          pointerEvents="none"
          style={{ position: 'absolute', left: midX, top, width: 1, height, backgroundColor: color }}
        />
      ) : null}
      <View
        pointerEvents="none"
        style={{ position: 'absolute', left: midX, top: edge.toY, width: COLUMN_GAP / 2, height: 1, backgroundColor: color }}
      />
    </>
  );
}

/** What a screen reader says about one topic. */
function spokenFor(node: PlacedNode, hasTime: boolean): string {
  const where = hasTime ? `, at ${formatTime(node.start_ms)}` : '';
  if (node.childCount === 0) return `Topic: ${node.label}${where}`;
  const branches = node.childCount === 1 ? '1 branch' : `${node.childCount} branches`;
  return `Topic: ${node.label}${where}, ${branches}, ${node.collapsed ? 'closed' : 'open'}`;
}

/** One topic box. Its weight says how deep it is. */
function TopicBox({
  node,
  language,
  hasTime,
  selected,
  onSelect,
  onToggle,
  testID,
}: {
  node: PlacedNode;
  language: string;
  hasTime: boolean;
  selected: boolean;
  onSelect: () => void;
  onToggle: () => void;
  testID: string;
}) {
  const [pressed, setPressed] = useState(false);
  const root = node.depth === 0;
  const leaf = node.depth >= 2;

  // Three levels, three surfaces. The edge on a branch is the same device a highlighted
  // transcript line uses, so it already means "this one" in Gyan's vocabulary.
  const surface = root
    ? { backgroundColor: Colors.backgroundElement, borderColor: Colors.glassBorder, borderLeftWidth: 1 }
    : leaf
      ? { backgroundColor: 'transparent', borderColor: Colors.glassBorder, borderLeftWidth: 1 }
      : { backgroundColor: Colors.glass, borderColor: Colors.glassBorder, borderLeftWidth: 2, borderLeftColor: Colors.brand };

  return (
    <View style={{ position: 'absolute', left: node.x, top: node.y, width: NODE_WIDTH, height: NODE_HEIGHT, flexDirection: 'row' }}>
      <Pressable
        testID={testID}
        accessibilityRole="button"
        accessibilityLabel={spokenFor(node, hasTime)}
        onPress={onSelect}
        onPressIn={() => setPressed(true)}
        onPressOut={() => setPressed(false)}
        style={{
          flex: 1,
          minHeight: MinTouchTarget,
          justifyContent: 'center',
          paddingHorizontal: Spacing.two,
          borderWidth: 1,
          borderRadius: Radius.panel,
          ...surface,
          ...(selected ? { borderColor: Colors.link, backgroundColor: Colors.backgroundSelected } : null),
          ...(pressed ? { backgroundColor: Colors.backgroundSelected } : null),
        }}
      >
        {/* The moment is deliberately NOT drawn in the box. Top to bottom already is time
            order, said once under the heading, so a number under all forty boxes would be
            repeating it in forty places. It is in the spoken label and in the panel, which is
            where somebody who has chosen a topic actually wants it. */}
        <ScriptText
          language={language}
          numberOfLines={2}
          small
          strong={root}
          color={leaf ? 'textSecondary' : 'text'}
          style={{ lineHeight: Type.small * 1.2 }}
        >
          {node.label}
        </ScriptText>
      </Pressable>

      {node.childCount > 0 ? (
        <Pressable
          testID={`${testID}-toggle`}
          accessibilityRole="button"
          accessibilityLabel={
            node.collapsed
              ? `Open ${node.label}, ${node.childCount === 1 ? '1 branch' : `${node.childCount} branches`}`
              : `Close ${node.label}`
          }
          onPress={onToggle}
          style={{
            width: 22,
            height: NODE_HEIGHT,
            minWidth: 22,
            alignItems: 'center',
            justifyContent: 'center',
            marginLeft: Spacing.half,
          }}
        >
          <View
            style={{
              width: 20,
              height: 20,
              borderRadius: Radius.pill,
              borderWidth: 1,
              borderColor: Colors.glassBorder,
              backgroundColor: Colors.backgroundElement,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            {/* The NUMBER of hidden branches rather than a plus sign: it says whether opening
                this one is worth the tap, which a plus sign does not. */}
            <Body small color={node.collapsed ? 'link' : 'textSecondary'}>
              {node.collapsed ? String(node.childCount) : '–'}
            </Body>
          </View>
        </Pressable>
      ) : null}
    </View>
  );
}

export function MindMapView({ tree, lines, language, onJump, testID = 'mind-map' }: MindMapViewProps) {
  const { width } = useWindowDimensions();
  const { reveal, reduced } = useMotion();
  const [collapsed, setCollapsed] = useState<Set<string>>(() => initiallyCollapsed(tree));
  const [selectedId, setSelectedId] = useState<string>();
  const [zoom, setZoom] = useState(1);

  // A map of a note with no times (pasted text) would show 0:00 under every topic, which looks
  // like data and is not. The whole tree sharing one moment is how that shows up.
  const hasTime = useMemo(() => {
    const layout = layoutTree(tree, new Set());
    return layout.nodes.some((n) => n.start_ms > 0);
  }, [tree]);

  const layout = useMemo(() => layoutTree(tree, collapsed), [tree, collapsed]);
  const selected = layout.nodes.find((n) => n.id === selectedId);
  // Worked out once rather than in both the list and the button, which otherwise could show
  // one set of lines and jump to another.
  const words = selected ? linesForTopic(selected, layout.nodes, lines) : { lines: [], exact: true };

  // The connectors down to the chosen topic brighten, so you can see where you are in the tree
  // without reading the labels again.
  const litEdges = useMemo(() => {
    if (!selectedId) return new Set<string>();
    const out = new Set<string>();
    const parts = selectedId.split('.');
    for (let i = 1; i < parts.length; i += 1) {
      out.add(`${parts.slice(0, i).join('.')}->${parts.slice(0, i + 1).join('.')}`);
    }
    return out;
  }, [selectedId]);

  const panX = useSharedValue(0);
  const panY = useSharedValue(0);
  const startX = useSharedValue(0);
  const startY = useSharedValue(0);
  const scale = useSharedValue(1);
  const startScale = useSharedValue(1);

  /** How wide the window onto the map is, measured rather than assumed. */
  const [panelWidth, setPanelWidth] = useState(0);

  /**
   * The size the whole map fits at.
   *
   * A three-level map is around 670 points wide and a phone offers about 340, so opening at
   * full size shows the main topic and half of one branch, and everything else has to be
   * dragged into view. Somebody opening a mind map wants to see the SHAPE of the meeting
   * first; the detail is what dragging and zooming are for. Never above 1, because blowing a
   * small map up to fill the space would be worse than leaving it small.
   */
  const fitScale = useMemo(() => {
    if (panelWidth <= 0 || layout.width <= 0) return 1;
    return clamp(Math.min(1, (panelWidth - Spacing.three * 2) / layout.width), MIN_FIT, 1);
  }, [panelWidth, layout.width]);

  // Opening at the fitted size is a starting point, not a cage: the moment somebody zooms or
  // folds a branch away it is their number, not ours.
  const [touched, setTouched] = useState(false);
  const shown = touched ? zoom : fitScale;

  // The buttons and the pinch have to agree, so both go through the same number.
  useEffect(() => {
    scale.set(reduced ? shown : withTiming(shown, reveal));
  }, [shown, scale, reveal, reduced]);

  const pan = Gesture.Pan()
    .onStart(() => {
      startX.set(panX.get());
      startY.set(panY.get());
    })
    .onUpdate((e) => {
      panX.set(startX.get() + e.translationX);
      panY.set(startY.get() + e.translationY);
    });

  const pinch = Gesture.Pinch()
    .onStart(() => {
      startScale.set(scale.get());
    })
    .onUpdate((e) => {
      scale.set(clamp(startScale.get() * e.scale, MIN_SCALE, MAX_SCALE));
    })
    .onEnd(() => {
      // A pinch is the person taking over from the fitted size, same as pressing a button.
      runOnJS(setTouched)(true);
      runOnJS(setZoom)(scale.get());
    });

  const gesture = Gesture.Simultaneous(pan, pinch);

  // FROM THE TOP LEFT, not the middle. Scaling about the centre moves a map that is wider
  // than its window sideways as it shrinks, which pushed the main topic off the left edge --
  // visible in the first help screenshot and in nothing else.
  const animated = useAnimatedStyle(() => ({
    transformOrigin: 'top left',
    transform: [{ translateX: panX.get() }, { translateY: panY.get() }, { scale: scale.get() }],
  }));

  const setZoomTo = useCallback(
    (next: number) => {
      setTouched(true);
      setZoom(clamp(next, MIN_SCALE, MAX_SCALE));
    },
    [],
  );

  /** Back to how it opened: the whole map in view, in the middle of the window. */
  const reset = useCallback(() => {
    panX.set(0);
    panY.set(0);
    setTouched(false);
    setZoom(fitScale);
  }, [panX, panY, fitScale]);

  // Tall enough for the map at the size it opens at, within sensible bounds. A fixed height
  // left a small map sitting in a large empty rectangle, which looked like something had
  // failed to load.
  const ceiling = Platform.OS === 'web' && width >= WideBreakpoint ? 560 : 440;
  const height = Math.round(clamp(layout.height * fitScale + Spacing.three * 2 + 56, 220, ceiling));

  return (
    <View testID={testID} style={{ gap: Spacing.three }}>
      {/* No heading above the map repeating the main topic. The root box IS the main topic,
          and a title saying the same words directly above it was saying one thing twice --
          which the component's own test caught by finding two of them. */}
      <Body small color="textSecondary">
        {hasTime
          ? 'Top to bottom is the order things came up. Tap a topic to read the words behind it.'
          : 'Tap a topic to read the words behind it.'}
      </Body>

      <View
        style={{
          height,
          borderWidth: 1,
          borderColor: Colors.glassBorder,
          borderRadius: Radius.panel,
          backgroundColor: Colors.backgroundElement,
          overflow: 'hidden',
          justifyContent: 'flex-end',
        }}
        onLayout={(e) => setPanelWidth(e.nativeEvent.layout.width)}
      >
        <GestureDetector gesture={gesture}>
          <Animated.View
            testID={`${testID}-canvas`}
            style={[
              {
                position: 'absolute',
                left: Spacing.three,
                top: Spacing.three,
                width: layout.width,
                height: layout.height,
              },
              animated,
            ]}
          >
            {layout.edges.map((edge) => (
              <Elbow key={edge.id} edge={edge} lit={litEdges.has(edge.id)} />
            ))}
            {layout.nodes.map((node) => (
              <TopicBox
                key={node.id}
                node={node}
                language={language}
                hasTime={hasTime}
                selected={node.id === selectedId}
                onSelect={() => setSelectedId(node.id)}
                onToggle={() =>
                  setCollapsed((was) => {
                    const next = new Set(was);
                    if (next.has(node.id)) next.delete(node.id);
                    else next.add(node.id);
                    return next;
                  })
                }
                testID={`${testID}-node-${node.id}`}
              />
            ))}
          </Animated.View>
        </GestureDetector>

        {/* Buttons as well as the pinch. A map that can only be zoomed by pinching cannot be
            zoomed with a mouse, by somebody who cannot pinch, or by a browser script. */}
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            alignSelf: 'flex-end',
            gap: Spacing.two,
            margin: Spacing.two,
            paddingHorizontal: Spacing.two,
            paddingVertical: Spacing.one,
            borderWidth: 1,
            borderColor: Colors.glassBorder,
            borderRadius: Radius.pill,
            backgroundColor: Colors.glass,
          }}
        >
          <Pressable
            testID={`${testID}-zoom-out`}
            accessibilityRole="button"
            accessibilityLabel="Zoom out"
            disabled={shown <= MIN_SCALE}
            onPress={() => setZoomTo(shown - STEP)}
            style={{ minWidth: MinTouchTarget, minHeight: MinTouchTarget, alignItems: 'center', justifyContent: 'center' }}
          >
            <Body color={shown <= MIN_SCALE ? 'textSecondary' : 'text'}>–</Body>
          </Pressable>
          <Body testID={`${testID}-zoom-level`} small color="textSecondary">
            {`${Math.round(shown * 100)}%`}
          </Body>
          <Pressable
            testID={`${testID}-zoom-in`}
            accessibilityRole="button"
            accessibilityLabel="Zoom in"
            disabled={shown >= MAX_SCALE}
            onPress={() => setZoomTo(shown + STEP)}
            style={{ minWidth: MinTouchTarget, minHeight: MinTouchTarget, alignItems: 'center', justifyContent: 'center' }}
          >
            <Body color={shown >= MAX_SCALE ? 'textSecondary' : 'text'}>+</Body>
          </Pressable>
          <Pressable
            testID={`${testID}-reset`}
            accessibilityRole="button"
            accessibilityLabel="Fit the map back on screen"
            onPress={reset}
            style={{ minHeight: MinTouchTarget, justifyContent: 'center', paddingHorizontal: Spacing.one }}
          >
            <Body small color="link">
              Reset
            </Body>
          </Pressable>
        </View>
      </View>

      <SlidePanel
        visible={!!selected}
        onClose={() => setSelectedId(undefined)}
        label={selected ? `The words behind ${selected.label}` : 'Topic'}
        testIDPrefix={`${testID}-topic`}
      >
        {selected ? (
          // The padding belongs to the caller, as it does in ActionMenu and HelpPanel:
          // SlidePanel owns the way in and the way out and nothing else. Without it the
          // heading sat flush against the top edge of the panel.
          <ScrollView contentContainerStyle={{ padding: Spacing.four, gap: Spacing.three }}>
            <View style={{ gap: Spacing.one }}>
              <Heading level={3}>{selected.label}</Heading>
              {hasTime ? (
                <Body small color="textSecondary">
                  First came up at {formatTime(selected.start_ms)}
                </Body>
              ) : null}
            </View>

            {words.lines.length === 0 ? (
              <Body color="textSecondary">This note has no transcript lines to show.</Body>
            ) : (
              <>
                {!words.exact ? (
                  <Body small color="textSecondary">
                    No line starts at this exact moment, so here is what was said next.
                  </Body>
                ) : null}
                <View style={{ gap: Spacing.two }}>
                  {words.lines.map((line) => (
                    <View key={line.id} style={{ gap: 2 }}>
                      <Body small color="textSecondary">
                        {line.speaker_label ?? 'Speaker'}
                        {hasTime ? `  ${formatTime(line.start_ms)}` : ''}
                      </Body>
                      <Body>{line.text}</Body>
                    </View>
                  ))}
                </View>

                <Button
                  testID={`${testID}-open-transcript`}
                  label="Open in the transcript"
                  onPress={() => {
                    const first = words.lines[0];
                    setSelectedId(undefined);
                    if (first) onJump(first.id);
                  }}
                />
              </>
            )}
          </ScrollView>
        ) : null}
      </SlidePanel>
    </View>
  );
}
