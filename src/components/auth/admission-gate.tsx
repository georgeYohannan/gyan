import { Link } from 'expo-router';
import { useEffect, useState, type PropsWithChildren } from 'react';
import { View } from 'react-native';

import { Body } from '@/components/ui/body';
import { Button } from '@/components/ui/button';
import { GlassPanel } from '@/components/ui/glass-panel';
import { Heading } from '@/components/ui/heading';
import { Logo } from '@/components/ui/logo';
import { Screen } from '@/components/ui/screen';
import { TextButton } from '@/components/ui/text-button';
import { TextField } from '@/components/ui/text-field';
import { Colors, Spacing } from '@/constants/theme';
import { admitWithCode, amAdmitted, MESSAGES } from '@/lib/access-codes';
import { useAuth } from '@/lib/auth';
import { forgetAccessCode, takeAccessCode } from '@/lib/held-code';

/**
 * Asks for an access code when somebody signed in while Gyan was invite-only and has not used
 * one yet.
 *
 * WHY THIS SCREEN EXISTS AT ALL. Until 2 January the database simply REFUSED to make an account
 * without a code, which is a stronger gate and was unusable with Google. Google creates the
 * account on Supabase's servers; the only thing the database can see at that moment is an email
 * address; so the code had to be held against an address typed into a box beforehand and then
 * matched against whichever Google account the person picked. Two strings that had to agree,
 * entered minutes apart by somebody with no reason to think it mattered. The founder lost an
 * evening to it twice in one day.
 *
 * So the account is now made and left LOCKED, and this is the screen in front of it.
 * `20270102100000_born_locked.sql` carries the full reasoning.
 *
 * THIS SCREEN IS NOT THE GATE. The gate is five functions in the database that refuse a locked
 * account at every door -- creating anything, the side chat, seats, recording length, the
 * meeting bot. This is the part somebody can see and do something about. That is also why it
 * fails OPEN: if `amAdmitted` cannot be reached, the app opens, and a locked account still
 * cannot do a single thing. Failing the other way would hold a paying customer away from their
 * own notes because one network call went missing.
 *
 * WHERE IT SITS. After TwoFactorGate, before ConsentGate. Proving who you are comes first.
 * Agreeing to a recording notice comes after being let in, because being asked to agree to the
 * terms of an app you cannot enter is a strange thing to be asked.
 */
/** What the gate worked out, before any of it is written into the screen. */
type Decision = { admitted: boolean; code?: string; error?: string };

/**
 * THE HAPPY PATH NEVER SEES THIS SCREEN, and this function is why.
 *
 * The code was typed on the sign up form and put away before the page was handed to Google (see
 * src/lib/held-code.ts). So the first thing done on arrival is to look for it and spend it. If
 * that works the gate renders nothing at all, and the person goes straight to Home -- which, to
 * them, is simply "I pressed Continue with Google and I was in".
 *
 * The screen is for the cases where that did not happen: no code was typed, the device would
 * not remember it, or it has been used up since.
 *
 * It is out here, taking no state and setting none, so that the whole decision is one value the
 * effect can apply in one go -- and so it can be read without reading React.
 */
async function decide(userId: string | undefined): Promise<Decision> {
  if (!userId) return { admitted: true };
  if (await amAdmitted()) return { admitted: true };

  // TAKEN, not peeked at: this is the only automatic attempt that code will ever get. Leaving
  // it in storage would make every reload of this screen spend another of the ten tries an hour
  // the rate limit allows, until the app had locked the person out on their own behalf.
  const held = await takeAccessCode();
  if (held === undefined) return { admitted: false };

  const used = await admitWithCode(held);
  if (used.ok) return { admitted: true };

  // It still goes INTO THE BOX. A refused code is usually one with a typo in it and the person
  // is about to look at it; emptying the box in front of them would send them back to the email
  // it came from. It is simply not tried again for them without being asked.
  return { admitted: false, code: held, error: used.message };
}

export function AdmissionGate({ children }: PropsWithChildren) {
  const { session, signOut } = useAuth();
  const userId = session?.user.id;

  // undefined = still asking, true = in, false = show the screen.
  const [admitted, setAdmitted] = useState<boolean | undefined>(undefined);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | undefined>();

  useEffect(() => {
    // `alive` and the single `setState` below are not ceremony. Everything above happens over
    // the network, this component unmounts the moment it lets somebody in, and writing state
    // into an unmounted component is the kind of warning that gets ignored for months. Its
    // two siblings, ConsentGate and TwoFactorGate, each set state from inside the effect body;
    // this one gathers the answer first and applies it once, which is also why it is the only
    // one of the three that does not trip `react-hooks/set-state-in-effect`.
    let alive = true;
    void decide(userId).then((answer) => {
      if (!alive) return;
      if (answer.code !== undefined) setCode(answer.code);
      if (answer.error !== undefined) setError(answer.error);
      setAdmitted(answer.admitted);
    });
    return () => {
      alive = false;
    };
  }, [userId]);

  if (admitted === undefined) return null;
  if (admitted) return <>{children}</>;

  const submit = async () => {
    if (code.trim() === '') {
      setError(MESSAGES.wrongCode);
      return;
    }
    setBusy(true);
    setError(undefined);
    const used = await admitWithCode(code);
    setBusy(false);
    if (!used.ok) {
      setError(used.message);
      return;
    }
    await forgetAccessCode();
    setAdmitted(true);
  };

  return (
    <Screen testID="admission-gate">
      {/* The wordmark, not just the mark, and the same size the sign-up screen uses. Somebody
          arrives here seconds after leaving Gyan for Google, and the first thing they should
          see is that they are back in the right place. */}
      <Logo size={40} nameSize={32} withName />
      <Heading level={1}>One last step</Heading>
      <Body>
        Gyan is invite-only while we are testing. Enter the code you were sent and you are in.
      </Body>
      <GlassPanel style={{ gap: Spacing.three }}>
        <TextField
          testID="admission-code"
          label="Access code"
          value={code}
          // Upper-cased as it is typed, because every code is upper case and a phone keyboard
          // is not. The database tidies it too; this is so the box looks like the code on the
          // email the person is reading it off.
          onChangeText={(next) => {
            setCode(next.toUpperCase());
            setError(undefined);
          }}
          autoCapitalize="characters"
          autoCorrect={false}
          mono
          placeholder="GYAN-XXXXXXXXXX"
          error={error}
        />
        <Button
          testID="admission-submit"
          label="Let me in"
          loading={busy}
          onPress={() => void submit()}
        />
      </GlassPanel>
      {/* Outside the panel, as Sleek drew it: the panel is the one thing being done, and this
          is what to do when you cannot do it. */}
      <View style={{ alignItems: 'center' }}>
        <Link href="/waitlist" testID="admission-waitlist">
          <Body color="link">No code? Join the waitlist</Body>
        </Link>
      </View>
      {/* Pushed to the bottom and separated by a rule, because it is the only way off this
          screen and must be findable -- but it is not what anybody came here to do. */}
      <View style={{ flex: 1, justifyContent: 'flex-end', gap: Spacing.three }}>
        <View style={{ height: 1, backgroundColor: Colors.glassBorder }} />
        <TextButton
          testID="admission-sign-out"
          label="Sign out"
          onPress={() => {
            // The code goes with them. The next person to sign in on this device is not
            // necessarily the same person, and a code left lying about would be offered to them.
            void forgetAccessCode();
            void signOut();
          }}
        />
      </View>
    </Screen>
  );
}
