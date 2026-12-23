import { View } from 'react-native';

import { HelpButton } from '@/components/help/help-button';
import { Body } from '@/components/ui/body';
import { Button } from '@/components/ui/button';
import { CollapsiblePanel } from '@/components/ui/collapsible-panel';
import { GlassPanel } from '@/components/ui/glass-panel';
import { Heading } from '@/components/ui/heading';
import { Screen } from '@/components/ui/screen';
import { Skeleton } from '@/components/ui/skeleton';
import { STATUSES, StatusBadge } from '@/components/ui/status-badge';
import { TextButton } from '@/components/ui/text-button';
import { TextField } from '@/components/ui/text-field';
import { Fonts, Spacing } from '@/constants/theme';
import { redirectAddress } from '@/lib/google-sign-in';

/** Builders only: shows every design piece in every state. Not a real app screen. */
export default function DesignScreen() {
  return (
    <Screen>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: Spacing.three }}>
        <View style={{ flex: 1 }}>
          <Heading level={1}>Design</Heading>
        </View>
        <HelpButton helpId="design" />
      </View>
      <Body color="textSecondary">Every piece of the Gyan look, in every state. Fake data only.</Body>

      <GlassPanel>
        <Heading level={3}>Text</Heading>
        <Heading level={2}>Heading in Schibsted Grotesk</Heading>
        <Body>Body text in IBM Plex Sans. It is easy to read on dark navy.</Body>
        <Body color="textSecondary">Quiet body text for hints.</Body>
        <Body color="link">A light blue link</Body>
      </GlassPanel>

      <GlassPanel>
        <Heading level={3}>Buttons</Heading>
        <Body small color="textSecondary">Default (the one glowing focal point)</Body>
        <Button label="Primary" />
        <Button label="Secondary" variant="secondary" />
        <Button label="Record" variant="record" />
        <Body small color="textSecondary">Round (the Record screen&apos;s one control)</Body>
        <Button label="Record" variant="record" round />
        <Button label="Record" variant="record" round disabled />
        <Body small color="textSecondary">Pressed</Body>
        <Button label="Primary pressed" glow={false} forcePressed />
        <Button label="Secondary pressed" variant="secondary" forcePressed />
        <Button label="Record pressed" variant="record" forcePressed />
        <Body small color="textSecondary">Disabled</Body>
        <Button label="Primary disabled" disabled />
        <Button label="Secondary disabled" variant="secondary" disabled />
        <Button label="Record disabled" variant="record" disabled />
        <Body small color="textSecondary">Loading</Body>
        <Button label="Saving" loading />
        <Button label="Saving" variant="secondary" loading />
        <Body small color="textSecondary">Error</Body>
        <Body color="danger">Could not save. Check your internet and try again.</Body>
        <Button label="Try again" variant="secondary" />
        <Body small color="textSecondary">
          Words, not a pill, for the escape hatch under a button somebody actually came to press
        </Body>
        <TextButton label="Send another code" onPress={() => {}} />
        <TextButton label="Send another code" onPress={() => {}} disabled />
      </GlassPanel>

      <GlassPanel>
        <Heading level={3}>Text fields</Heading>
        <TextField label="Default" placeholder="Type here" />
        <TextField label="With a hint" placeholder="Type here" hint="At least 12 characters." />
        <TextField label="Password" defaultValue="a-long-fake-password" revealable />
        <TextField label="Disabled" placeholder="You cannot type here" disabled />
        <TextField label="Error" defaultValue="not-an-email" error="That does not look like an email address." />
      </GlassPanel>

      <CollapsiblePanel title="Folding panel, shut" summary="What is in here, so a shut one still answers">
        <Body small color="textSecondary">
          The contents. Folded panels are for a screen long enough that its shape cannot be seen,
          and the summary above is what stops folding from being hiding.
        </Body>
      </CollapsiblePanel>

      <CollapsiblePanel title="Folding panel, open" summary="The same thing, opened" openAtFirst>
        <Body small color="textSecondary">The contents.</Body>
      </CollapsiblePanel>

      <GlassPanel>
        <Heading level={3}>Status badges</Heading>
        <View style={{ gap: Spacing.two }}>
          {STATUSES.map((s) => (
            <StatusBadge key={s} status={s} />
          ))}
        </View>
      </GlassPanel>

      {/* ------------------------------------------------------------------------------- */}
      {/* NOT a design piece. It is here because this is the only screen builders open, and  */}
      {/* because the thing it prints is invisible everywhere else and breaks Google sign in */}
      {/* silently when it is wrong. See the long note on `redirectAddress`.                 */}
      {/* ------------------------------------------------------------------------------- */}
      <GlassPanel>
        <Heading level={3}>Where Google sends you back</Heading>
        <Body small color="textSecondary">
          This exact address has to be in the Supabase dashboard, under Authentication, URL
          Configuration, Redirect URLs. If it is not, signing in with Google works right up
          until you grant access and then lands on a page that cannot load.
        </Body>
        <Body selectable style={{ fontFamily: Fonts.mono }}>
          {redirectAddress() || 'Gyan cannot work this out here.'}
        </Body>
        <Body small color="textSecondary">
          An address starting exp:// means this is Expo Go, and it is your laptop&apos;s address
          on this network — it changes when the network does. A development build gets the
          stable gyan:// instead.
        </Body>
      </GlassPanel>

      <GlassPanel>
        <Heading level={3}>Loading skeleton</Heading>
        <Skeleton height={20} width="60%" />
        <Skeleton />
        <Skeleton width="85%" />
      </GlassPanel>
    </Screen>
  );
}
