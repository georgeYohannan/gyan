import { useEffect, useState } from 'react';
import { ActivityIndicator, Text } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';

import { Pressable, type PressableProps } from '@/components/ui/pressable';
import { Colors, FontFamily, MinTouchTarget, Radius, Spacing } from '@/constants/theme';
import { useMotion } from '@/hooks/use-motion';

export type ButtonVariant = 'primary' | 'secondary' | 'record';

type ButtonProps = Omit<PressableProps, 'children' | 'style'> & {
  label: string;
  variant?: ButtonVariant;
  loading?: boolean;
  /** Show the pressed look without touching it. Used on the /design page. */
  forcePressed?: boolean;
  /** Primary buttons glow by default. Turn off when a screen already has its one glowing focal point. */
  glow?: boolean;
  /**
   * A disc rather than a pill, for the one control on a screen that IS the screen.
   *
   * Only Record uses it. A record control has been a circle since tape, and the Record screen
   * exists to press one thing; drawn as a pill it was a button among buttons on a screen with
   * no other buttons. The vernacular of the thing being built is where the shape came from --
   * the same argument `level-meter.tsx` makes for drawing a meter as a ladder and not a bar.
   *
   * It is still a pill in the sense the design rules mean: 999px radius, with equal sides.
   */
  round?: boolean;
};

const look = {
  primary: { bg: Colors.brand, border: Colors.brand, text: Colors.heading },
  secondary: { bg: Colors.glass, border: Colors.glassBorder, text: Colors.heading },
  record: { bg: Colors.record, border: Colors.record, text: Colors.onRecord },
} as const;

/**
 * A button that cannot be pressed stops looking like one, whatever it normally looks like.
 *
 * Fading a blue button leaves a washed out blue button with a label nobody can read: it looks
 * broken rather than unavailable, and the words drop under the contrast we promise. So a button
 * that is off goes quiet instead, with a label that can still be read.
 */
const OFF = { bg: Colors.glass, border: Colors.glassBorder, text: Colors.textSecondary } as const;

/** How wide the disc is, which is also how tall. Comfortably past the 44pt floor. */
const ROUND_SIZE = 128;

/** Pill button. Primary glows blue, secondary is glass, record is orange. */
export function Button({ label, variant = 'primary', loading, disabled, forcePressed, glow: glowProp = true, round, onPress, ...rest }: ButtonProps) {
  const { ui } = useMotion();
  const [pressedIn, setPressedIn] = useState(false);
  const pressed = forcePressed || pressedIn;
  const off = disabled || loading;
  const v = off ? OFF : look[variant];
  // The round one glows too: it is always the one thing its screen is for, which is the test
  // the rules set for a glow -- not the colour of the button underneath it.
  const glow = (variant === 'primary' || !!round) && glowProp && !off;

  const scale = useSharedValue(1);
  const shrink = pressed && !off;
  useEffect(() => {
    scale.set(withTiming(shrink ? 0.97 : 1, ui));
  }, [shrink, ui, scale]);
  const animated = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!off, busy: !!loading }}
      disabled={off}
      onPress={onPress}
      onPressIn={() => setPressedIn(true)}
      onPressOut={() => setPressedIn(false)}
      {...rest}>
      <Animated.View
        style={[
          {
            minHeight: MinTouchTarget,
            minWidth: MinTouchTarget,
            paddingHorizontal: round ? 0 : Spacing.four,
            ...(round ? { width: ROUND_SIZE, height: ROUND_SIZE } : null),
            borderRadius: Radius.pill,
            borderWidth: 1,
            borderColor: v.border,
            backgroundColor: v.bg,
            alignItems: 'center',
            justifyContent: 'center',
            flexDirection: 'row',
            gap: Spacing.two,
            opacity: pressed && !off ? 0.85 : 1,
          },
          glow && {
            boxShadow: `0 0 ${pressed ? 32 : 24}px ${Colors.glow}`,
          },
          animated,
        ]}>
        {loading ? <ActivityIndicator color={v.text} /> : null}
        <Text style={{ color: v.text, fontFamily: FontFamily.bodySemiBold, fontSize: round ? 18 : 16 }}>
          {label}
        </Text>
      </Animated.View>
    </Pressable>
  );
}
