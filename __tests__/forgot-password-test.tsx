import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';

import ForgotPasswordScreen from '@/app/(auth)/forgot-password';

const mockSendResetCode = jest.fn();
const mockSetPasswordWithCode = jest.fn();
jest.mock('@/lib/auth', () => ({
  useAuth: () => ({
    sendResetCode: mockSendResetCode,
    setPasswordWithCode: mockSetPasswordWithCode,
  }),
}));
// Links need a navigator. Tests only need to see the words.
jest.mock('expo-router', () => {
  const { Text } = require('react-native');
  return {
    Link: ({ children }: { children: React.ReactNode }) => <Text>{children}</Text>,
  };
});

beforeEach(() => {
  mockSendResetCode.mockReset();
  mockSetPasswordWithCode.mockReset();
  mockSendResetCode.mockResolvedValue({});
  mockSetPasswordWithCode.mockResolvedValue({});
});

/** Gets to the second stage, which is where most of this screen lives. */
async function getToTheCodeStage(email = 'someone@example.com') {
  await render(<ForgotPasswordScreen />);
  await fireEvent.changeText(screen.getByLabelText('Email'), email);
  await fireEvent.press(screen.getByRole('button', { name: 'Send me a code' }));
  await waitFor(() => expect(screen.getByText('Check your email')).toBeTruthy());
}

describe('Asking for a code', () => {
  test('has a help button and says what it is for', async () => {
    await render(<ForgotPasswordScreen />);
    expect(screen.getByRole('button', { name: 'Help' })).toBeTruthy();
    expect(screen.getByText('Forgot your password?')).toBeTruthy();
    expect(screen.getByText('Type your email and Gyan will send you a code.')).toBeTruthy();
  });

  test('an email that is not an email never reaches the server', async () => {
    await render(<ForgotPasswordScreen />);
    await fireEvent.changeText(screen.getByLabelText('Email'), 'not-an-email');
    await fireEvent.press(screen.getByRole('button', { name: 'Send me a code' }));
    expect(screen.getByText(/Enter your email/)).toBeTruthy();
    expect(mockSendResetCode).not.toHaveBeenCalled();
  });

  test('asks the server once the email looks like one', async () => {
    await getToTheCodeStage('someone@example.com');
    expect(mockSendResetCode).toHaveBeenCalledWith('someone@example.com');
  });

  /**
   * THE POINT OF THIS SCREEN'S WORDING. Supabase answers the same way whether or not an email
   * has an account, so the screen must too. "No account with that email" would hand anybody a
   * way to ask Gyan, one address at a time, who its customers are.
   */
  test('never says whether that email has an account', async () => {
    await getToTheCodeStage('a-stranger@example.com');
    expect(
      screen.getByText('If a-stranger@example.com has a Gyan account, a code is on its way. Check your email.'),
    ).toBeTruthy();
  });

  test('a problem sending shows the sentence and stays put', async () => {
    mockSendResetCode.mockResolvedValue({ error: 'Too many tries. Wait a few minutes, then try again.' });
    await render(<ForgotPasswordScreen />);
    await fireEvent.changeText(screen.getByLabelText('Email'), 'someone@example.com');
    await fireEvent.press(screen.getByRole('button', { name: 'Send me a code' }));
    await waitFor(() => expect(screen.getByText(/Too many tries/)).toBeTruthy());
    // Still on the first stage, because there is no code to type in.
    expect(screen.getByText('Forgot your password?')).toBeTruthy();
    expect(screen.queryByText('Check your email')).toBeNull();
  });
});

