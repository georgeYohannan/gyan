import { Stack } from 'expo-router';

import { Colors } from '@/constants/theme';

/** The New note tab's own stack: the choices, Meeting link, Record meeting and Upcoming meetings. */
export default function NewNoteStackLayout() {
  return <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: Colors.background } }} />;
}
