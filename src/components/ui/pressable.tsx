import { useState } from 'react';
import { Pressable as ReactNativePressable, type PressableProps } from 'react-native';

export type { PressableProps };

/**
 * `Pressable`, with the press state worked out here instead of inside React Native.
 *
 * THE BUG THIS EXISTS FOR, found on 2026-12-14 on the founder's own phone, the first day Gyan
 * ever ran on one. Settings looked wrong: the `›` on each row sat on its own line at the far
 * left instead of on the right, and the rows had lost their left padding. Measuring the
 * screenshot said the whole row had lost `flexDirection: 'row'` and `paddingHorizontal` --
 * every style it had -- while the hairline divider beside it, a plain `View`, was exactly right.
 *
 * The cause is NativeWind. Its JSX runtime swaps React Native's `Pressable` for its own
 * (`react-native-css-interop/dist/runtime/components.js` calls `cssInterop(Pressable, ...)`),
 * and that replacement understands a style written as an OBJECT or a LIST but silently throws
 * away one written as a FUNCTION. Rendered the way a phone renders it, this:
 *
 *     <Pressable style={({ pressed }) => ({ flexDirection: 'row', padding: 16 })} />
 *
 * arrives at the native view as `{}`. Nothing is logged and nothing throws. The function form
 * is the only way React Native offers to style a control differently while a finger is on it,
 * so sixteen controls across the app were affected.
 *
 * WHY NO TEST CAUGHT IT, which matters more than the bug. NativeWind skips the swap entirely
 * when it thinks it is in a test -- one line in its own `wrap-jsx.js`:
 *
 *     if (process.env.NODE_ENV !== "test") require("./components");
 *
 * So all 2,615 unit tests saw the correct style and a phone did not, and the browser scripts
 * could not see it either, because react-native-web handles the function itself and the web
 * app was always right. `__tests__/pressable-test.tsx` closes that hole by turning the swap
 * ON, which is the only way to test what a phone actually does.
 *
 * WHAT THIS DOES ABOUT IT. It hands the function a `pressed` flag of its own and passes an
 * ordinary object down, which the swap understands. The timing is React Native's own: its
 * `Pressable` sets its internal flag inside the same `onPressIn` and `onPressOut` handlers it
 * then calls ours from, so the flag flips at the same instant it always did. Like React Native
 * (`shouldUpdatePressed` in its Pressable.js), it only re-renders for a caller who asked for
 * the flag, so a control with a plain object style costs nothing.
 *
 * The other way to fix this -- `cssInterop={false}`, an escape hatch in NativeWind's own
 * `wrap-jsx.js` -- was tried and works, but it leans on a prop that is deleted by mutating the
 * props object before React sees it. With the React Compiler turned on (app.json
 * `experiments.reactCompiler`) that object can be reused between renders, and a mutation that
 * has already happened does not happen again. This way depends on nothing but React Native.
 *
 * EVERY Pressable in the app comes from here, not from react-native, including the ones with
 * plain object styles that are not affected today. A rule with an exception in it is a rule
 * somebody has to remember, and the whole point of this file is that the next person cannot
 * walk into the same hole. `__tests__/pressable-test.tsx` fails the build if one slips through.
 *
 * Delete this file when NativeWind 5 lands and the swap handles a function style, not before.
 */
export function Pressable({
  style,
  children,
  onPressIn,
  onPressOut,
  onHoverIn,
  onHoverOut,
  ...rest
}: PressableProps) {
  const [pressed, setPressed] = useState(false);
  // `hovered` is the other half of what React Native hands a style function. It only ever
  // becomes true where there is a pointer -- the web app and a tablet with a trackpad -- but
  // it is passed on every platform, because leaving it out would make the flag a lie rather
  // than merely always false.
  const [hovered, setHovered] = useState(false);

  // Only a caller who asked for the flags pays for them. This is what React Native itself
  // does, in the `shouldUpdatePressed` line of its own Pressable.
  const wantsState = typeof style === 'function' || typeof children === 'function';

  return (
    <ReactNativePressable
      {...rest}
      onPressIn={(event) => {
        if (wantsState) setPressed(true);
        onPressIn?.(event);
      }}
      onPressOut={(event) => {
        if (wantsState) setPressed(false);
        onPressOut?.(event);
      }}
      onHoverIn={(event) => {
        if (wantsState) setHovered(true);
        onHoverIn?.(event);
      }}
      onHoverOut={(event) => {
        if (wantsState) setHovered(false);
        onHoverOut?.(event);
      }}
      style={typeof style === 'function' ? style({ pressed, hovered }) : style}>
      {typeof children === 'function' ? children({ pressed, hovered }) : children}
    </ReactNativePressable>
  );
}
