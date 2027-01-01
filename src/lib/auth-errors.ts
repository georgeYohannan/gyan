/** Turns Supabase login errors into short, friendly sentences. */
export function friendlyAuthError(error: { code?: string; message?: string; status?: number }): string {
  switch (error.code) {
    case 'invalid_credentials':
      return 'That email and password do not match. Check them and try again.';
    // Changing a password now asks for the current one, so this one has to say WHICH
    // password was wrong. "That email and password do not match" would be baffling on a
    // screen where no email was typed.
    case 'wrong_current_password':
      return 'That is not your current password. Check it and try again.';
    case 'session_not_found':
      return 'You are not signed in any more. Sign in again, then change your password.';
    // A wrong code and an expired code share one sentence. Supabase does not tell them apart
    // reliably, so naming one of them would sometimes be a lie. This is true either way.
    case 'bad_reset_code':
      return 'That code did not work. Check it, or ask for a new one.';
    case 'same_password':
      return 'That is the password you already have. Pick a different one.';
    case 'reauthentication_needed':
      return 'For your security, sign out and back in before changing your password.';
    case 'email_not_confirmed':
      return 'Please confirm your email first. Open the email we sent you and tap the link.';
    case 'user_already_exists':
    case 'email_exists':
      return 'That email already has an account. Try logging in instead.';
    case 'weak_password':
      return `That password is too easy to guess. Use at least ${MIN_PASSWORD_LENGTH} characters.`;
    case 'email_address_invalid':
    case 'validation_failed':
      return 'That email does not look right. Check it and try again.';
    case 'over_email_send_rate_limit':
    case 'over_request_rate_limit':
      return 'Too many tries. Wait a few minutes, then try again.';
    case 'signup_disabled':
      return 'Sign ups are turned off right now.';
    // The three Google ones. The first two are about Gyan being half set up rather than about
    // anything the person did, so they say so plainly instead of blaming the sign in: an
    // owner reading "Something went wrong" has nothing to go and fix.
    case 'google_not_set_up':
      return 'Signing in with Google is not switched on yet. Use your email and password for now.';
    case 'google_no_way_back':
      return 'Gyan cannot work out where Google should send you back to. Use your email and password for now.';
    case 'google_no_session':
      return 'Google sent you back, but without a sign in. Try again, or use your email and password.';
    case 'no_password_on_this_account':
      return 'You sign in with Google, so there is no password here to change.';
  }
  if (error.status === 0 || /network|fetch/i.test(error.message ?? '')) {
    return 'We could not reach the internet. Check your connection and try again.';
  }
  return 'Something went wrong. Please try again.';
}

/**
 * What to say when Google sends somebody back without signing them in.
 *
 * THIS GOT MUCH SHORTER ON 2 JANUARY, and the reason is worth keeping.
 *
 * It used to carry two sentences about access codes, because the database refused to create an
 * account at all when no code had been held against the address Google handed back. That was
 * the whole of the founder's 1 January evening: a correct refusal that nothing explained.
 *
 * `20270102100000_born_locked.sql` removed the refusal. Signing up with Google now always
 * works; an account with no code is created and left locked, and the screen that asks for the
 * code says so in its own words, on the other side, where the person can actually do something
 * about it. So a sentence about access codes HERE would now be a guess about a cause that no
 * longer exists -- and would be read by somebody who is looking at a genuine fault.
 *
 * What is left is the small set of things Google itself can say.
 */
export function friendlyGoogleReturn(raw: string): string {
  if (/access_denied|cancel/i.test(raw)) {
    return 'That sign in was cancelled. Try again, or use your email and password.';
  }
  // Still worth its own sentence: a database fault during sign up is now a REAL fault rather
  // than the gate doing its job, and "try again in a moment" is the right advice for it.
  if (/database error|unexpected_failure|server_error/i.test(raw)) {
    return 'Google sent you back, but something went wrong at our end. Try again in a moment, or use your email and password.';
  }
  return 'Google sent you back without signing you in. Try again, or use your email and password.';
}

/** Basic email shape check, so people get a quick hint before we ask the server. */
export function looksLikeEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
}

/**
 * The shortest password Gyan accepts.
 *
 * Twelve, not eight. Supabase's own guidance says anything under eight is not recommended,
 * and length is what actually makes a password hard to guess -- far more than forcing a
 * capital letter and a symbol, which mostly produces "Password1!" and a sticky note.
 *
 * Gyan only checks this BEFORE asking the server, so somebody gets a quick answer instead of
 * a round trip. The real rule is the one set in the Supabase dashboard, which is in the
 * hand-over list, because no amount of app code can enforce it.
 */
export const MIN_PASSWORD_LENGTH = 12;
