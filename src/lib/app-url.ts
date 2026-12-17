/**
 * Where Gyan is being served from, which is what a share link has to be built on.
 *
 * ON THE WEB THE BROWSER ALREADY KNOWS, so that is what is used: a link made on
 * `http://localhost:8081` points at localhost and a link made on the real site points at the
 * real site, with nothing to configure and nothing to get out of step.
 *
 * ON A PHONE THERE IS NO SUCH THING. The app is not served from an address at all, so it has
 * to be told one, and a link made on a phone has to point at the web app because that is the
 * only place a person with no Gyan login can open anything. `EXPO_PUBLIC_GYAN_WEB_URL` is that
 * setting, and `FALLBACK` is where Gyan really is today -- the same shape as `APP_URL_FALLBACK`
 * in the server functions, and for the same reason: a missing setting should make a slightly
 * wrong link rather than no link at all.
 */
import { Platform } from 'react-native';

/** Where Gyan's web app lives today. Changing the deployment means changing this or the setting. */
export const FALLBACK = 'https://gyan.expo.app';

/** The address a share link is built on. No trailing slash. */
export function appBaseUrl(): string {
  if (Platform.OS === 'web' && typeof window !== 'undefined' && window.location?.origin) {
    return window.location.origin.replace(/\/+$/, '');
  }
  const configured = process.env.EXPO_PUBLIC_GYAN_WEB_URL;
  return (configured && configured.trim() ? configured.trim() : FALLBACK).replace(/\/+$/, '');
}
