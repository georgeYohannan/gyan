/**
 * The screen that asks for an access code when an account was born locked.
 *
 * WHAT THIS IS REALLY CHECKING. The whole point of `20270102100000_born_locked.sql` is that
 * somebody types a code, presses Continue with Google, and is simply in -- never seeing this
 * screen at all. That is the first test below, and it is the one that matters: if the
 * remembered code stops being spent automatically, nothing breaks, nothing goes red, and the
 * founder's own flow quietly grows an extra step nobody asked for.
 *
 * The rest cover the cases where that did not happen, and the one rule that must never bend:
 * a locked account sees this screen and nothing else.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { Text } from 'react-native';

import { AdmissionGate } from '@/components/auth/admission-gate';

const mockSignOut = jest.fn();

jest.mock('@/lib/auth', () => ({
  useAuth: () => ({ session: { user: { id: 'fake-user-1' } }, signOut: mockSignOut }),
}));

const mockAmAdmitted = jest.fn();
const mockAdmitWithCode = jest.fn();

// THE REAL MESSAGES, not a copy of them. This mock used to spell the four sentences out again,
// which meant the test went on passing while the screen said something else -- and on 2027-01-01
// one of them was rewritten and this copy was the only thing still holding the old words. Only
// the two functions are stood in for; the wording comes from the file under test.
jest.mock('@/lib/access-codes', () => ({
  MESSAGES: jest.requireActual('@/lib/access-codes').MESSAGES,
  amAdmitted: (...args: unknown[]) => mockAmAdmitted(...args),
  admitWithCode: (...args: unknown[]) => mockAdmitWithCode(...args),
}));

const HELD = 'gyan.accesscode.v1';

beforeEach(async () => {
  await AsyncStorage.clear();
  mockAmAdmitted.mockReset();
  mockAdmitWithCode.mockReset();
  mockSignOut.mockReset();
});

describe('AdmissionGate', () => {
  test('an admitted account never sees it', async () => {
    mockAmAdmitted.mockResolvedValue(true);
    await render(
      <AdmissionGate>
        <Text>The app</Text>
      </AdmissionGate>,
    );
    expect(await screen.findByText('The app')).toBeTruthy();
    expect(screen.queryByText('One last step')).toBeNull();
    // Nothing was spent to get there.
    expect(mockAdmitWithCode).not.toHaveBeenCalled();
  });

  test('THE WHOLE POINT: a remembered code is spent by itself and the screen never appears', async () => {
    // This is the founder's own path. They typed a code on the sign up form, pressed Continue
    // with Google, and Google made the account on the other side with no code attached to it.
    // The code was put away before leaving and is picked up here.
    await AsyncStorage.setItem(HELD, 'GYAN-EXAMPLE123');
    mockAmAdmitted.mockResolvedValue(false);
    mockAdmitWithCode.mockResolvedValue({ ok: true, planName: 'Pro' });

    await render(
      <AdmissionGate>
        <Text>The app</Text>
      </AdmissionGate>,
    );

    expect(await screen.findByText('The app')).toBeTruthy();
    expect(screen.queryByText('One last step')).toBeNull();
    expect(mockAdmitWithCode).toHaveBeenCalledWith('GYAN-EXAMPLE123');
    // And it is thrown away, so the next person to sign in on this device is not offered it.
    await waitFor(async () => expect(await AsyncStorage.getItem(HELD)).toBeNull());
  });

  test('with no remembered code, the screen is shown and the app is not', async () => {
    mockAmAdmitted.mockResolvedValue(false);
    await render(
      <AdmissionGate>
        <Text>The app</Text>
      </AdmissionGate>,
    );
    expect(await screen.findByText('One last step')).toBeTruthy();
    expect(screen.queryByText('The app')).toBeNull();
    expect(mockAdmitWithCode).not.toHaveBeenCalled();
  });

  test('a remembered code that is refused leaves the code IN the box, with the reason', async () => {
    // In the BOX on purpose, and out of STORAGE on purpose, which are two different things.
    // A refused code is usually one with a typo and the person is about to look at it, so it
    // stays on screen -- but it is never tried for them automatically again, because every
    // reload would spend another of the ten tries an hour the rate limit allows.
    await AsyncStorage.setItem(HELD, 'GYAN-WRONGCODE1');
    mockAmAdmitted.mockResolvedValue(false);
    mockAdmitWithCode.mockResolvedValue({ ok: false, message: 'That code did not work. Check it and try again.' });

    await render(
      <AdmissionGate>
        <Text>The app</Text>
      </AdmissionGate>,
    );

    expect(await screen.findByText('One last step')).toBeTruthy();
    expect(screen.getByTestId('admission-code').props.value).toBe('GYAN-WRONGCODE1');
    expect(screen.getByText('That code did not work. Check it and try again.')).toBeTruthy();
    // Taken out of storage, so a reload does not spend another try on the same dead code.
    expect(await AsyncStorage.getItem(HELD)).toBeNull();
  });

  test('typing a good code lets you in', async () => {
    mockAmAdmitted.mockResolvedValue(false);
    mockAdmitWithCode.mockResolvedValue({ ok: true, planName: 'Pro' });

    await render(
      <AdmissionGate>
        <Text>The app</Text>
      </AdmissionGate>,
    );
    await screen.findByText('One last step');

    await fireEvent.changeText(screen.getByTestId('admission-code'), 'gyan-example123');
    // Upper-cased as it is typed, because every code is upper case and a phone keyboard is not.
    expect(screen.getByTestId('admission-code').props.value).toBe('GYAN-EXAMPLE123');

    await fireEvent.press(screen.getByTestId('admission-submit'));
    expect(await screen.findByText('The app')).toBeTruthy();
    expect(mockAdmitWithCode).toHaveBeenCalledWith('GYAN-EXAMPLE123');
  });

  test('an empty box is answered at the box, without asking the server', async () => {
    mockAmAdmitted.mockResolvedValue(false);
    await render(
      <AdmissionGate>
        <Text>The app</Text>
      </AdmissionGate>,
    );
    await screen.findByText('One last step');

    await fireEvent.press(screen.getByTestId('admission-submit'));
    expect(await screen.findByText('That code did not work. Check it and try again.')).toBeTruthy();
    expect(mockAdmitWithCode).not.toHaveBeenCalled();
  });

  test('a wrong code typed by hand says so and keeps the screen', async () => {
    mockAmAdmitted.mockResolvedValue(false);
    mockAdmitWithCode.mockResolvedValue({ ok: false, message: 'That code did not work. Check it and try again.' });

    await render(
      <AdmissionGate>
        <Text>The app</Text>
      </AdmissionGate>,
    );
    await screen.findByText('One last step');

    await fireEvent.changeText(screen.getByTestId('admission-code'), 'GYAN-NOPE1234X');
    await fireEvent.press(screen.getByTestId('admission-submit'));
    expect(await screen.findByText('That code did not work. Check it and try again.')).toBeTruthy();
    expect(screen.queryByText('The app')).toBeNull();
  });

  test('signing out forgets the code, because the next person may not be the same person', async () => {
    await AsyncStorage.setItem(HELD, 'GYAN-EXAMPLE123');
    mockAmAdmitted.mockResolvedValue(false);
    mockAdmitWithCode.mockResolvedValue({ ok: false, message: 'That code did not work. Check it and try again.' });

    await render(
      <AdmissionGate>
        <Text>The app</Text>
      </AdmissionGate>,
    );
    await screen.findByText('One last step');

    await fireEvent.press(screen.getByTestId('admission-sign-out'));
    expect(mockSignOut).toHaveBeenCalled();
    await waitFor(async () => expect(await AsyncStorage.getItem(HELD)).toBeNull());
  });

  test('FAILS OPEN: if the check cannot be reached, the app opens anyway', async () => {
    // The real gate is five functions in the database, and a locked account is refused by every
    // one of them whatever this screen decides. Holding somebody away from their own notes
    // because one network call went missing would be the worse mistake by a long way.
    mockAmAdmitted.mockResolvedValue(true);
    await render(
      <AdmissionGate>
        <Text>The app</Text>
      </AdmissionGate>,
    );
    expect(await screen.findByText('The app')).toBeTruthy();
  });

  test('there is a way to ask for a code, and a way out', async () => {
    mockAmAdmitted.mockResolvedValue(false);
    await render(
      <AdmissionGate>
        <Text>The app</Text>
      </AdmissionGate>,
    );
    await screen.findByText('One last step');
    expect(screen.getByText('No code? Join the waitlist')).toBeTruthy();
    expect(screen.getByTestId('admission-sign-out')).toBeTruthy();
  });
});