describe('Setting the new password', () => {
  test('asks for the code and a password twice', async () => {
    await getToTheCodeStage();
    expect(screen.getByLabelText('The code from your email')).toBeTruthy();
    expect(screen.getByLabelText('New password')).toBeTruthy();
    expect(screen.getByLabelText('New password again')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Set my new password' })).toBeTruthy();
  });

  /**
   * The words must not name a number of digits. How many Supabase sends is a dashboard
   * setting, 6 to 10, so "the 6-digit code" would quietly become wrong the day it changes.
   */
  test('does not promise how many digits the code has', async () => {
    await getToTheCodeStage();
    expect(screen.queryByText(/6-digit/)).toBeNull();
    expect(screen.queryByLabelText('The 6-digit code')).toBeNull();
  });

  test('keeps letters out of the code box', async () => {
    await getToTheCodeStage();
    const box = screen.getByLabelText('The code from your email');
    await fireEvent.changeText(box, '4a8b3c9d2e1f');
    expect(box.props.value).toBe('483921');
  });

  test('a short code never reaches the server', async () => {
    await getToTheCodeStage();
    await fireEvent.changeText(screen.getByLabelText('The code from your email'), '4839');
    await fireEvent.changeText(screen.getByLabelText('New password'), 'a-long-enough-one');
    await fireEvent.changeText(screen.getByLabelText('New password again'), 'a-long-enough-one');
    await fireEvent.press(screen.getByRole('button', { name: 'Set my new password' }));
    expect(screen.getByText('Type the code from your email.')).toBeTruthy();
    expect(mockSetPasswordWithCode).not.toHaveBeenCalled();
  });

  test('a short password never reaches the server', async () => {
    await getToTheCodeStage();
    await fireEvent.changeText(screen.getByLabelText('The code from your email'), '483921');
    await fireEvent.changeText(screen.getByLabelText('New password'), 'short');
    await fireEvent.changeText(screen.getByLabelText('New password again'), 'short');
    await fireEvent.press(screen.getByRole('button', { name: 'Set my new password' }));
    expect(screen.getByText('Use at least 12 characters.')).toBeTruthy();
    expect(mockSetPasswordWithCode).not.toHaveBeenCalled();
  });

  test('two passwords that differ never reach the server', async () => {
    await getToTheCodeStage();
    await fireEvent.changeText(screen.getByLabelText('The code from your email'), '483921');
    await fireEvent.changeText(screen.getByLabelText('New password'), 'a-long-enough-one');
    await fireEvent.changeText(screen.getByLabelText('New password again'), 'a-long-enough-TWO');
    await fireEvent.press(screen.getByRole('button', { name: 'Set my new password' }));
    expect(screen.getByText('Those two passwords are not the same. Check them and try again.')).toBeTruthy();
    expect(mockSetPasswordWithCode).not.toHaveBeenCalled();
  });

  test('sends the email, the code and the password together', async () => {
    await getToTheCodeStage('someone@example.com');
    await fireEvent.changeText(screen.getByLabelText('The code from your email'), '483921');
    await fireEvent.changeText(screen.getByLabelText('New password'), 'a-long-enough-one');
    await fireEvent.changeText(screen.getByLabelText('New password again'), 'a-long-enough-one');
    await fireEvent.press(screen.getByRole('button', { name: 'Set my new password' }));
    await waitFor(() =>
      expect(mockSetPasswordWithCode).toHaveBeenCalledWith('someone@example.com', '483921', 'a-long-enough-one'),
    );
  });

  /**
   * A code that did not work is worth nothing, and reading it off the email again is the next
   * thing anybody does. A twelve-character password they have just chosen is a different
   * matter: making them type it twice again because of one mistyped digit is a punishment.
   */
  test('a refused code is cleared and the passwords are kept', async () => {
    mockSetPasswordWithCode.mockResolvedValue({ error: 'That code did not work. Check it, or ask for a new one.' });
    await getToTheCodeStage();
    await fireEvent.changeText(screen.getByLabelText('The code from your email'), '111111');
    await fireEvent.changeText(screen.getByLabelText('New password'), 'a-long-enough-one');
    await fireEvent.changeText(screen.getByLabelText('New password again'), 'a-long-enough-one');
    await fireEvent.press(screen.getByRole('button', { name: 'Set my new password' }));

    await waitFor(() => expect(screen.getByText(/That code did not work/)).toBeTruthy());
    expect(screen.getByLabelText('The code from your email').props.value).toBe('');
    expect(screen.getByLabelText('New password').props.value).toBe('a-long-enough-one');
    expect(screen.getByLabelText('New password again').props.value).toBe('a-long-enough-one');
  });

  test('Send another code asks again for the same email', async () => {
    await getToTheCodeStage('someone@example.com');
    mockSendResetCode.mockClear();
    await fireEvent.press(screen.getByRole('button', { name: 'Send another code' }));
    await waitFor(() => expect(mockSendResetCode).toHaveBeenCalledWith('someone@example.com'));
    expect(screen.getByText('A new code is on its way to someone@example.com.')).toBeTruthy();
  });

  test('Use a different one goes back and forgets what was typed', async () => {
    await getToTheCodeStage();
    await fireEvent.changeText(screen.getByLabelText('The code from your email'), '483921');
    await fireEvent.press(screen.getByText('Use a different one'));

    await waitFor(() => expect(screen.getByText('Forgot your password?')).toBeTruthy());
    expect(screen.queryByLabelText('The code from your email')).toBeNull();

    // Going forward again must not bring the old code back with it.
    await fireEvent.press(screen.getByRole('button', { name: 'Send me a code' }));
    await waitFor(() => expect(screen.getByText('Check your email')).toBeTruthy());
    expect(screen.getByLabelText('The code from your email').props.value).toBe('');
  });
});
