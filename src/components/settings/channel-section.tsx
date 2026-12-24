import { useState } from 'react';
import { View } from 'react-native';

import { Body } from '@/components/ui/body';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { HelpButton } from '@/components/help/help-button';
import { GlassPanel } from '@/components/ui/glass-panel';
import { Heading } from '@/components/ui/heading';
import { Pressable } from '@/components/ui/pressable';
import { Section } from '@/components/ui/section';
import { SettingRow } from '@/components/ui/setting-row';
import { TextField } from '@/components/ui/text-field';
import { ToggleRow } from '@/components/ui/toggle-row';
import { MinTouchTarget, Spacing } from '@/constants/theme';
import {
  connectSlack,
  disconnectChannel,
  saveTeamsAddress,
  setAutoPost,
  type ChannelSettings,
  type ChannelState,
} from '@/lib/channels';

/**
 * The four steps somebody follows in Teams, which have no equivalent on the Slack side.
 *
 * MICROSOFT RETIRED THE SIMPLE ROUTE. Their developer blog says Office 365 Connectors -- the old
 * "Incoming Webhook" every tutorial describes -- were "progressively disabled" between 18 and 22
 * May 2026 and "will no longer function". The replacement is a Workflows webhook the customer
 * makes themselves, which is why Teams asks for four clicks where Slack asks for one. The screen
 * says so rather than leaving somebody to wonder why one service is harder than the other.
 */
const TEAMS_STEPS = [
  'In Microsoft Teams, open Workflows from the apps on the left.',
  'Search for the template called "Send webhook alerts to a channel".',
  'Pick the team and the channel you want notes posted into, and press Save.',
  'Copy the web address it gives you, and paste it below.',
];

const AUTO_NOTE = 'Every finished note goes to this channel, with nobody pressing anything.';
const OWNER_ONLY = 'Only the account owner can change this.';

function SlackPanel({
  settings,
  isOwner,
  onChanged,
}: {
  settings: ChannelSettings;
  isOwner: boolean;
  onChanged: () => void;
}) {
  const [busy, setBusy] = useState<string | undefined>();
  const [problem, setProblem] = useState<string | undefined>();
  const [asking, setAsking] = useState(false);

  const connect = async () => {
    setBusy('connect');
    setProblem(undefined);
    const answer = await connectSlack();
    if (!answer.ok) setProblem(answer.message);
    setBusy(undefined);
  };

  const toggleAuto = async (on: boolean) => {
    setBusy('auto');
    setProblem(undefined);
    const answer = await setAutoPost('slack', on);
    if (!answer.ok) setProblem(answer.message);
    onChanged();
    setBusy(undefined);
  };

  const disconnect = async () => {
    setAsking(false);
    setBusy('disconnect');
    const answer = await disconnectChannel('slack');
    if (!answer.ok) setProblem(answer.message);
    onChanged();
    setBusy(undefined);
  };

  return (
    <GlassPanel style={{ gap: Spacing.three }} testID="channel-slack">
      <Heading level={3}>Slack</Heading>

      {!settings.connected ? (
        <>
          <Body>Post a note&rsquo;s summary into a Slack channel.</Body>
          <Button
            testID="channel-slack-connect"
            label="Connect Slack"
            loading={busy === 'connect'}
            disabled={!isOwner || !!busy}
            onPress={connect}
          />
          {/* The honest reassurance, and it is worth the line: "connect your Slack" sounds like a
              far bigger ask than one write-only permission actually is. */}
          <Body small color="textSecondary">
            Slack asks you which channel. gyan cannot read anything in Slack &mdash; not a
            message, not a channel list, not who is in one.
          </Body>
          {!isOwner ? (
            <Body small color="textSecondary">
              {OWNER_ONLY}
            </Body>
          ) : null}
        </>
      ) : (
        <>
          <SettingRow
            value={settings.postingTo}
            note="Where notes are posted"
            testID="channel-slack-where"
          />
          <ToggleRow
            label="Post automatically when a note is ready"
            note={AUTO_NOTE}
            value={settings.autoPost}
            onChange={toggleAuto}
            saving={busy === 'auto'}
            // A member sees the switch and the reason it will not move, rather than one that
            // silently does nothing -- the shape the recap settings already use.
            lockedReason={isOwner ? undefined : OWNER_ONLY}
          />
          <Button
            testID="channel-slack-disconnect"
            label="Disconnect"
            variant="secondary"
            loading={busy === 'disconnect'}
            disabled={!isOwner || !!busy}
            onPress={() => setAsking(true)}
          />
        </>
      )}

      {problem ? (
        <Body small color="danger" accessibilityRole="alert" testID="channel-slack-problem">
          {problem}
        </Body>
      ) : null}

      <ConfirmDialog
        visible={asking}
        title="Disconnect Slack?"
        message="Notes will stop going to that channel."
        details={[
          'Nothing already posted is removed. gyan cannot delete a message it has sent.',
          'You can connect again whenever you like, and pick any channel.',
        ]}
        confirmLabel="Disconnect"
        onConfirm={disconnect}
        onCancel={() => setAsking(false)}
        testIDPrefix="channel-slack-confirm"
      />
    </GlassPanel>
  );
}

