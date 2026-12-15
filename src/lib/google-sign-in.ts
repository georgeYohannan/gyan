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
import { Platform } from 'react-native';

import { friendlyAuthError } from '@/lib/auth-errors';
import { getSupabase } from '@/lib/supabase';

/**
 * Closes the browser a phone opens over the app, once it has come back.
 *
 * IT USED TO BE FOR THE WEB TOO, AND THE WEB NO LONGER OPENS ANYTHING. That is worth keeping
 * written down, because the removed version is the obvious one to reach for again.
 *
 * `openAuthSessionAsync` on the web opens a POPUP, and the only way that popup ever closes is
 * this function running inside it and finding that the address it landed on still matches the
 * address it was sent to. It never did. The popup lands on `/#access_token=...`, a second copy
 * of Gyan boots inside it, sees no session yet and sends the page on to the log in
 * screen -- and `/log-in` is not `/`, so expo-web-browser refuses with "Current URL and original redirect URL
 * do not match", leaves the window open, and the tab that opened it waits for a message that
 * never comes. The founder saw exactly that: a second Gyan window sitting on the log in screen,
 * and a sign in that went round for ever. See `signInWithGoogle` for what the web does instead.
 */
WebBrowser.maybeCompleteAuthSession();

/**
 * What a Google sign in did.
 *
 * `cancelled` is somebody closing the browser on a phone, which is not a fault and must not be
 * shown as one. `leaving` is the web: the page is already navigating to Google, so the screen
 * should keep its button looking busy rather than quietly going back to normal underneath
 * somebody who is about to be taken somewhere else.
 */
export type GoogleResult = { error?: string; cancelled?: boolean; leaving?: boolean };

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

/**
 * The address the round trip comes back to, and the single commonest way this breaks.
 *
 * IT MUST BE IN SUPABASE'S REDIRECT URLS LIST, and nothing in Gyan can check that it is.
 * Worse, nothing FAILS at the point the mistake is made: Supabase passes an unknown address
 * straight through to Google, lets somebody sign in, and only checks the list on the way back
 * -- at which point it quietly ignores the address and sends them to the project's Site URL
 * instead. The founder met it on both phones on 2026-12-15: Google worked, access was granted,
 * and then Safari said "could not connect to the server" and Chrome said "site can't be
 * reached". That is a localhost address being loaded BY THE PHONE, where nothing is listening.
 *
 * WHAT THE ADDRESS ACTUALLY IS depends on how the app is running, which is the trap:
 *
 *   - a development or store build -> `gyan://`, which is stable and the one to rely on
 *   - **Expo Go** -> `exp://192.168.x.x:8081/--/`, which is the LAPTOP'S address on the local
 *     network, so it changes with the network and sometimes with the day
 *   - the web -> whatever the site is, `http://localhost:8081/` while developing
 *
 * Expo's own documentation says of this, in as many words: the behaviour in Expo Go "is
 * neither stable nor predictable", and "if a stable URL is needed, for example in
 * authorization callbacks, a build (or development build) of your application should be used".
 * So Expo Go needs `exp://**` in the list to work at all, and a development build is the
 * answer rather than a wildcard. `docs/testing/prompt-19.md` says both.
 */
export function redirectAddress(): string {
  try {
    return Linking.createURL('/');
  } catch {
    // `createURL` throws outright when it cannot reach the app manifest, which is a crash on
    // whatever screen asked -- and one of the askers is the builders' page, which only exists
    // to be read. An empty answer is treated as "not set up" by `signInWithGoogle` and printed
    // as such on that page, rather than taking a screen down.
    return '';
  }
}

/**
 * Sends somebody to Google and signs them in with whatever comes back.
 *
 * THE TWO PLATFORMS DO DIFFERENT THINGS, and trying to make them do the same thing is what
 * went wrong the first time.
 *
 * On the **web** the page itself goes to Google and comes back. There is no second window, so
 * there is nothing to close, nothing to postMessage and nothing to go wrong between two copies
 * of the app. Supabase reads the tokens out of the address on the way back in
 * (`detectSessionInUrl` is true on the web) and this function's answer is never seen, because
 * the page it was called from has gone.
 *
 * On a **phone** there is no address bar to come back in, so the system browser is opened over
 * the app, closes itself, and hands back the address it ended on for `setSession` to use.
 *
 * Nothing here ever throws: a sign in screen that crashes is worse than one that says it
 * could not do it.
 */
export async function signInWithGoogle(): Promise<GoogleResult> {
  try {
    if (!(await googleIsSwitchedOn())) {
      return { error: friendlyAuthError({ code: 'google_not_set_up' }) };
    }

    const onWeb = Platform.OS === 'web';
    const redirectTo = redirectAddress();
    // Nowhere to come back to. Opening Google from here could only ever end on a page that
    // cannot load, so it is not opened.
    if (redirectTo === '') return { error: friendlyAuthError({ code: 'google_no_way_back' }) };
    const { data, error } = await getSupabase().auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo,
        // On a phone we open the browser ourselves and need the address rather than a
        // navigation. On the web, letting Supabase move the page IS the fix.
        skipBrowserRedirect: !onWeb,
      },
    });
    if (error) return { error: friendlyAuthError(error) };
    if (!data?.url) return { error: friendlyAuthError({ code: 'google_not_set_up' }) };

    // The page is on its way to Google. Nothing below this runs, and nothing it returned
    // would be seen if it did.
    if (onWeb) return { leaving: true };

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
