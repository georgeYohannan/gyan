/**
 * The level meter: the one part of the recording screen that is an instrument rather than a form.
 */
import { render, screen } from '@testing-library/react-native';

import { LevelMeter, litSegments, RecordingTime } from '@/components/notes/level-meter';
import { Colors } from '@/constants/theme';

describe('how many segments light up', () => {
  test('silence lights none', () => {
    expect(litSegments(0)).toBe(0);
  });

  test('full scale lights all sixteen', () => {
    expect(litSegments(1)).toBe(16);
  });

  test('ORDINARY SPEECH LIGHTS SEVERAL, not one', () => {
    // The reason the scale is squashed. A voice sits around 0.05 of full scale, which on a
    // straight scale would light one segment out of sixteen and look like almost nothing was
    // arriving -- on the one screen whose job is showing that sound IS arriving.
    expect(litSegments(0.05)).toBeGreaterThanOrEqual(3);
  });

  test('it never goes outside the ladder, whatever it is handed', () => {
    for (const silly of [-1, 2, 100, Number.NaN]) {
      const lit = litSegments(silly);
      expect(lit).toBeGreaterThanOrEqual(0);
      expect(lit).toBeLessThanOrEqual(16);
    }
  });

  test('louder always lights at least as many as quieter', () => {
    let last = -1;
    for (let level = 0; level <= 1; level += 0.05) {
      const lit = litSegments(level);
      expect(lit).toBeGreaterThanOrEqual(last);
      last = lit;
    }
  });
});

describe('what it tells somebody who cannot see it', () => {
  test('a screen reader is told whether sound is arriving, not a number', async () => {
    await render(<LevelMeter label="The meeting" level={0.3} heard testID="m" />);
    expect(screen.getByLabelText('The meeting: sound is arriving')).toBeTruthy();
  });

  test('and when nothing has been heard, it says that instead', async () => {
    await render(<LevelMeter label="The meeting" level={0} heard={false} testID="m" />);
    expect(screen.getByLabelText('The meeting: nothing heard yet')).toBeTruthy();
  });

  test('"Heard" appears only once something has been', async () => {
    const { rerender } = await render(<LevelMeter label="You" level={0} heard={false} testID="m" />);
    expect(screen.queryByText('Heard')).toBeNull();
    await rerender(<LevelMeter label="You" level={0} heard testID="m" />);
    // Sticky on purpose: a meeting has pauses in it, and "heard" is a thing that has happened.
    expect(screen.getByText('Heard')).toBeTruthy();
  });
});

describe('the elapsed time', () => {
  test('is shown as given, and is the biggest thing on the screen', async () => {
    await render(<RecordingTime label="2:41" testID="timer" />);
    const shown = screen.getByTestId('timer');
    expect(shown).toBeTruthy();
    // Flattened, because a React Native style prop is an array of layers.
    const style = Object.assign({}, ...[shown.props.style].flat(2).filter(Boolean));
    // The display size, in the HEADING face. A resized body font would be IBM Plex Sans at
    // regular weight, which is the mistake this assertion exists to catch.
    expect(style.fontSize).toBe(40);
    expect(style.fontFamily).toContain('SchibstedGrotesk');
  });

  test('and it is a heading to a screen reader, not a loose number', async () => {
    await render(<RecordingTime label="2:41" testID="timer" />);
    expect(screen.getByTestId('timer').props.accessibilityRole).toBe('header');
  });

  /**
   * ORANGE MEANS ONE THING ON THIS SCREEN: recording is happening now. A filled dot over a
   * paused recording says that when it is not true -- the same overstatement the screen's notice
   * was changed to stop making, in the one piece of recording vocabulary everybody reads without
   * being taught it.
   */
  test('the dot is filled while recording', async () => {
    await render(<RecordingTime label="2:41" testID="timer" />);
    const dot = screen.getByTestId('timer-dot');
    const style = Object.assign({}, ...[dot.props.style].flat(2).filter(Boolean));
    expect(style.backgroundColor).toBe(Colors.record);
    expect(style.borderWidth).toBe(0);
  });

  test('and hollow while paused, because nothing is being taken in', async () => {
    await render(<RecordingTime label="2:41" paused testID="timer" />);
    const dot = screen.getByTestId('timer-dot');
    const style = Object.assign({}, ...[dot.props.style].flat(2).filter(Boolean));
    expect(style.backgroundColor).toBe('transparent');
    expect(style.borderWidth).toBe(2);
    // The same circle, still there. Taking it away would shuffle the time sideways on every
    // pause, which is movement on a screen whose whole point is that nothing moves.
    expect(style.width).toBe(12);
    expect(style.height).toBe(12);
  });
});