function TeamsPanel({
  settings,
  isOwner,
  onChanged,
}: {
  settings: ChannelSettings;
  isOwner: boolean;
  onChanged: () => void;
}) {
  const [busy, setBusy] = useState<string | undefined>();
  const [problem, setProblem] = useState<string | undefined>();
  const [asking, setAsking] = useState(false);
  const [showSteps, setShowSteps] = useState(false);
  const [address, setAddress] = useState('');
  const [label, setLabel] = useState('');

  const save = async () => {
    setBusy('save');
    setProblem(undefined);
    const answer = await saveTeamsAddress(address.trim(), label.trim());
    if (!answer.ok) {
      setProblem(answer.message);
    } else {
      // Cleared ON SUCCESS ONLY. A box that empties on a refusal makes somebody paste a long
      // address again just to find out what was wrong with it.
      setAddress('');
      setLabel('');
      onChanged();
    }
    setBusy(undefined);
  };

  const toggleAuto = async (on: boolean) => {
    setBusy('auto');
    setProblem(undefined);
    const answer = await setAutoPost('teams', on);
    if (!answer.ok) setProblem(answer.message);
    onChanged();
    setBusy(undefined);
  };

  const disconnect = async () => {
    setAsking(false);
    setBusy('disconnect');
    const answer = await disconnectChannel('teams');
    if (!answer.ok) setProblem(answer.message);
    onChanged();
    setBusy(undefined);
  };

  return (
    <GlassPanel style={{ gap: Spacing.three }} testID="channel-teams">
      <Heading level={3}>Microsoft Teams</Heading>

      {!settings.connected ? (
        <>
          <Body>Post a note&rsquo;s summary into a Teams channel.</Body>
          <Body small color="textSecondary">
            Teams takes a few more steps than Slack, because Microsoft switched off the simple way
            of doing this in May 2026. You make the connection in Teams and paste its address here.
          </Body>

          <Pressable
            testID="channel-teams-steps"
            accessibilityRole="button"
            accessibilityState={{ expanded: showSteps }}
            aria-expanded={showSteps}
            accessibilityLabel="How do I get the address?"
            onPress={() => setShowSteps((open) => !open)}
            style={{ minHeight: MinTouchTarget, justifyContent: 'center' }}>
            <Body small color="link">
              {showSteps ? 'Hide the steps' : 'How do I get the address?'}
            </Body>
          </Pressable>

          {showSteps ? (
            <View style={{ gap: Spacing.one }} testID="channel-teams-steps-open">
              {TEAMS_STEPS.map((step, at) => (
                <Body key={step} small color="textSecondary">
                  {`${at + 1}. ${step}`}
                </Body>
              ))}
            </View>
          ) : null}

          <TextField
            label="Paste the address from Teams"
            placeholder="https://....environment.api.powerplatform.com/..."
            value={address}
            onChangeText={setAddress}
            autoCapitalize="none"
            editable={isOwner && !busy}
            testID="channel-teams-address"
          />
          <TextField
            label="What to call it here"
            placeholder="Sales channel"
            value={label}
            onChangeText={setLabel}
            editable={isOwner && !busy}
            testID="channel-teams-label"
          />
          <Button
            testID="channel-teams-save"
            label="Save"
            loading={busy === 'save'}
            disabled={!isOwner || !!busy || address.trim() === ''}
            onPress={save}
          />
          {!isOwner ? (
            <Body small color="textSecondary">
              {OWNER_ONLY}
            </Body>
          ) : null}
        </>
      ) : (
        <>
          <SettingRow
            value={settings.postingTo}
            note="Where notes are posted"
            testID="channel-teams-where"
          />
          <ToggleRow
            label="Post automatically when a note is ready"
            note={AUTO_NOTE}
            value={settings.autoPost}
            onChange={toggleAuto}
            saving={busy === 'auto'}
            lockedReason={isOwner ? undefined : OWNER_ONLY}
          />
          {/* The one thing about Teams worth knowing after it is connected, said here rather
              than left as a surprise in the channel. */}
          <Body small color="textSecondary">
            In Teams the post shows under Microsoft&rsquo;s own Workflows name rather than
            gyan&rsquo;s. That is Microsoft&rsquo;s rule for this kind of connection, not a
            setting.
          </Body>
          <Button
            testID="channel-teams-disconnect"
            label="Disconnect"
            variant="secondary"
            loading={busy === 'disconnect'}
            disabled={!isOwner || !!busy}
            onPress={() => setAsking(true)}
          />
        </>
      )}

      {problem ? (
        <Body small color="danger" accessibilityRole="alert" testID="channel-teams-problem">
          {problem}
        </Body>
      ) : null}

      <ConfirmDialog
        visible={asking}
        title="Disconnect Microsoft Teams?"
        message="Notes will stop going to that channel."
        details={[
          'Nothing already posted is removed.',
          'The workflow stays in Teams. Delete it there if you want it gone.',
        ]}
        confirmLabel="Disconnect"
        onConfirm={disconnect}
        onCancel={() => setAsking(false)}
        testIDPrefix="channel-teams-confirm"
      />
    </GlassPanel>
  );
}

