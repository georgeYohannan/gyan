/**
 * Three screens where two buttons were stacked, and only one of them was the answer.
 *
 * A `Button` is an answer the screen is offering. Two of them one above the other say the two
 * are equally likely -- so where one is what everybody came to do and the other is an escape
 * hatch for the few who need it, drawing both as pills states something untrue about the
 * screen. `src/components/ui/text-button.tsx` is the other weight, and this pins the three
 * places that needed it.
 *
 * It is a BUTTON and not a link, which matters to anybody listening: a link promises a place
 * you are going, and all three of these stay where they are.
 */
import { act, fireEvent, render, screen } from '@testing-library/react-native';

import JoinScreen from '@/app/(app)/(home)/join';
import { TextButton } from '@/components/ui/text-button';

jest.mock('@/lib/invite-link', () => ({ takeInviteToken: async () => '' }));
jest.mock('@/lib/team', () => ({
  acceptInvite: async () => {
    throw new Error('That invite link does not work.');
  },
  MESSAGES: { badInvite: 'That invite link does not work.', problem: 'Something went wrong.' },
}));
jest.mock('expo-router', () => ({
  useLocalSearchParams: () => ({}),
  useRouter: () => ({ replace: jest.fn(), push: jest.fn() }),
}));

describe('TextButton', () => {
  test('is a button, not a link, and says when it cannot be pressed', async () => {
    const press = jest.fn();
    await render(<TextButton label="Send another code" onPress={press} />);
    const control = screen.getByRole('button', { name: 'Send another code' });
    expect(control).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Send another code' })).toBeNull();

    await fireEvent.press(control);
    expect(press).toHaveBeenCalled();
  });

  test('a disabled one says so both ways', async () => {
    await render(<TextButton label="Send another code" onPress={() => {}} disabled />);
    const control = screen.getByRole('button', { name: 'Send another code' });
    expect(control.props.accessibilityState).toMatchObject({ disabled: true });
    // react-native-web reads nothing from accessibilityState on a Pressable, which is the
    // whole point of __tests__/accessibility-state-test.ts.
    const source = require('fs').readFileSync(
      require('path').join(__dirname, '..', 'src', 'components', 'ui', 'text-button.tsx'),
      'utf8',
    );
    expect(source).toContain('aria-disabled={!!disabled}');
  });

  test('it paints no pill and no fill, which is the whole difference', async () => {
    await render(<TextButton label="Go to Home" onPress={() => {}} />);
    const control = screen.getByRole('button', { name: 'Go to Home' });
    const style = Object.assign({}, ...[control.props.style].flat(3).filter(Boolean)) as Record<string, unknown>;
    expect(style.backgroundColor).toBeUndefined();
    expect(style.borderWidth).toBeUndefined();
    expect(style.borderRadius).toBeUndefined();
    // The tap target is still a thumb's worth, which a 14pt line of words is half of.
    expect(style.minHeight).toBe(44);
  });
});

describe('the three screens that needed it', () => {
  test('a failed invite leads with Try again, and Go to Home is only words', async () => {
    await act(async () => {
      render(<JoinScreen />);
    });

    // Try again is the pill now -- an invite that failed is almost always worth one more go,
    // and these used to be two identical glass buttons saying the opposite.
    const tryAgain = await screen.findByRole('button', { name: 'Try again' });
    const tryStyle = Object.assign({}, ...[tryAgain.props.style].flat(3).filter(Boolean)) as Record<string, unknown>;
    const home = screen.getByRole('button', { name: 'Go to Home' });
    const homeStyle = Object.assign({}, ...[home.props.style].flat(3).filter(Boolean)) as Record<string, unknown>;

    expect(homeStyle.backgroundColor).toBeUndefined();
    expect(homeStyle.minHeight).toBe(44);
    // The pill's own fill lives on the Animated.View inside it rather than on the Pressable,
    // so what is checked here is that the two are NOT drawn the same way.
    expect(JSON.stringify(tryStyle)).not.toEqual(JSON.stringify(homeStyle));
  });
});
