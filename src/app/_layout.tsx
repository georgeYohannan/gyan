import '@/global.css';

import { useEffect } from 'react';

import {
  IBMPlexSans_400Regular,
  IBMPlexSans_500Medium,
  IBMPlexSans_600SemiBold,
} from '@expo-google-fonts/ibm-plex-sans';
import {
  IBMPlexSansArabic_400Regular,
  IBMPlexSansArabic_600SemiBold,
} from '@expo-google-fonts/ibm-plex-sans-arabic';
import {
  IBMPlexSansDevanagari_400Regular,
  IBMPlexSansDevanagari_600SemiBold,
} from '@expo-google-fonts/ibm-plex-sans-devanagari';
import { SchibstedGrotesk_700Bold } from '@expo-google-fonts/schibsted-grotesk';
import * as Linking from 'expo-linking';
import { DarkTheme, Stack, ThemeProvider, useRouter, type Theme } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { useFonts } from 'expo-font';
import { StatusBar } from 'expo-status-bar';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import { AnimatedSplashOverlay } from '@/components/splash-overlay';
import { Colors, FontFamily } from '@/constants/theme';
import { AuthProvider, useAuth } from '@/lib/auth';
import { noteAuthReturn } from '@/lib/auth-return';
import { peekInviteToken, rememberInviteToken, tokenFromUrl } from '@/lib/invite-link';
import { startWatching } from '@/lib/monitoring';
import { ProfileProvider } from '@/lib/profile';

SplashScreen.preventAutoHideAsync();

/**
 * READ THE ADDRESS BEFORE ANYTHING ELSE TOUCHES IT.
 *
 * When Google sends somebody back without signing them in, the reason is in the address and
 * two different things wipe it within the first moment of the page: Supabase's own
 * `detectSessionInUrl` clears the hash as soon as a client is made, and `(auth)/index.tsx`
 * redirects `/` to `/log-in`, which replaces the address. Whichever gets there first, the
 * reason is gone before any screen could have shown it -- which is why the founder's failed
 * sign in on 1 January was a flash and nothing else.
 *
 * At module scope, not in a component and not in an effect, because this file is the first
 * thing the app loads and this is the only moment the address is still intact. It is a read and
 * a remember; nothing is decided here.
 */
noteAuthReturn();

/** Navigation colors, so no white flashes appear between screens. */
const GyanTheme: Theme = {
  ...DarkTheme,
  colors: {
    ...DarkTheme.colors,
    primary: Colors.link,
    background: Colors.background,
    card: Colors.backgroundElement,
    text: Colors.text,
    border: Colors.glassBorder,
    notification: Colors.record,
  },
};

export default function TabLayout() {
  /**
   * Start watching for errors, before anything else can throw one.
   *
   * It is here rather than deeper in because the two things it listens for -- an unhandled
   * exception and a failed promise nobody was waiting on -- are reported by the browser itself,
   * not by any particular screen, so there is nothing below this to attach them to.
   *
   * On a phone `startWatching` does nothing at all, on purpose. See src/lib/monitoring.ts for
   * why, which is a real decision and not an omission.
   *
   * An empty dependency list, and no state is set, so this is not one of the effects React's
   * new compiler rules complain about.
   */
  useEffect(() => {
    startWatching();
  }, []);

  const [fontsLoaded, fontError] = useFonts({
    [FontFamily.heading]: SchibstedGrotesk_700Bold,
    [FontFamily.body]: IBMPlexSans_400Regular,
    [FontFamily.bodyMedium]: IBMPlexSans_500Medium,
    [FontFamily.bodySemiBold]: IBMPlexSans_600SemiBold,
    // For translations into Arabic and Hindi. See the note on FontFamily in theme.ts.
    [FontFamily.arabic]: IBMPlexSansArabic_400Regular,
    [FontFamily.arabicSemiBold]: IBMPlexSansArabic_600SemiBold,
    [FontFamily.devanagari]: IBMPlexSansDevanagari_400Regular,
    [FontFamily.devanagariSemiBold]: IBMPlexSansDevanagari_600SemiBold,
  });

  // Keep the splash screen up until the fonts are ready (or failed, so the app still opens).
  if (!fontsLoaded && !fontError) {
    return null;
  }

  return (
    // Outermost, and NOT inside (app)/_layout: React Native draws a Modal in its own host, so
    // a gesture inside one only works if this sits above it. It is a plain View on the web.
    <GestureHandlerRootView style={{ flex: 1 }}>
      <ThemeProvider value={GyanTheme}>
        <StatusBar style="light" />
        <AnimatedSplashOverlay />
        <AuthProvider>
          <ProfileProvider>
            <RootNavigator />
          </ProfileProvider>
        </AuthProvider>
      </ThemeProvider>
    </GestureHandlerRootView>
  );
}

/**
 * Catches an invite link before the app can throw it away.
 *
 * Somebody tapping an invite link usually has no Gyan login yet, so they are sent straight to
 * the sign up screen and the address they arrived at is lost. This watches the address the app
 * was opened with and puts the token away first, so it is still there afterwards.
 */
function useInviteLink(session: unknown) {
  const url = Linking.useURL();
  const router = useRouter();

  useEffect(() => {
    let alive = true;
    void (async () => {
      const token = tokenFromUrl(url);
      if (token) {
        // The address itself is the invite link, so the app is already going to the joining
        // screen. Put the token away in case they have to sign up first, and do NOT send them
        // there as well: that would stack a second copy of the screen on top of the first.
        //
        // Putting it away and reading it back also have to happen in order. As two separate
        // effects the read raced the write and usually won, so the token looked as if it had
        // never arrived at all.
        await rememberInviteToken(token);
        return;
      }
      if (!session) return;
      // No token in the address, but one was put away earlier: they have signed in since
      // tapping the link, so take them to the joining screen now.
      const waiting = await peekInviteToken();
      if (alive && waiting) router.push('/join');
    })();
    return () => {
      alive = false;
    };
  }, [url, session, router]);
}

/**
 * Logged-out people only reach the (auth) screens. Logged-in people only reach (app).
 *
 * EXCEPT `(public)`, WHICH IS NEITHER, and is the only part of Gyan anybody can open without a
 * login at all. It holds one screen: a note somebody chose to share by link. It sits outside
 * both guards because it has to open for a stranger AND for a signed-in person checking their
 * own link -- and being its own group is what keeps the five-place navigation and every route
 * to another note off it, because the navigation lives inside `(app)`. See
 * src/app/(public)/_layout.tsx.
 *
 * AND ONE MORE EXCEPTION, and it is a deliberate one. Resetting a forgotten password happens in
 * two steps: the emailed code buys a session, then that session sets the new password. The
 * session appears half way through, so without `resettingPassword` this gate would swap the
 * screens underneath somebody mid-reset and hide whatever the second step had to say. The
 * flag holds the logged-out screens open until the reset has finished one way or the other.
 * See the note on `setPasswordWithCode` in src/lib/auth.tsx.
 */
function RootNavigator() {
  const { session, isLoading, resettingPassword } = useAuth();
  useInviteLink(session);
  // Wait until we know if the person is already logged in, so there is no flash of the wrong screen.
  if (isLoading) return null;

  return (
    <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: Colors.background } }}>
      <Stack.Protected guard={!!session && !resettingPassword}>
        <Stack.Screen name="(app)" />
      </Stack.Protected>
      <Stack.Protected guard={!session || resettingPassword}>
        <Stack.Screen name="(auth)" />
      </Stack.Protected>
      {/* No guard at all. A share link has to open for somebody who has never heard of Gyan. */}
      <Stack.Screen name="(public)" />
    </Stack>
  );
}