/** Both channels, under one heading on Settings → Integrations. */
export function ChannelSection({
  channels,
  onChanged,
}: {
  channels: ChannelState | undefined;
  onChanged: () => void;
}) {
  if (!channels) return null;
  return (
    /*
     * `right` is the slot Section already documents for "one small button", so the help button
     * goes there rather than anywhere new.
     *
     * THE `channels` HELP ENTRY HAS EXISTED SINCE PROMPT 22 AND NOTHING IN THE APP COULD OPEN IT
     * -- 48 lines of help text and four generated screenshots that nobody could reach. Found by
     * the second audit on 2026-12-22. `HelpButton` returns nothing at all for an id it does not
     * know, which is also how `helpId="transcript"` pointed at a help entry that never existed
     * for weeks before prompt 20 caught it: a mismatch is silent in both directions. There is
     * now a test that every id in the app resolves to a real entry.
     */
    <Section
      title="Post summaries to a channel"
      hint="When a note is ready, put its summary and to-dos into a Slack or Microsoft Teams channel. Nothing is posted without somebody pressing Post, unless the account owner turns automatic posting on."
      right={<HelpButton helpId="channels" label="Help with Slack and Teams" />}
    >
      <View style={{ gap: Spacing.three }}>
        <SlackPanel settings={channels.slack} isOwner={channels.isOwner} onChanged={onChanged} />
        <TeamsPanel settings={channels.teams} isOwner={channels.isOwner} onChanged={onChanged} />
      </View>
    </Section>
  );
}
