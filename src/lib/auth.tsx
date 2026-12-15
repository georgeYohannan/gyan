import type { Session } from '@supabase/supabase-js';
import { createContext, use, useCallback, useEffect, useMemo, useRef, useState, type PropsWithChildren } from 'react';
import { Platform } from 'react-native';

import { recordMyAction } from '@/lib/audit';
import { friendlyAuthError } from '@/lib/auth-errors';
import { signInWithGoogle as googleSignIn } from '@/lib/google-sign-in';
import { getSupabase } from '@/lib/supabase';

/**
 * What a sign up, log in, or log out gives back. `error` is a friendly sentence.
 *
 * `cancelled` is only ever set by Google, and only ever means somebody closed the window.
 * It is NOT an error and must not be shown as one -- the whole point of telling it apart is
 * that a screen saying "something went wrong" to somebody who changed their mind is a lie.
 */
export type AuthResult = {
  error?: string;
  needsConfirmation?: boolean;
  cancelled?: boolean;
  /** Google on the web only: the page is navigating away, so the screen should hold still. */
  leaving?: boolean;
};

type AuthValue = {
  session: Session | null;
  /** True until we know whether the person is already logged in. */
  isLoading: boolean;
  signUp: (email: string, password: string) => Promise<AuthResult>;
  signIn: (email: string, password: string) => Promise<AuthResult>;
  /** Opens Google in a system browser and signs in with whatever comes back. */
  signInWithGoogle: () => Promise<AuthResult>;
  signOut: () => Promise<AuthResult>;
  /**
   * True when this account has no password of its own, because it was made with Google.
   *
   * Supabase lists an identity per way in. Somebody who only ever pressed Continue with
   * Google has one, named 'google', and the Profile screen must not offer to change a
   * password that does not exist.
   */
  hasPassword: boolean;
  /** Sets a new password. The current one is required, so a stolen session cannot do it. */
  changePassword: (password: string, currentPassword: string) => Promise<AuthResult>;
  /** Asks Supabase to email a reset code to this address. Says nothing about whether it has an account. */
  sendResetCode: (email: string) => Promise<AuthResult>;
  /** Trades the emailed code for a new password, for somebody who cannot log in at all. */
  setPasswordWithCode: (email: string, code: string, password: string) => Promise<AuthResult>;
  /**
   * True only while `setPasswordWithCode` is part way through.
   *
   * The root navigator holds the logged-out screens open while this is true. See the long
   * note on `setPasswordWithCode` for why that matters.
   */
  resettingPassword: boolean;
};

const AuthContext = createContext<AuthValue | null>(null);

export function useAuth(): AuthValue {
  const value = use(AuthContext);
  if (!value) throw new Error('useAuth must be used inside <AuthProvider />');
  return value;
}

