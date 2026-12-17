import { Stack } from 'expo-router';

import { Colors } from '@/constants/theme';

/**
 * The only part of Gyan that can be opened without a login.
 *
 * WHY IT IS ITS OWN GROUP. The root navigator has exactly two guarded groups: `(app)` for
 * somebody signed in and `(auth)` for somebody not. A shared page is neither -- it has to open
 * for a stranger AND for a signed-in person looking at their own link -- so putting it here
 * keeps it outside both guards.
 *
 * Being a separate group is also what keeps the five-place navigation, the sidebar and every
 * route to another note OFF this page. There is no layout above it that draws a tab bar,
 * because the tab bar lives in `(app)/_layout.tsx`. That is a structural answer to "a shared
 * page must have no way to reach other notes" rather than a careful one.
 */
export default function PublicLayout() {
  return (
    <Stack
      screenOptions={{ headerShown: false, contentStyle: { backgroundColor: Colors.background } }}
    />
  );
}
