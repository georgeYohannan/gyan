/**
 * The Mind map tab: reads the saved map, or offers to draw one.
 *
 * A MAP IS DRAWN WHEN SOMEBODY ASKS FOR IT, not for every note. The founder chose that on
 * 2026-12-09: a map costs about the same again as a summary, and most notes are never opened as
 * one. So this tab has a real empty state with a button in it, which is also the honest thing --
 * it says what pressing the button will do before any money is spent.
 *
 * It is a separate file from the note screen because that screen is already a thousand lines,
 * and because the states here (nothing yet, drawing, drawn, would not draw) are a feature of
 * their own rather than another branch of a ternary.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { View } from 'react-native';

import { MindMapView } from '@/components/notes/mind-map';
import { Body } from '@/components/ui/body';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { GlassPanel } from '@/components/ui/glass-panel';
import { Heading } from '@/components/ui/heading';
import { Skeleton } from '@/components/ui/skeleton';
import { Spacing } from '@/constants/theme';
import { buildMindMap, getMindMap, MESSAGES, type MindMap } from '@/lib/mind-maps';
import { type TranscriptLine } from '@/lib/transcripts';

/** How often we look for the map after asking for one, and for how long before we give up. */
const POLL_MS = 3000;
const GIVE_UP_AFTER_MS = 150_000;

type MindMapTabProps = {
  meetingId: string;
  /** The note's transcript lines, so a topic can show the words behind it. */
  lines: TranscriptLine[];
  /** The language this person reads, which is the language the map is written in. */
  language: string;
  /** False when the note has no words yet, so there is nothing to map. */
  canMap: boolean;
  /** True for a pasted-text note, which has paragraphs rather than spoken lines. */
  isText: boolean;
  onJump: (segmentId: string) => void;
};

type State =
  | { kind: 'loading' }
  | { kind: 'none' }
  | { kind: 'drawing' }
  | { kind: 'map'; map: MindMap }
  | { kind: 'problem'; message: string };

export function MindMapTab({ meetingId, lines, language, canMap, isText, onJump }: MindMapTabProps) {
  const [state, setState] = useState<State>({ kind: 'loading' });
  const [confirmOpen, setConfirmOpen] = useState(false);
  const startedAt = useRef<number | undefined>(undefined);

  const read = useCallback(async (): Promise<MindMap | undefined> => {
    try {
      return await getMindMap(meetingId, language);
    } catch {
      return undefined;
    }
  }, [meetingId, language]);

  // Look for a map when the tab opens, and again when the person changes the language they
  // read in -- a map is saved per language, so that is a different map, not a translation.
  //
  // A note with no words is not asked about at all. The `!canMap` return below sits under
  // these hooks, as it has to, so without this guard every note somebody opened this tab on
  // before it had words cost a database read whose answer was then thrown away.
  //
  // IT DOES NOT SET ITSELF BACK TO LOADING FIRST, and that is deliberate rather than an
  // oversight. The tab already starts at `loading`, so the only time it would matter is when
  // somebody changes the language they read in -- and flashing a skeleton over a map they can
  // already see, to replace it with another map a moment later, is worse than leaving the old
  // one up until the new one arrives. It also keeps this effect free of a synchronous setState,
  // which React rightly warns about.
  useEffect(() => {
    if (!canMap) return;
    let alive = true;
    read().then((map) => {
      if (!alive) return;
      setState(map ? { kind: 'map', map } : { kind: 'none' });
    });
    return () => {
      alive = false;
    };
  }, [read, canMap]);

  // While one is being drawn, watch for it. Walking away from the screen does not lose the
  // work -- the server finishes it either way -- so this is only about showing it when it lands.
  useEffect(() => {
    if (state.kind !== 'drawing') return;
    const t = setInterval(async () => {
      const map = await read();
      if (map) {
        setState({ kind: 'map', map });
        return;
      }
      // A server function is stopped after 150 seconds, so a map that has not appeared by then
      // is not coming. Saying so beats a spinner that turns for ever.
      if (startedAt.current && Date.now() - startedAt.current > GIVE_UP_AFTER_MS) {
        setState({ kind: 'problem', message: MESSAGES.failed });
      }
    }, POLL_MS);
    return () => clearInterval(t);
  }, [state.kind, read]);

  const draw = useCallback(async () => {
    setConfirmOpen(false);
    setState({ kind: 'drawing' });
    startedAt.current = Date.now();
    try {
      await buildMindMap(meetingId);
    } catch (e) {
      setState({ kind: 'problem', message: e instanceof Error ? e.message : MESSAGES.failed });
    }
  }, [meetingId]);

  if (!canMap) {
    return (
      <GlassPanel>
        <Heading level={3}>Nothing to map yet</Heading>
        <Body color="textSecondary">
          {isText
            ? 'This note has no words yet. Once there are some, Gyan can draw a map of what it is about.'
            : 'This note has no transcript yet. Once it has one, Gyan can draw a map of what was discussed.'}
        </Body>
      </GlassPanel>
    );
  }

  if (state.kind === 'loading') {
    return (
      <View style={{ gap: Spacing.two }} accessibilityLabel="Looking for this note's mind map">
        <Skeleton width={180} height={24} />
        <Skeleton height={220} />
      </View>
    );
  }

  if (state.kind === 'drawing') {
    return (
      <GlassPanel>
        <Heading level={3}>Drawing the map</Heading>
        <Body color="textSecondary">
          Gyan is reading the note and grouping what was discussed. This takes a few seconds. You can leave this
          page; the map will be here when you come back.
        </Body>
      </GlassPanel>
    );
  }

  if (state.kind === 'problem') {
    return (
      <GlassPanel>
        <Heading level={3}>The map could not be drawn</Heading>
        <Body color="danger" accessibilityRole="alert">
          {state.message}
        </Body>
        <View style={{ marginTop: Spacing.three, alignSelf: 'flex-start' }}>
          <Button testID="mind-map-retry" label="Try again" onPress={draw} />
        </View>
      </GlassPanel>
    );
  }

  if (state.kind === 'none') {
    return (
      <GlassPanel>
        <Heading level={3}>No mind map yet</Heading>
        <Body color="textSecondary">
          A mind map groups this note into topics you can open up, and takes you from any topic to the words that
          were said. Gyan draws one when you ask for it, so nothing is spent on notes you never map this way.
        </Body>
        <View style={{ marginTop: Spacing.three, alignSelf: 'flex-start' }}>
          <Button testID="mind-map-draw" label="Draw the map" onPress={draw} />
        </View>
      </GlassPanel>
    );
  }

  return (
    <View style={{ gap: Spacing.three }}>
      <MindMapView tree={state.map.tree} lines={lines} language={state.map.language} onJump={onJump} />

      <View style={{ alignSelf: 'flex-start' }}>
        {/* Quiet, like Regenerate on the Summary tab: drawing it again costs money, so it is
            not the thing the eye lands on. */}
        <Button
          testID="mind-map-regenerate"
          label="Draw it again"
          variant="secondary"
          onPress={() => setConfirmOpen(true)}
        />
      </View>

      <ConfirmDialog
        visible={confirmOpen}
        title="Draw this map again?"
        message="Gyan will read the note again and draw a new map. This costs money, and the map you have now is replaced."
        details={['The note, its summary, its to-dos and its chat are not touched.']}
        confirmLabel="Draw it again"
        onConfirm={draw}
        onCancel={() => setConfirmOpen(false)}
        testIDPrefix="mind-map-again"
      />
    </View>
  );
}
