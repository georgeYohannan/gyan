/**
 * Signing in with Google, in a system browser, the same way on the web, iPhone and Android.
 *
 * WHY THE BROWSER AND NOT GOOGLE'S OWN SDK. Supabase documents two routes. The native one
 * (`@react-native-google-signin/google-signin` plus `signInWithIdToken`) gives the Android
 * account sheet, and costs a native module, a development build before anybody can press the
 * button at all, and a SEPARATE Google OAuth client for each of Android and iOS. This one
 * costs nothing new: `expo-web-browser` and `expo-linking` were both already here for the
 * calendar connections, and it works in Expo Go.
 *
 * THE PART THAT MAKES IT CHEAP, and it is worth being clear about because it sounds wrong:
 * **Google never redirects to Gyan.** It redirects to Supabase, at
 * `https://<project>.supabase.co/auth/v1/callback`, and Supabase redirects to us. So Google
 * only ever needs to know ONE address -- a Web OAuth client with the Supabase callback on it
 * -- and knows nothing about `gyan://` or about the app at all. The address that has to be
 * allowed on the Gyan side is in Supabase's own Redirect URLs list, not in Google Cloud.
 *
 * WHAT COMES BACK. Gyan's Supabase client is left on its default flow, which puts the tokens
 * in the FRAGMENT of the redirect (`...#access_token=...&refresh_token=...`), so there is no
 * code to exchange and nothing to keep between the two halves of the dance. `detectSessionInUrl`
 * is false -- right for a phone, which has no URL to read -- so the tokens are read here by
 * hand and handed to `setSession`.
 */
import * as Linking from 'expo-linking';
import * as WebBrowser from 'expo-web-browser';

import { friendlyAuthError } from '@/lib/auth-errors';
import { getSupabase } from '@/lib/supabase';

/**
 * Closes the popup the web opens, and hands the address it ended on back to the tab that
 * opened it. A no-op on a phone.
 *
 * It has to run as the app STARTS, because on the web the thing it closes is a second copy of
 * Gyan loading at the redirect address. `src/app/_layout.tsx` imports this module for that
 * reason alone.
 */
WebBrowser.maybeCompleteAuthSession();

/** What a Google sign in did. `cancelled` is somebody closing the window, which is not a fault. */
export type GoogleResult = { error?: string; cancelled?: boolean };

/**
 * Pulls the tokens out of the address Google's round trip finished on.
 *
 * It reads the FRAGMENT and the QUERY, because which one carries what is not ours to decide:
 * the tokens come back in the fragment, and a refusal ("the person pressed Cancel on Google's
 * own screen") comes back in the query. Split by hand rather than with `new URL`, because the
 * address can be `gyan://#access_token=...`, and a custom scheme with an empty host is exactly
 * the shape URL parsers disagree about.
 */
export function readReturn(url: string): {
  accessToken?: string;
  refreshToken?: string;
  error?: string;
} {
  const afterScheme = url.split('://')[1] ?? url;
  const [beforeHash, hash = ''] = afterScheme.split('#');
  const query = beforeHash.includes('?') ? beforeHash.slice(beforeHash.indexOf('?') + 1) : '';
  const all = new URLSearchParams();
  for (const part of [query, hash]) {
    if (part === '') continue;
    for (const [key, value] of new URLSearchParams(part)) all.set(key, value);
  }
  const problem = all.get('error_description') ?? all.get('error');
  return {
    accessToken: all.get('access_token') ?? undefined,
    refreshToken: all.get('refresh_token') ?? undefined,
    // Google and Supabase both send these with + for spaces and %20 for others, which
    // URLSearchParams has already undone.
    error: problem ?? undefined,
  };
}

/**
 * Has Google actually been switched on for this Supabase project?
 *
 * WHY THIS IS ASKED AT ALL, which was found by pressing the button rather than reasoned about.
 * With the provider off, Supabase answers the authorize address with a 400 and a line of JSON:
 * `{"code":400,"error_code":"validation_failed","msg":"Unsupported provider: provider is not
 * enabled"}`. It does NOT redirect back with an error in the address -- so the browser window
 * simply sits there showing that, `openAuthSessionAsync` never resolves with a result, and the
 * only way out is for the person to close the window. Gyan would then read the close as "they
 * changed their mind" and say NOTHING AT ALL. Somebody's first press of a new button would open
 * a window of gibberish and then look like it had done nothing.
 *
 * `/auth/v1/settings` is a public endpoint that lists which providers are on, so one small GET
 * turns that into a sentence. It is checked at PRESS time rather than when the screen opens, on
 * purpose: checking on open would either delay the button appearing or make it vanish from under
 * a thumb on a slow connection, and this costs nothing until somebody actually presses it.
 *
 * A check that cannot be made is not a refusal. If the fetch fails for any reason it answers
 * true and the sign in goes ahead as it would have done -- a flaky network must never be able
 * to stop a sign in that would have worked.
 */
async function googleIsSwitchedOn(): Promise<boolean> {
  const url = process.env.EXPO_PUBLIC_SUPABASE_URL;
  const key = process.env.EXPO_PUBLIC_SUPABASE_KEY;
  if (!url || !key) return true;
  try {
    const answer = await fetch(`${url.replace(/\/+$/, '')}/auth/v1/settings`, {
      headers: { apikey: key },
    });
    if (!answer.ok) return true;
    const settings = (await answer.json()) as { external?: Record<string, unknown> };
    // Only a definite false stops it. An answer in a shape we do not recognise is not a no.
    return settings?.external?.google !== false;
  } catch {
    return true;
  }
}

/** The address the round trip comes back to. `gyan://` on a phone, this site on the web. */
export function redirectAddress(): string {
  return Linking.createURL('/');
}

/**
 * Opens Google, waits, and signs the person in if they came back with tokens.
 *
 * Nothing here ever throws: a sign in screen that crashes is worse than one that says it
 * could not do it.
 */
export async function signInWithGoogle(): Promise<GoogleResult> {
  try {
    if (!(await googleIsSwitchedOn())) {
      return { error: friendlyAuthError({ code: 'google_not_set_up' }) };
    }

    const redirectTo = redirectAddress();
    const { data, error } = await getSupabase().auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo,
        // Without this, the web would navigate the page away ITSELF and the browser would
        // never be opened by us -- so the result we are waiting for would never arrive.
        skipBrowserRedirect: true,
      },
    });
    if (error) return { error: friendlyAuthError(error) };
    if (!data?.url) return { error: friendlyAuthError({ code: 'google_not_set_up' }) };

    const result = await WebBrowser.openAuthSessionAsync(data.url, redirectTo);
    // 'cancel' is the X on a phone, 'dismiss' is the popup being closed on a computer.
    // Neither is a fault, and neither gets a red line on the screen.
    if (result.type !== 'success') return { cancelled: true };

    const back = readReturn(result.url);
    if (back.error) return { error: friendlyAuthError({ message: back.error }) };
    if (!back.accessToken || !back.refreshToken) {
      return { error: friendlyAuthError({ code: 'google_no_session' }) };
    }

    const { error: sessionError } = await getSupabase().auth.setSession({
      access_token: back.accessToken,
      refresh_token: back.refreshToken,
    });
    return sessionError ? { error: friendlyAuthError(sessionError) } : {};
  } catch (thrown) {
    return { error: friendlyAuthError(thrown as { message?: string }) };
  }
}
