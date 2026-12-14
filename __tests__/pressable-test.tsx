/**
 * The styles on a tappable control, tested the way a PHONE renders them.
 *
 * WHY THIS FILE IS DIFFERENT FROM EVERY OTHER TEST HERE. NativeWind swaps React Native's
 * `Pressable` for its own, and its own throws away a style written as a function. But it skips
 * that swap when it believes it is in a test -- one line in its `wrap-jsx.js`:
 *
 *     if (process.env.NODE_ENV !== "test") require("./components");
 *
 * So the whole suite was testing a component the founder's phone never runs. On 2026-12-14,
 * the first day Gyan ran on a real phone, every Settings row had lost its layout and 2,615
 * passing tests had nothing to say about it.
 *
 * Setting NODE_ENV below turns the swap ON, which is the only way to see from here what a
 * phone actually does. Jest gives each test file its own module registry, so this affects
 * nothing else. Everything in this file would have passed before the fix EXCEPT the
 * assertions, which is the point.
 */
process.env.NODE_ENV = 'production';

import { act, fireEvent, render } from '@testing-library/react-native';
import { readdirSync, readFileSync, statSync } from 'fs';
import { join } from 'path';
import { Pressable as ReactNativePressable } from 'react-native';

import { HelpButton } from '@/components/help/help-button';
import { Pressable } from '@/components/ui/pressable';
import { MinTouchTarget, Spacing } from '@/constants/theme';
import { NavRow } from '@/components/ui/nav-row';

/** The style a control ends up with, however many layers it arrived in. */
function styleOf(element: { props: { style?: unknown } }): Record<string, unknown> {
  const raw = element.props.style;
  const flat: Record<string, unknown> = {};
  const add = (s: unknown) => {
    if (Array.isArray(s)) s.forEach(add);
    else if (s && typeof s === 'object') Object.assign(flat, s);
  };
  add(raw);
  return flat;
}

describe('a style written as a function reaches the phone', () => {
  test('ours keeps every property', async () => {
    const r = await render(
      <Pressable
        testID="ours"
        style={({ pressed }) => ({
          flexDirection: 'row',
          paddingHorizontal: 16,
          opacity: pressed ? 0.5 : 1,
        })}
      />,
    );
    expect(styleOf(r.getByTestId('ours'))).toEqual({
      flexDirection: 'row',
      paddingHorizontal: 16,
      opacity: 1,
    });
  });

  /**
   * THE BUG ITSELF, written down so it cannot come back quietly.
   *
   * This is React Native's own Pressable, which is what every screen used until 2026-12-14.
   * On a phone its style arrives EMPTY. If this test ever fails, NativeWind has fixed the
   * swap -- which is the one signal that `src/components/ui/pressable.tsx` can be deleted and
   * every file can import Pressable from react-native again. Read that file's comment first.
   */
  test("react-native's own still loses it, so the wrapper is still needed", async () => {
    const r = await render(
      <ReactNativePressable
        testID="theirs"
        style={() => ({ flexDirection: 'row', paddingHorizontal: 16 })}
      />,
    );
    expect(styleOf(r.getByTestId('theirs'))).toEqual({});
  });

  test('a plain object and a list were never affected, and still are not', async () => {
    const r = await render(
      <>
        <Pressable testID="object" style={{ padding: 8 }} />
        <Pressable testID="list" style={[{ padding: 8 }, { gap: 4 }]} />
      </>,
    );
    expect(styleOf(r.getByTestId('object'))).toEqual({ padding: 8 });
    expect(styleOf(r.getByTestId('list'))).toEqual({ padding: 8, gap: 4 });
  });

  /**
   * The escape hatch this fix deliberately did NOT use works by deleting a prop from the props
   * object before React sees it. The React Compiler is on in this project and can hand back
   * the same props object on a later render, and a deletion that already happened does not
   * happen twice. Nothing here relies on that, so a second render must look like the first.
   */
  test('and it survives a re-render, not only the first one', async () => {
    const style = ({ pressed }: { pressed: boolean }) => ({
      flexDirection: 'row' as const,
      opacity: pressed ? 0.5 : 1,
    });
    const r = await render(<Pressable testID="again" style={style} accessibilityLabel="one" />);
    await r.rerender(<Pressable testID="again" style={style} accessibilityLabel="two" />);
    expect(styleOf(r.getByTestId('again')).flexDirection).toBe('row');
  });
});

