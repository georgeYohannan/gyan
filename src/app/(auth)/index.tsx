import { Redirect } from 'expo-router';

import { noteAuthReturn } from '@/lib/auth-return';

/**
 * A logged-out person who opens the bare address (/) lands on the Log in screen.
 *
 * IT READS THE ADDRESS FIRST, and that is not tidiness. `/` is also where Google sends somebody
 * back to, and when the sign in failed the reason is in the address. The redirect below is a
 * client-side navigation, which replaces the address and takes the reason with it -- so it is
 * read here, during render, before the redirect runs. An effect would be too late.
 */
export default function AuthIndex() {
  noteAuthReturn();
  return <Redirect href="/log-in" />;
}
