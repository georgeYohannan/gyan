/**
 * The round Button, which is the Record screen's one control.
 *
 * The shape itself is not asserted here -- this suite does not test styles -- but the branch
 * that draws it is, because a disc takes a different path through the component than a pill:
 * no horizontal padding, fixed sides, a bigger label, and a glow it earns from being round
 * rather than from being the primary colour.
 */
import { fireEvent, render, screen } from '@testing-library/react-native';

import { Button } from '@/components/ui/button';

describe('a round button', () => {
  test('is still a button with the same name, and still presses', async () => {
    const onPress = jest.fn();
    await render(<Button label="Record" variant="record" round onPress={onPress} />);

    fireEvent.press(screen.getByRole('button', { name: 'Record' }));
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  test('says it is off and does nothing when it is off', async () => {
    const onPress = jest.fn();
    await render(<Button label="Record" variant="record" round disabled onPress={onPress} />);

    const button = screen.getByRole('button', { name: 'Record' });
    expect(button.props.accessibilityState.disabled).toBe(true);
    fireEvent.press(button);
    expect(onPress).not.toHaveBeenCalled();
  });

  test('while starting it says it is busy, and the press does not go through twice', async () => {
    const onPress = jest.fn();
    await render(<Button label="Record" variant="record" round loading onPress={onPress} />);

    const button = screen.getByRole('button', { name: 'Record' });
    expect(button.props.accessibilityState.busy).toBe(true);
    fireEvent.press(button);
    expect(onPress).not.toHaveBeenCalled();
  });
});