describe('the pressed flag still does its job', () => {
  test('it changes while a finger is down and changes back', async () => {
    const r = await render(
      <Pressable testID="press" style={({ pressed }) => ({ opacity: pressed ? 0.5 : 1 })} />,
    );
    expect(styleOf(r.getByTestId('press')).opacity).toBe(1);

    await act(async () => fireEvent(r.getByTestId('press'), 'pressIn'));
    expect(styleOf(r.getByTestId('press')).opacity).toBe(0.5);

    await act(async () => fireEvent(r.getByTestId('press'), 'pressOut'));
    expect(styleOf(r.getByTestId('press')).opacity).toBe(1);
  });

  test("a caller's own onPressIn and onPressOut are still called", async () => {
    const seen: string[] = [];
    const r = await render(
      <Pressable
        testID="both"
        style={({ pressed }) => ({ opacity: pressed ? 0.5 : 1 })}
        onPressIn={() => seen.push('in')}
        onPressOut={() => seen.push('out')}
      />,
    );
    await act(async () => fireEvent(r.getByTestId('both'), 'pressIn'));
    await act(async () => fireEvent(r.getByTestId('both'), 'pressOut'));
    expect(seen).toEqual(['in', 'out']);
  });
});

/**
 * The two controls the founder photographed on 2026-12-14. These assert the exact properties
 * that were missing from the screenshot, so the report and the test say the same thing.
 */
describe('the screens that were wrong on the phone', () => {
  test('a Settings row lies left to right, with its padding', async () => {
    const r = await render(
      <NavRow testID="row" title="Profile" summary="George. English." href="/settings/profile" />,
    );
    const style = styleOf(r.getByTestId('row'));
    // Without these two the `›` drops onto its own line at the far left, which is what the
    // phone showed.
    expect(style.flexDirection).toBe('row');
    expect(style.paddingHorizontal).toBe(Spacing.three);
    expect(style.alignItems).toBe('center');
    expect(style.minHeight).toBe(MinTouchTarget);
  });

  test('the round help button is round, and big enough to tap', async () => {
    const r = await render(<HelpButton helpId="settings" />);
    const style = styleOf(r.getByTestId('help-button-settings'));
    expect(style.width).toBe(MinTouchTarget);
    expect(style.height).toBe(MinTouchTarget);
    expect(style.borderRadius).toBe(999);
  });
});

/**
 * THE RULE, enforced rather than remembered.
 *
 * A rule with an exception is a rule somebody has to hold in their head, and the next person
 * adding a screen will not have read any of the above. Importing Pressable from react-native
 * is how this bug happens, so nothing in src/ may do it except the one file whose job is to.
 */
describe('nothing imports Pressable straight from react-native', () => {
  const SRC = join(__dirname, '..', 'src');
  const ALLOWED = join('components', 'ui', 'pressable.tsx');

  function walk(dir: string): string[] {
    return readdirSync(dir).flatMap((name) => {
      const full = join(dir, name);
      if (statSync(full).isDirectory()) return walk(full);
      return /\.tsx?$/.test(name) ? [full] : [];
    });
  }

  test('every file uses @/components/ui/pressable instead', () => {
    const offenders = walk(SRC).filter((file) => {
      if (file.endsWith(ALLOWED)) return false;
      return readFileSync(file, 'utf8')
        .split('\n')
        .some((line) => /from 'react-native';?$/.test(line.trim()) && /\bPressable\b/.test(line));
    });
    expect(offenders.map((f) => f.replace(SRC, 'src'))).toEqual([]);
  });

  test('and the one file that is allowed to really does', () => {
    const source = readFileSync(join(SRC, ALLOWED), 'utf8');
    expect(source).toMatch(/from 'react-native'/);
  });
});