export function AuthProvider({ children }: PropsWithChildren) {
  const [session, setSession] = useState<Session | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [resettingPassword, setResettingPassword] = useState(false);
  // Read by changePassword, which needs the email but must not be rebuilt every time the
  // session object is replaced.
  const sessionRef = useRef<Session | null>(null);
  sessionRef.current = session;

  useEffect(() => {
    const supabase = getSupabase();
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      setIsLoading(false);
    });
    const { data } = supabase.auth.onAuthStateChange((_event, next) => {
      setSession(next);
      setIsLoading(false);
    });
    return () => data.subscription.unsubscribe();
  }, []);

  const signUp = useCallback<AuthValue['signUp']>(async (email, password) => {
    const { data, error } = await getSupabase().auth.signUp({
      email: email.trim(),
      password,
      // After the person taps the link in the email, send them back to this web address.
      options: Platform.OS === 'web' && typeof window !== 'undefined' ? { emailRedirectTo: window.location.origin } : undefined,
    });
    if (error) return { error: friendlyAuthError(error) };
    // Supabase hides whether an email is taken: an empty identities list means it already has an account.
    if (data.user && data.user.identities?.length === 0) {
      return { error: friendlyAuthError({ code: 'user_already_exists' }) };
    }
    // No session yet means "Confirm email" is on and the person must open the email first.
    return { needsConfirmation: !data.session };
  }, []);

  const signIn = useCallback<AuthValue['signIn']>(async (email, password) => {
    const { error } = await getSupabase().auth.signInWithPassword({ email: email.trim(), password });
    if (error) return { error: friendlyAuthError(error) };
    // Write the sign in down. Fire and forget: the record is worth having, and never worth
    // keeping somebody waiting at a sign in screen for. The database refuses a second row
    // for the same person inside a minute, so a retry cannot fill the log.
    void recordMyAction('sign_in');
    return {};
  }, []);

  /**
   * Google, which is the same three steps as a password sign in and one more.
   *
   * The sign in is written down exactly as a password one is, because that is what it is.
   * Somebody closing Google's window is handed straight back untouched: `cancelled` rather
   * than an error, so the screen says nothing at all.
   */
  const signInWithGoogle = useCallback<AuthValue['signInWithGoogle']>(async () => {
    const result = await googleSignIn();
    if (result.error || result.cancelled || result.leaving) return result;
    void recordMyAction('sign_in');
    return {};
  }, []);

  const signOut = useCallback<AuthValue['signOut']>(async () => {
    const { error } = await getSupabase().auth.signOut();
    return error ? { error: friendlyAuthError(error) } : {};
  }, []);

  /**
   * Changes the password of whoever is signed in right now.
   *
   * There is no id and no email here on purpose: Supabase changes the password of the person
   * holding the session, so this can only ever change your own.
   *
   * THE CURRENT PASSWORD IS ASKED FOR, and that is a change. It used to be enough to be
   * signed in, with the reasoning that signing in had already proved it. That reasoning is
   * wrong once a session can outlive the moment it was made: an unattended laptop turned
   * straight into a full account takeover, because whoever had it could set a new password
   * and lock the real person out.
   *
   * BE CLEAR ABOUT WHAT THIS DOES AND DOES NOT DO TODAY. Supabase takes current_password,
   * but it does not check it unless the project is told to. That was tested, not assumed:
   * a change sent with a deliberately wrong current password SUCCEEDED against the test
   * project. So as things stand this stops somebody sitting at an unattended laptop -- a
   * real and common case -- and does NOT stop somebody who has taken a session token and
   * is calling the server directly.
   *
   * Making it a real lock is one project setting,
   * security_update_password_require_current_password, which is in the hand-over list.
   * Until that is on, this box is a speed bump rather than a lock, and the audit says so.
   */
  const changePassword = useCallback<AuthValue['changePassword']>(async (password, currentPassword) => {
    const email = sessionRef.current?.user.email;
    if (!email) return { error: friendlyAuthError({ code: 'session_not_found' }) };
    const { error } = await getSupabase().auth.updateUser({
      email,
      password,
      // Supabase checks this itself and refuses the change if it is wrong.
      current_password: currentPassword,
    });
    if (!error) return {};
    // Supabase reports a wrong current password the same way it reports a wrong login.
    // On this screen no email was typed, so "that email and password do not match" would
    // be baffling; say which password was wrong.
    const code = error.code === 'invalid_credentials' ? 'wrong_current_password' : error.code;
    return { error: friendlyAuthError({ ...error, code }) };
  }, []);

  /**
   * Asks Supabase to email a reset code, for somebody who cannot log in at all.
   *
   * IT SAYS NOTHING ABOUT WHETHER THAT EMAIL HAS AN ACCOUNT, and that is not an oversight.
   * Supabase deliberately answers the same way either way, and sends no email when there is
   * no account. A screen that said "no account with that email" would hand anybody a way to
   * ask Gyan, one address at a time, who its customers are. So the screen's answer is
   * carefully vague, and this function cannot be more precise even if a screen wanted it to.
   *
   * No `redirectTo` is passed on purpose. Gyan emails a CODE, not a link, so there is
   * nowhere to come back to -- see docs/decisions.md.
   */
  const sendResetCode = useCallback<AuthValue['sendResetCode']>(async (email) => {
    const { error } = await getSupabase().auth.resetPasswordForEmail(email.trim());
    return error ? { error: friendlyAuthError(error) } : {};
  }, []);

  /**
   * Trades the emailed code for a new password.
   *
   * Two steps, because Supabase needs a session before it will change a password: the code
   * buys a session, then the session sets the password.
   *
   * THE GATE IS HELD SHUT WHILE THIS RUNS, and that is the whole reason `resettingPassword`
   * exists. `verifyOtp` signs the person in the instant it succeeds. The root navigator
   * watches the session, so it would swap the logged-out screens for the app and unmount the
   * screen MID-AWAIT, before `updateUser` had returned. If `updateUser` then failed -- a
   * password rule set in the Supabase dashboard, or the same password as before -- the
   * person would be sitting on Home, signed in, with their OLD password and not one word
   * about it. That is the worst outcome available here, because it looks exactly like
   * success.
   *
   * THE FLAG IS NOT DROPPED IN A `finally`, and that is not tidiness lost. It was written
   * that way first, and tests/01-login.spec.ts caught it within the hour: on a refused
   * password the flag came down a tick after the session went up, the gate opened, and the
   * person landed on the app's consent note having never seen the error. So a failure signs
   * them back OUT first and only then lowers the flag. A reset that did not work leaves
   * somebody exactly where they were -- signed out, on this screen, reading what went wrong
   * -- rather than half way into an account with a password they think they have changed.
   *
   * A wrong code and an expired code get ONE sentence between them. Supabase does not tell
   * them apart reliably -- a code that was never right can come back as `otp_expired` -- so
   * naming one would sometimes be a lie. "Check it, or ask for a new one" covers both and is
   * true either way.
   */
  const setPasswordWithCode = useCallback<AuthValue['setPasswordWithCode']>(async (email, code, password) => {
    setResettingPassword(true);

    // Supabase hands its own problems back as values rather than throwing them, so this
    // catch is for the rest: anything unforeseen that would otherwise leave the flag up and
    // the person stuck on a screen that had stopped answering.
    const giveUp = async (problem: string): Promise<AuthResult> => {
      await getSupabase().auth.signOut().catch(() => {});
      setResettingPassword(false);
      return { error: problem };
    };

    try {
      const { error: codeError } = await getSupabase().auth.verifyOtp({
        email: email.trim(),
        token: code.trim(),
        type: 'recovery',
      });
      if (codeError) {
        // No session was made, so there is nothing to undo.
        setResettingPassword(false);
        return { error: friendlyAuthError({ ...codeError, code: 'bad_reset_code' }) };
      }

      // No `current_password` here. There is none to give: not knowing it is why they are on
      // this screen at all.
      const { error } = await getSupabase().auth.updateUser({ password });
      if (error) {
        // Out first, flag down second. In that order the session is already gone by the time
        // the gate is free to move, so it has nowhere to send anybody.
        return await giveUp(friendlyAuthError(error));
      }
    } catch (thrown) {
      return await giveUp(friendlyAuthError(thrown as { message?: string }));
    }

    // Written down as a sign in, because that is what it also is, and because 'sign_in' is
    // one of only three actions the database lets the app itself write (see the allow-list
    // in supabase/migrations/20261120100000_security_baseline.sql). A separate
    // 'password_reset' line in the record would read better and needs a migration to the
    // action list; it is noted in docs/decisions.md rather than smuggled in here.
    void recordMyAction('sign_in');
    // Last thing of all. Dropping it is what lets the app take them to Home.
    setResettingPassword(false);
    return {};
  }, []);

  // Whether there is a password on this account at all. An account made with Google has one
  // identity, 'google', and nothing to change on the Profile screen.
  const hasPassword = (session?.user.identities ?? []).some((identity) => identity.provider === 'email');

  const value = useMemo(
    () => ({
      session,
      isLoading,
      hasPassword,
      signUp,
      signIn,
      signInWithGoogle,
      signOut,
      changePassword,
      sendResetCode,
      setPasswordWithCode,
      resettingPassword,
    }),
    [
      session,
      isLoading,
      hasPassword,
      signUp,
      signIn,
      signInWithGoogle,
      signOut,
      changePassword,
      sendResetCode,
      setPasswordWithCode,
      resettingPassword,
    ],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
