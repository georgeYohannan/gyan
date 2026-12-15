import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';

import LogInScreen from '@/app/(auth)/log-in';
import SignUpScreen from '@/app/(auth)/sign-up';

const mockSignUp = jest.fn();
const mockSignIn = jest.fn();
jest.mock('@/lib/auth', () => ({
  useAuth: () => ({ signUp: mockSignUp, signIn: mockSignIn }),
}));
// Links need a navigator. Tests only need to see the words.
jest.mock('expo-router', () => {
  const { Text } = require('react-native');
  return {
    Link: ({ children }: { children: React.ReactNode }) => <Text>{children}</Text>,
    // The log in screen reads ?signedOut=time, so it can say why somebody is looking at it
    // again. Nothing in the address by default, which is the ordinary case.
    useLocalSearchParams: () => ({}),
  };
});

beforeEach(() => {
  mockSignUp.mockReset();
  mockSignIn.mockReset();
});

async function fill(email: string, password: string) {
  await fireEvent.changeText(screen.getByLabelText('Email'), email);
  await fireEvent.changeText(screen.getByLabelText('Password'), password);
}

describe('Sign up screen', () => {
  test('has a help button and the words people expect', async () => {
    await render(<SignUpScreen />);
    expect(screen.getByRole('button', { name: 'Help' })).toBeTruthy();
    expect(screen.getByText('Create your account')).toBeTruthy();
    expect(screen.getByText('Log in')).toBeTruthy();
  });

  test('does not call the server with a bad email or short password', async () => {
    await render(<SignUpScreen />);
    await fill('not-an-email', 'short');
    await fireEvent.press(screen.getByRole('button', { name: 'Sign up' }));
    expect(screen.getByText(/Enter your email/)).toBeTruthy();
    expect(screen.getByText('Use at least 12 characters.')).toBeTruthy();
    expect(mockSignUp).not.toHaveBeenCalled();
  });

  test('tells the person to check their email when confirmation is on', async () => {
    mockSignUp.mockResolvedValue({ needsConfirmation: true });
    await render(<SignUpScreen />);
    await fill('fake.person@example.com', 'a-long-fake-password');
    await fireEvent.press(screen.getByRole('button', { name: 'Sign up' }));
    expect(mockSignUp).toHaveBeenCalledWith('fake.person@example.com', 'a-long-fake-password');
    expect(await screen.findByText(/We sent a link to your email/)).toBeTruthy();
  });

  test('shows a friendly error from the server', async () => {
    mockSignUp.mockResolvedValue({ error: 'That email already has an account. Try logging in instead.' });
    await render(<SignUpScreen />);
    await fill('fake.person@example.com', 'a-long-fake-password');
    await fireEvent.press(screen.getByRole('button', { name: 'Sign up' }));
    expect(await screen.findByText(/already has an account/)).toBeTruthy();
  });
});

describe('Log in screen', () => {
  test('has a help button', async () => {
    await render(<LogInScreen />);
    expect(screen.getByRole('button', { name: 'Help' })).toBeTruthy();
    expect(screen.getByText('Welcome back')).toBeTruthy();
  });

  test('logs in with the email and password', async () => {
    mockSignIn.mockResolvedValue({});
    await render(<LogInScreen />);
    await fill('fake.person@example.com', 'a-long-fake-password');
    await fireEvent.press(screen.getByRole('button', { name: 'Log in' }));
    await waitFor(() => expect(mockSignIn).toHaveBeenCalledWith('fake.person@example.com', 'a-long-fake-password'));
  });

  test('asks for a password when it is empty', async () => {
    await render(<LogInScreen />);
    await fill('fake.person@example.com', '');
    await fireEvent.press(screen.getByRole('button', { name: 'Log in' }));
    expect(screen.getByText('Enter your password.')).toBeTruthy();
    expect(mockSignIn).not.toHaveBeenCalled();
  });

  test('shows wrong password in plain words', async () => {
    mockSignIn.mockResolvedValue({ error: 'That email and password do not match. Check them and try again.' });
    await render(<LogInScreen />);
    await fill('fake.person@example.com', 'wrong-password');
    await fireEvent.press(screen.getByRole('button', { name: 'Log in' }));
    expect(await screen.findByText(/do not match/)).toBeTruthy();
  });

  test('offers a way out to somebody who cannot remember their password', async () => {
    await render(<LogInScreen />);
    expect(screen.getByText('Forgot your password?')).toBeTruthy();
  });
});

/**
 * Sign up must NOT offer it. Somebody creating an account has no password to forget yet, so
 * the link would be a door to nowhere.
 */
test('the sign up screen does not offer a password reset', async () => {
  await render(<SignUpScreen />);
  expect(screen.queryByText('Forgot your password?')).toBeNull();
});

/**
 * The front door, looked at as a page rather than as a form.
 *
 * These two screens are the only ones a logged-out visitor can reach, so they carry the one
 * job no other screen has: saying whose app this is and what it does. That was missing -- the
 * founder opened the deployed app and found no logo anywhere -- so it is pinned here.
 */
describe('The logged-out front door', () => {
  test.each([
    ['log in', <LogInScreen />],
    ['sign up', <SignUpScreen />],
  ])('%s says whose app this is and what it does', async (_name, element) => {
    await render(element);
    expect(screen.getByText('gyan')).toBeTruthy();
    expect(screen.getByText('Records your conversations and writes them up.')).toBeTruthy();
  });

  test('the column is narrow and centred, not pinned to a corner', async () => {
    // At the full 800 the form sat top-left in a large empty page, which is what made the
    // screen look unfinished. `flexGrow` rather than `flex` so a short window scrolls instead
    // of squashing the fields.
    const { toJSON } = await render(<LogInScreen />);
    const tree = JSON.stringify(toJSON());
    expect(tree).toContain('"maxWidth":440');
    expect(tree).toContain('"justifyContent":"center"');
    expect(tree).toContain('"flexGrow":1');
  });

  test('only the blue button glows, so the screen keeps one focal point', async () => {
    // Counting the word boxShadow does not work: Reanimated renders the button's style twice.
    // What matters is WHICH surfaces glow -- the brand-blue button, and nothing made of glass.
    const glowing: Record<string, unknown>[] = [];
    const walk = (node: unknown): void => {
      if (Array.isArray(node)) return node.forEach(walk);
      if (!node || typeof node !== 'object') return;
      const n = node as { props?: { style?: unknown }; children?: unknown };
      const styles = [n.props?.style].flat(3).filter(Boolean) as Record<string, unknown>[];
      const flat = Object.assign({}, ...styles) as Record<string, unknown>;
      if (flat.boxShadow) glowing.push(flat);
      walk(n.children);
    };
    const { toJSON } = await render(<LogInScreen />);
    walk(toJSON());

    expect(glowing.length).toBeGreaterThan(0);
    for (const style of glowing) {
      expect(style.backgroundColor).toEqual('#0066FF');
    }
  });
});
