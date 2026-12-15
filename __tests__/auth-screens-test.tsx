import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';

import LogInScreen from '@/app/(auth)/log-in';
import SignUpScreen from '@/app/(auth)/sign-up';

const mockSignUp = jest.fn();
const mockSignIn = jest.fn();
const mockGoogle = jest.fn();
jest.mock('@/lib/auth', () => ({
  useAuth: () => ({ signUp: mockSignUp, signIn: mockSignIn, signInWithGoogle: mockGoogle }),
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
  mockGoogle.mockReset();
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

/**
 * The four things that were wrong with these screens and could not be seen in a screenshot.
 *
 * Every one of them is about the half-second between a finger and the server: typing a
 * password you cannot read, pressing Enter and having nothing happen, fixing a mistake and
 * watching the complaint about it stay on screen.
 */
describe('Log in and Sign up, in use', () => {
  test('a password can be shown and hidden again', async () => {
    await render(<LogInScreen />);
    const box = screen.getByLabelText('Password');
    expect(box.props.secureTextEntry).toBe(true);

    // Nothing typed, nothing to reveal: the control is not there yet.
    expect(screen.queryByRole('button', { name: 'Show what I typed' })).toBeNull();
    await fireEvent.changeText(box, 'a-long-fake-password');

    // The control says what it will DO, not what it is. That is why it needs no
    // accessibilityState and no aria twin -- see __tests__/accessibility-state-test.ts.
    await fireEvent.press(screen.getByRole('button', { name: 'Show what I typed' }));
    expect(screen.getByLabelText('Password').props.secureTextEntry).toBe(false);

    await fireEvent.press(screen.getByRole('button', { name: 'Hide what I typed' }));
    expect(screen.getByLabelText('Password').props.secureTextEntry).toBe(true);
  });

  test('the email box is not a password box with a Show on it', async () => {
    await render(<LogInScreen />);
    await fill('fake.person@example.com', 'a-long-fake-password');
    // One Show, on the one field that hides what is typed into it.
    expect(screen.getAllByRole('button', { name: 'Show what I typed' })).toHaveLength(1);
    expect(screen.getByLabelText('Email').props.secureTextEntry).toBeFalsy();
  });

  test('Enter on the password box logs in, without touching the button', async () => {
    mockSignIn.mockResolvedValue({});
    await render(<LogInScreen />);
    await fill('fake.person@example.com', 'a-long-fake-password');
    await fireEvent(screen.getByLabelText('Password'), 'submitEditing');
    expect(mockSignIn).toHaveBeenCalledWith('fake.person@example.com', 'a-long-fake-password');
  });

  test('Enter on the email box moves on rather than closing the keyboard', async () => {
    await render(<LogInScreen />);
    const box = screen.getByLabelText('Email');
    // 'submit' rather than the default 'blurAndSubmit': the keyboard stays up for the
    // password box it is handing over to.
    expect(box.props.submitBehavior).toBe('submit');
    expect(box.props.returnKeyType).toBe('next');
    expect(mockSignIn).not.toHaveBeenCalled();
  });

  test('a complaint goes away as the mistake is fixed, not at the next press', async () => {
    await render(<LogInScreen />);
    await fill('not-an-email', '');
    await fireEvent.press(screen.getByRole('button', { name: 'Log in' }));
    expect(screen.getByText(/Enter your email/)).toBeTruthy();
    expect(screen.getByText('Enter your password.')).toBeTruthy();

    await fireEvent.changeText(screen.getByLabelText('Email'), 'fake.person@example.com');
    expect(screen.queryByText(/Enter your email/)).toBeNull();
    // The password has not been touched, so its complaint is still true and still showing.
    expect(screen.getByText('Enter your password.')).toBeTruthy();
    expect(mockSignIn).not.toHaveBeenCalled();
  });

  test('nothing complains before the first press', async () => {
    await render(<SignUpScreen />);
    await fill('not-an-email', 'short');
    expect(screen.queryByText(/Enter your email/)).toBeNull();
    expect(screen.queryByText(/Use at least/)).toBeNull();
  });

  test('Sign up counts down to a password long enough, and says when it is', async () => {
    await render(<SignUpScreen />);
    expect(screen.getByText('At least 12 characters.')).toBeTruthy();

    await fireEvent.changeText(screen.getByLabelText('Password'), 'abcdefghijk'); // 11
    expect(screen.getByText('1 more character.')).toBeTruthy();

    await fireEvent.changeText(screen.getByLabelText('Password'), 'abcdefghi'); // 9
    expect(screen.getByText('3 more characters.')).toBeTruthy();

    await fireEvent.changeText(screen.getByLabelText('Password'), 'abcdefghijkl'); // 12
    expect(screen.getByText('Long enough.')).toBeTruthy();
  });

  test('Log in does not count characters at somebody with an old password', async () => {
    // The 12 is the shortest password Gyan will CREATE. An account made before that rule, or
    // one with a shorter password set elsewhere, must not be told its own password is wrong.
    await render(<LogInScreen />);
    expect(screen.queryByText('At least 12 characters.')).toBeNull();
  });

  test('the form lifts clear of the keyboard', async () => {
    // Only these screens ask for it, and the prop is off everywhere else: see the comment on
    // Screen. iOS is the platform it is for; Android resizes its own window.
    await render(<LogInScreen />);
    expect(screen.getByTestId('keyboard-avoid')).toBeTruthy();
  });

  test('the first tap with the keyboard up is not spent closing it', async () => {
    const { toJSON } = await render(<LogInScreen />);
    expect(JSON.stringify(toJSON())).toContain('"keyboardShouldPersistTaps":"handled"');
  });
});

/**
 * Hard rule 3 of CLAUDE.md, on the one screen that was breaking it.
 *
 * "Plan limits, seat counts, and prices come from the plans table. Never hard code them."
 * Sign up said "You get 5 meetings a month" as a sentence in the code. It cannot read the real
 * number -- `public.plans` is granted to signed-in people only -- so it now claims no number at
 * all rather than a number nobody checked. See the comment on `lead` in auth-form.tsx.
 */
describe('Sign up claims no limit it did not read', () => {
  test('the screen offers a free start and promises no count', async () => {
    await render(<SignUpScreen />);
    expect(screen.getByText('Free to start.')).toBeTruthy();
    expect(screen.queryByText(/meetings a month/)).toBeNull();
  });

  test('no plan limit is written into the logged-out screens at all', async () => {
    const { readFileSync } = require('fs');
    const { join } = require('path');
    const source = readFileSync(join(__dirname, '..', 'src', 'components', 'auth', 'auth-form.tsx'), 'utf8');
    // Comments explain the rule; code must not break it. Strip the comments, then look.
    const code = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    expect(code).not.toMatch(/\d+\s*(meetings|seats|minutes)/i);
  });
});

/**
 * The second way in, which both drawings asked for and the app did not have.
 */
describe('Continue with Google', () => {
  test.each([
    ['log in', <LogInScreen />],
    ['sign up', <SignUpScreen />],
  ])('is offered on %s', async (_name, element) => {
    await render(element);
    expect(screen.getByRole('button', { name: 'Continue with Google' })).toBeTruthy();
  });

  test('it does not glow, so the screen keeps one focal point', async () => {
    // The same walk as the test above, which asserts every glowing surface is brand blue.
    // This is the other half: the glass button beside it must not have picked one up.
    const { toJSON } = await render(<LogInScreen />);
    const tree = JSON.stringify(toJSON());
    expect(tree).toContain('Continue with Google');
    const glows = tree.split('boxShadow').length - 1;
    // Reanimated renders the glowing button's style twice, so this is 2 for the one that
    // glows. A third would be the Google button having gained one.
    expect(glows).toBeLessThanOrEqual(2);
  });

  test('closing Google says nothing at all', async () => {
    mockGoogle.mockResolvedValue({ cancelled: true });
    await render(<LogInScreen />);
    await fireEvent.press(screen.getByRole('button', { name: 'Continue with Google' }));
    await waitFor(() => expect(mockGoogle).toHaveBeenCalled());
    // No red line anywhere. Somebody who changed their mind was told nothing went wrong,
    // because nothing did.
    expect(screen.queryByText(/went wrong/)).toBeNull();
    expect(screen.queryByText(/could not/)).toBeNull();
  });

  test('a real failure is shown', async () => {
    mockGoogle.mockResolvedValue({ error: 'Signing in with Google is not switched on yet. Use your email and password for now.' });
    await render(<SignUpScreen />);
    await fireEvent.press(screen.getByRole('button', { name: 'Continue with Google' }));
    expect(await screen.findByText(/not switched on yet/)).toBeTruthy();
  });

  test('the word between the two ways in is not read out as a sentence', async () => {
    // "or" on its own, between two buttons, tells a listener less than nothing.
    const { toJSON } = await render(<LogInScreen />);
    const tree = JSON.stringify(toJSON());
    expect(tree).toContain('"importantForAccessibility":"no-hide-descendants"');
    expect(tree).toContain('"aria-hidden":true');
  });
});
