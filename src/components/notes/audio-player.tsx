/**
 * The bar at the bottom of a note that plays its recording.
 *
 * WHY IT IS DOCKED AND NOT IN THE TRANSCRIPT. It belongs to the note, not to one tab, and a
 * player that scrolls off the top of the page cannot be paused -- which is the one thing
 * somebody always wants to do in a hurry. So it sits outside the page's own scrolling, under
 * every tab, and the page leaves room for it rather than drawing underneath it.
 *
 * WHAT IT DOES NOT DO. A note that came from a video is played as SOUND ONLY. There is no
 * picture: this is a player for listening to a meeting again, the transcript is what you read,
 * and a video window would take the whole screen on a phone to show, in the main, a slide.
 *
 * THE LINK IT PLAYS IS SHORT-LIVED. See src/lib/note-audio.ts for why, and for the renewal
 * that stops a ten-minute link breaking a fifty-minute meeting.
 */
import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { View } from 'react-native';
import { useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';

import { Body } from '@/components/ui/body';
import { Pressable } from '@/components/ui/pressable';
import { Colors, MinTouchTarget, Radius, Spacing } from '@/constants/theme';
import {
  audioPathFor,
  clamp,
  clock,
  isVideoFile,
  lineAtMs,
  MESSAGES,
  nextSpeed,
  RENEW_AFTER_MS,
  signAudioLink,
  SKIP_SECONDS,
  type Speed,
} from '@/lib/note-audio';
import type { NoteDetail, TranscriptLine } from '@/lib/transcripts';

/** What the note screen can ask the player to do. */
export type NotePlayerApi = {
  /** Jump to a moment in the recording and play from there. Milliseconds, as a transcript line is. */
  seekToMs: (ms: number) => void;
};

type Link = { state: 'loading' } | { state: 'ready'; url: string } | { state: 'failed' };

/**
 * How often the player reports where it is.
 *
 * A quarter of a second. The transcript line has to change close enough to the words being
 * said that it reads as following them; a whole second is visibly late on a short line.
 */
const UPDATE_INTERVAL = 250;

export function AudioPlayer({
  note,
  lines,
  apiRef,
  onCurrentLine,
  testID = 'note-player',
}: {
  note: NoteDetail;
  lines: TranscriptLine[];
  /** Filled in on mount, so the transcript can ask the player to jump. */
  apiRef?: RefObject<NotePlayerApi | null>;
  /** Called when the line being spoken changes, and only then. */
  onCurrentLine?: (lineId: string | undefined) => void;
  testID?: string;
}) {
  const path = audioPathFor(note);
  const [link, setLink] = useState<Link>({ state: 'loading' });
  const [speed, setSpeed] = useState<Speed>(1);
  const [lapsed, setLapsed] = useState(false);
  const [width, setWidth] = useState(0);
  /** Where a finger is on the progress line, while it is down. Null when nobody is dragging. */
  const [dragSeconds, setDragSeconds] = useState<number | null>(null);

  // Created with no source at all, and given one by `replace` below. Handing the hook a URL
  // that changes would leave it to expo-audio to decide what a changed source means; doing it
  // here means renewing a lapsed link is the same code path as loading the first one, and the
  // position can be put back afterwards.
  const player = useAudioPlayer(null, { updateInterval: UPDATE_INTERVAL });
  const status = useAudioPlayerStatus(player);

  const duration = Number.isFinite(status.duration) && status.duration > 0 ? status.duration : 0;
  const position = dragSeconds ?? status.currentTime ?? 0;

  /** Asks for a fresh address. Gives back the address, or nothing if the database refused. */
  const freshLink = useCallback(async (): Promise<string | undefined> => {
    if (!path) return undefined;
    try {
      return await signAudioLink(path);
    } catch {
      return undefined;
    }
  }, [path]);

  // The first address, when the screen opens.
  useEffect(() => {
    if (!path) return;
    let alive = true;
    setLink({ state: 'loading' });
    void freshLink().then((url) => {
      if (!alive) return;
      if (!url) {
        setLink({ state: 'failed' });
        return;
      }
      player.replace(url);
      setLink({ state: 'ready', url });
    });
    return () => {
      alive = false;
    };
    // `player` is stable for the life of the component; listing it would re-sign on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, freshLink]);

  // RENEWAL. Two minutes before the address lapses, ask for another one, put the player back
  // where it was, and carry on if it was playing. Without this, listening to anything longer
  // than ten minutes stops dead part way through.
  const playingRef = useRef(false);
  playingRef.current = status.playing;
  useEffect(() => {
    if (link.state !== 'ready') return;
    const timer = setTimeout(() => {
      void (async () => {
        const url = await freshLink();
        if (!url) return;
        const at = player.currentTime;
        const wasPlaying = playingRef.current;
        player.replace(url);
        try {
          await player.seekTo(at);
        } catch {
          setLapsed(true);
          return;
        }
        if (wasPlaying) player.play();
        setLink({ state: 'ready', url });
      })();
    }, RENEW_AFTER_MS);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [link.state, link.state === 'ready' ? link.url : '', freshLink]);

  // Tell the note which line is being spoken, and only when it changes. The player reports
  // four times a second; the transcript must not be redrawn four times a second.
  //
  // NOTHING IS REPORTED UNTIL SOMETHING HAS BEEN PLAYED. A player sitting at zero is sitting
  // on the first line of the transcript, so without this the bar would light line one the
  // moment the note opened -- and worse, it would steal the highlight from a search result or
  // a chat citation that had just opened the note at line forty.
  const started = useRef(false);
  if (status.playing) started.current = true;
  const lastLine = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!onCurrentLine) return;
    const id = started.current ? lineAtMs(lines, Math.round(position * 1000)) : undefined;
    if (id === lastLine.current) return;
    lastLine.current = id;
    onCurrentLine(id);
  }, [position, lines, onCurrentLine]);

  /** Moves to a moment and plays from it. Everything that jumps goes through here. */
  const goTo = useCallback(
    (seconds: number, thenPlay: boolean) => {
      setLapsed(false);
      started.current = true;
      void player
        .seekTo(clamp(seconds, duration))
        .then(() => {
          if (thenPlay) player.play();
        })
        .catch(() => setLapsed(true));
    },
    [player, duration],
  );

  // What the transcript calls when somebody taps a line.
  useEffect(() => {
    if (!apiRef) return;
    apiRef.current = { seekToMs: (ms: number) => goTo(ms / 1000, true) };
    return () => {
      apiRef.current = null;
    };
  }, [apiRef, goTo]);

  if (!path) return null;

  const video = isVideoFile(note);
  const ready = link.state === 'ready';
  const played = duration > 0 ? Math.min(position / duration, 1) : 0;

  /** Turns a finger's x position on the line into a moment in the recording. */
  const secondsAtX = (x: number) => (width > 0 && duration > 0 ? clamp((x / width) * duration, duration) : 0);

  return (
    <View
      testID={testID}
      accessibilityLabel="Recording"
      style={{
        borderTopWidth: 1,
        borderTopColor: Colors.glassBorder,
        backgroundColor: Colors.backgroundElement,
        paddingHorizontal: Spacing.three,
        paddingTop: Spacing.two,
        paddingBottom: Spacing.two,
        gap: Spacing.two,
      }}>
      {/* THE PROGRESS LINE. Tapping it jumps; dragging scrubs. It is a `View` with the touch
          responders rather than a gesture handler, because the responder system is the one
          thing that behaves identically in a browser and on a phone, and this control exists
          in both. */}
      <View
        testID={`${testID}-progress`}
        accessibilityRole="adjustable"
        accessibilityLabel="Position in the recording"
        accessibilityValue={{ min: 0, max: Math.round(duration), now: Math.round(position) }}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
        onAccessibilityAction={(e) => {
          if (e.nativeEvent.actionName === 'increment') goTo(position + SKIP_SECONDS, status.playing);
          if (e.nativeEvent.actionName === 'decrement') goTo(position - SKIP_SECONDS, status.playing);
        }}
        onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
        onStartShouldSetResponder={() => ready && duration > 0}
        onMoveShouldSetResponder={() => ready && duration > 0}
        onResponderGrant={(e) => setDragSeconds(secondsAtX(e.nativeEvent.locationX))}
        onResponderMove={(e) => setDragSeconds(secondsAtX(e.nativeEvent.locationX))}
        onResponderRelease={(e) => {
          const to = secondsAtX(e.nativeEvent.locationX);
          setDragSeconds(null);
          goTo(to, status.playing);
        }}
        onResponderTerminate={() => setDragSeconds(null)}
        // A 3pt line is not a 44pt target, so the touchable area is padded out around it
        // rather than the line being drawn fat.
        style={{ paddingVertical: Spacing.two, justifyContent: 'center' }}>
        <View style={{ height: 3, borderRadius: Radius.pill, backgroundColor: Colors.glassBorder }}>
          <View
            testID={`${testID}-played`}
            style={{
              width: `${played * 100}%`,
              height: 3,
              borderRadius: Radius.pill,
              backgroundColor: Colors.brand,
            }}
          />
        </View>
      </View>

      <View style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.two }}>
        <Round
          testID={`${testID}-back`}
          glyph="↺"
          caption="15"
          label={`Back ${SKIP_SECONDS} seconds`}
          enabled={ready}
          onPress={() => goTo(position - SKIP_SECONDS, status.playing)}
        />
        <Round
          testID={`${testID}-play`}
          glyph={status.playing ? '❚❚' : '▶'}
          label={status.playing ? 'Pause' : 'Play'}
          enabled={ready}
          filled
          onPress={() => {
            setLapsed(false);
            if (status.playing) player.pause();
            else player.play();
          }}
        />
        <Round
          testID={`${testID}-forward`}
          glyph="↻"
          caption="15"
          label={`Forward ${SKIP_SECONDS} seconds`}
          enabled={ready}
          onPress={() => goTo(position + SKIP_SECONDS, status.playing)}
        />

        <View style={{ flex: 1, alignItems: 'center' }}>
          <Body small color="textSecondary" testID={`${testID}-time`}>
            {/* An em dash rather than 0:00 for a length nothing knows yet: a recording that
                has not loaded has no end, and showing 0:00 says it is empty. */}
            {clock(position)} / {duration > 0 ? clock(duration) : '—'}
          </Body>
        </View>

        <Pressable
          testID={`${testID}-speed`}
          accessibilityRole="button"
          accessibilityLabel={`Playing speed: ${speed} times. Press to change.`}
          disabled={!ready}
          onPress={() => {
            const next = nextSpeed(speed);
            setSpeed(next);
            player.setPlaybackRate(next);
          }}
          style={{
            minHeight: MinTouchTarget,
            minWidth: MinTouchTarget,
            paddingHorizontal: Spacing.two,
            justifyContent: 'center',
            alignItems: 'center',
            borderRadius: Radius.pill,
            borderWidth: 1,
            borderColor: Colors.glassBorder,
            opacity: ready ? 1 : 0.5,
          }}>
          <Body small color="textSecondary" weight="medium">
            {speed}×
          </Body>
        </Pressable>
      </View>

      {link.state === 'failed' ? (
        <Body small color="danger" accessibilityRole="alert">
          {MESSAGES.cannotPlay}
        </Body>
      ) : lapsed ? (
        <Body small color="danger" accessibilityRole="alert">
          {MESSAGES.linkTimedOut}
        </Body>
      ) : video ? (
        <Body small color="textSecondary">
          {MESSAGES.soundOnly}
        </Body>
      ) : null}
    </View>
  );
}

/** One round control in the bar. The glyph is decoration; the label is what is announced. */
function Round({
  glyph,
  caption,
  label,
  onPress,
  enabled,
  filled,
  testID,
}: {
  glyph: string;
  /** The small number under a skip arrow. Nothing for play and pause. */
  caption?: string;
  label: string;
  onPress: () => void;
  enabled: boolean;
  filled?: boolean;
  testID: string;
}) {
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={!enabled}
      onPress={onPress}
      style={{
        width: MinTouchTarget,
        height: MinTouchTarget,
        borderRadius: Radius.pill,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: filled ? Colors.brand : 'transparent',
        borderWidth: filled ? 0 : 1,
        borderColor: Colors.glassBorder,
        opacity: enabled ? 1 : 0.5,
      }}>
      <Body
        small={!filled}
        weight="medium"
        style={{ color: filled ? Colors.heading : Colors.text, lineHeight: filled ? 20 : 16 }}>
        {glyph}
      </Body>
      {caption ? (
        <Body style={{ color: Colors.textSecondary, fontSize: 9, lineHeight: 10 }}>{caption}</Body>
      ) : null}
    </Pressable>
  );
}
