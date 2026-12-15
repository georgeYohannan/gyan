import { View } from 'react-native';

import { Body } from '@/components/ui/body';
import { Heading } from '@/components/ui/heading';
import { Colors, Radius, Spacing } from '@/constants/theme';

/**
 * A level meter for one source of sound: a ladder of segments that light up with how loud it is.
 *
 * WHY SEGMENTS AND NOT A BAR. A smooth bar is a progress bar, and this is not progress -- it is a
 * live reading that jumps about several times a second. Read as a bar it looks broken; read as the
 * ladder on a mixing desk it looks like what it is. The vernacular of the thing being built is
 * where the shape came from.
 *
 * WHAT IT IS ACTUALLY FOR, which is not decoration. Before a recording starts, Gyan has to know
 * that sound is really arriving from BOTH the meeting tab and the microphone, because the
 * commonest way this feature fails is a tab shared without its audio, and the second commonest is
 * a muted call. The meter is how a person sees which of the two is silent, and the tick is the
 * answer to the only question being asked: has Gyan heard this one yet?
 *
 * THE TICK IS STICKY AND THE LEVEL IS NOT. A meeting has pauses in it and people stop talking, so
 * a live level drops to nothing constantly. "Heard" is a thing that has happened and does not
 * un-happen.
 *
 * Colour carries meaning on this screen and nothing else: blue is sound arriving, green is heard,
 * and orange is kept for the one thing that means recording is happening now.
 */
const SEGMENTS = 16;

/**
 * Loudness is squashed before it is drawn.
 *
 * Speech sits low in a linear scale -- an ordinary voice is around 0.05 of full scale, which would
 * light one segment out of sixteen and look like almost nothing was arriving. A square root opens
 * the quiet end out, which is the end this meter exists to show. It is not a decibel scale and
 * does not pretend to be: it is a picture of "something, a bit, a lot".
 */
export function litSegments(level: number): number {
  // A level that is not a number at all lights nothing. It reaches here when the browser hands
  // back an empty or odd reading, and without this the whole calculation comes out as NaN --
  // which draws as an unlit meter but travels into anything else that reads it. Found by a test
  // that handed it NaN on purpose.
  if (!Number.isFinite(level)) return 0;
  const shaped = Math.sqrt(Math.max(0, Math.min(1, level)));
  return Math.min(SEGMENTS, Math.round(shaped * SEGMENTS));
}

type LevelMeterProps = {
  /** What this source is, in the person's words. */
  label: string;
  /** How loud it is right now, 0 to 1. */
  level: number;
  /** Whether sound has been heard from it at all yet. */
  heard: boolean;
  testID?: string;
};

export function LevelMeter({ label, level, heard, testID }: LevelMeterProps) {
  const lit = litSegments(level);
  return (
    <View
      testID={testID}
      // One label for a screen reader, which cannot see a row of lit squares. It says the thing
      // that matters rather than reading out a number that changes ten times a second.
      accessible
      accessibilityLabel={`${label}: ${heard ? 'sound is arriving' : 'nothing heard yet'}`}
      style={{ gap: Spacing.two }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.three }}>
        <View style={{ flex: 1 }}>
          <Body small>{label}</Body>
        </View>
        {heard ? (
          <Body small color="success" testID={testID ? `${testID}-heard` : undefined}>
            Heard
          </Body>
        ) : null}
      </View>
      <View style={{ flexDirection: 'row', gap: 3 }}>
        {Array.from({ length: SEGMENTS }, (_, i) => (
          <View
            key={i}
            style={{
              flex: 1,
              height: 10,
              borderRadius: 2,
              backgroundColor: i < lit ? Colors.brand : Colors.skeleton,
            }}
          />
        ))}
      </View>
    </View>
  );
}

/**
 * The elapsed time of a recording, and a dot saying it is live.
 *
 * The time is the largest thing on the screen while recording, because it is the only number
 * anybody in a call glances at. Everything else on the screen stands down to let it be that.
 *
 * THE DOT IS FILLED ONLY WHILE SOUND IS REALLY BEING TAKEN IN. Orange on this screen means one
 * thing -- recording is happening now -- and a filled orange dot over a paused recording says
 * that when it is not true. It is the same overstatement the screen's notice was changed to stop
 * making on 2026-12-14, in a smaller place: a red or orange dot is the one piece of recording
 * vocabulary everybody already reads without being taught it, which is exactly why it must not
 * lie. Paused draws the same circle hollow, in the quiet grey, so the shape stays put and only
 * the claim goes away.
 */
export function RecordingTime({
  label,
  paused,
  testID,
}: {
  label: string;
  /** Hollows the dot out. A paused recording is not taking any sound in. */
  paused?: boolean;
  testID?: string;
}) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.three }}>
      <View
        testID={testID ? `${testID}-dot` : undefined}
        style={{
          width: 12,
          height: 12,
          borderRadius: Radius.pill,
          // Hollow, not merely a different colour, and not gone. Gone would move the time
          // sideways every time somebody pauses; a grey disc still reads as a lit indicator at
          // a glance. A ring reads as the off state of the thing beside it.
          backgroundColor: paused ? 'transparent' : Colors.record,
          borderWidth: paused ? 2 : 0,
          borderColor: Colors.textSecondary,
        }}
      />
      {/* Heading, not a resized Body.
          Two reasons, and the second is a trap this project has already fallen into. The right
          one: the elapsed time IS the largest thing on the screen while recording, which is what
          `display` means. The trap: setting a size on Body leaves the words in IBM Plex Sans at
          regular weight, and ten places in the app once asked a regular font for bold and were
          not bold on any phone (docs/progress.md, 2026-11-24). Asking for a heading gets
          Schibsted Grotesk because that is what a heading is. */}
      <Heading display testID={testID}>
        {label}
      </Heading>
    </View>
  );
}
