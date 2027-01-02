/**
 * Remembering an access code long enough to survive Google.
 *
 * WHY THIS HAS TO EXIST. Continue with Google takes the whole page away. It goes to Google, then
 * to Supabase, and the account is created there -- on a server, in a transaction Gyan is not
 * part of -- before Gyan gets its own screen back. There is no way to carry anything through
 * that. Whatever was typed into the sign up form is gone.
 *
 * So the code is put away the moment the person presses the button, and picked up again on the
 * other side by the screen that asks for it. Exactly the shape of `invite-link.ts`, which has
 * done the same job for team invites since the first week, for the same reason.
 *
 * IT IS TAKEN, NOT PEEKED AT, and the difference is a rate limit.
 *
 * The gate screen spends whatever it finds here the instant it loads. If the code stayed put
 * after a failed attempt, every reload of that screen would try the same dead code again -- and
 * `access_code_attempt` allows ten tries an hour per person. Ten reloads and the app would have
 * locked the person out of retrying, by itself, with a message about trying too often that they
 * had not earned. One automatic attempt per carried code, ever.
 *
 * `invite-link.ts` settled the same question the same way, for the same reason: *"A token that
 * has been spent is of no use to anybody, and one left lying around would try to join again on
 * the next sign in."*
 *
 * On a phone, AsyncStorage. On the web, AsyncStorage is localStorage -- which survives the
 * navigation to Google and back, because it is the same origin either side. That is the one
 * property this whole file depends on.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';

const KEY = 'gyan.accesscode.v1';

/** Put it away before leaving for Google. */
export async function rememberAccessCode(code: string): Promise<void> {
  const tidy = code.trim().toUpperCase();
  if (tidy === '') return;
  try {
    await AsyncStorage.setItem(KEY, tidy);
  } catch {
    // A device that will not remember is not worth failing over, and certainly not worth
    // stopping the sign-in for. The person lands on the screen that asks for the code and types
    // it again -- which is the same place they would have landed anyway if they had no code.
  }
}

/**
 * Hands back the remembered code AND forgets it, so it is tried automatically only once.
 *
 * The caller keeps what it gets. On the gate screen that value goes into the box, so somebody
 * whose code was refused is still looking at it and can correct a typo -- they just will not
 * have it tried for them a second time without asking.
 */
export async function takeAccessCode(): Promise<string | undefined> {
  try {
    const code = await AsyncStorage.getItem(KEY);
    if (code) await AsyncStorage.removeItem(KEY);
    return code ?? undefined;
  } catch {
    return undefined;
  }
}

/**
 * Throw it away without reading it. Called when somebody signs out.
 *
 * `takeAccessCode` already clears it on the way past, so this is for the one case where nothing
 * read it: a sign-out from the gate screen, leaving a device that the next person to sign in on
 * may not share with the first.
 */
export async function forgetAccessCode(): Promise<void> {
  try {
    await AsyncStorage.removeItem(KEY);
  } catch {
    // Nothing to do, and nothing that depends on it: the code is spent either way, and spending
    // it twice is answered with a plain yes by admit_with_code rather than an error.
  }
}
