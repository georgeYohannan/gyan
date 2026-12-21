import { useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';

import { BackLink } from '@/components/ui/back-link';
import { Body } from '@/components/ui/body';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { GlassPanel } from '@/components/ui/glass-panel';
import { Heading } from '@/components/ui/heading';
import { NavRow } from '@/components/ui/nav-row';
import { Pressable } from '@/components/ui/pressable';
import { Screen } from '@/components/ui/screen';
import { ChannelSection } from '@/components/settings/channel-section';
import { Section } from '@/components/ui/section';
import { SettingRow } from '@/components/ui/setting-row';
import { Skeleton } from '@/components/ui/skeleton';
import { TextField } from '@/components/ui/text-field';
import { TickBox } from '@/components/ui/tick-box';
import { ToggleRow } from '@/components/ui/toggle-row';
import { Colors, Radius, Spacing } from '@/constants/theme';
import {
  AUTO_JOIN_CONSENT_LINES,
  AUTO_JOIN_CONSENT_TICK,
  AUTO_JOIN_CONSENT_TITLE,
  BOT_CONSENT_STATUS,
} from '@/content/bot-consent';
import {
  connectCalendar,
  disconnectCalendar,
  getCalendar,
  MESSAGES,
  OUTCOME_MESSAGE,
  PROVIDER_LABEL,
  RULE_LABEL,
  RULE_NOTE,
  RULES,
  saveRules,
  type CalendarConnection,
  type Rule,
} from '@/lib/calendar';
import {
  OUTCOME_MESSAGE as CHANNEL_OUTCOME,
  getChannels,
  type ChannelState,
} from '@/lib/channels';
import { getBotSettings, MESSAGES as BOT_MESSAGES, saveBotName, type BotSettings } from '@/lib/meeting-bot';

type Load =
  | { state: 'loading' }
  | { state: 'error'; message: string }
  | { state: 'ready' };

/**
 * Settings > Integrations: connect a calendar, and say which meetings Gyan may join by itself.
 *
 * THE SHAPE OF THIS PAGE IS AN ARGUMENT. There are two things on it and they are not equal: what
 * is connected, and what Gyan is allowed to do with it. The second is the consequential one -- a
 * rule here can put a notetaker into a meeting the person never looked at -- so the rules sit in
 * their own named group below the connection rather than as three more rows in one box, and the
 * safest of them is both first and the default.
 *
 * The rules are a reversal of a written decision (docs/decisions.md, 2026-11-21, reversed
 * 2026-12-03 on the founder's instruction). The screen does not hide that: choosing anything
 * other than the safe default asks for a confirmation, once, with five lines that say plainly what
 * is being given up. Nothing broad can be chosen without it, and the database refuses it too.
 *
 * The bot's name lives here as well. It has been saveable in the database since prompt 14 with no
 * screen anywhere to do it from, and this is the page where "what the people in my meetings see"
 * is already the question being answered.
 */
export default function IntegrationsScreen() {
  // The sign-in sends the browser back here with a word saying how it went.
  const params = useLocalSearchParams<{ calendar?: string; channel?: string }>();
  const [outcome, setOutcome] = useState<string | undefined>();

  const [load, setLoad] = useState<Load>({ state: 'loading' });
  const [connection, setConnection] = useState<CalendarConnection>();
  const [bot, setBot] = useState<BotSettings>();

  const [busy, setBusy] = useState<string>();
  const [problem, setProblem] = useState<string>();
  const [saved, setSaved] = useState<string>();

  // The rules, held here while they are being edited so the whole group saves as one thing.
  const [rule, setRule] = useState<Rule>('chosen');
  const [skipWords, setSkipWords] = useState('');
  const [skipInternal, setSkipInternal] = useState(false);
  const [confirmed, setConfirmed] = useState(false);

  const [nameDraft, setNameDraft] = useState('');
  const [nameProblem, setNameProblem] = useState<string>();
  const [asking, setAsking] = useState(false);
  const [channels, setChannels] = useState<ChannelState | undefined>();

  const refresh = useCallback(() => {
    setLoad({ state: 'loading' });
    // Three reads at once, and TWO OF THEM ARE ALLOWED TO FAIL. The calendar is this page's
    // reason to exist; the bot settings and the channels are extra, and one of them being
    // unreadable must not leave the whole page saying it is broken.
    Promise.all([
      getCalendar(),
      getBotSettings().catch(() => undefined),
      getChannels().catch(() => undefined),
    ])
      .then(([mine, botSettings, channelSettings]) => {
        setConnection(mine);
        setBot(botSettings);
        setChannels(channelSettings);
        if (mine) {
          setRule(mine.rule);
          setSkipWords(mine.skipWords.join(', '));
          setSkipInternal(mine.skipWithoutOutsideGuests);
          setConfirmed(mine.hasConsent);
        }
        setNameDraft(botSettings?.botName ?? '');
        setLoad({ state: 'ready' });
      })
      .catch((e: Error) => setLoad({ state: 'error', message: e.message || MESSAGES.loadProblem }));
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  useEffect(() => {
    const word = typeof params.calendar === 'string' ? params.calendar : '';
    if (word === '') return;
    setOutcome(OUTCOME_MESSAGE[word] ?? OUTCOME_MESSAGE.failed);
    // A connection was just made or just refused, so what is on screen is out of date.
    if (word === 'connected') refresh();
  }, [params.calendar, refresh]);

  // The same shape again for Slack, under its own word in the address so the two cannot be
  // mistaken for each other -- `?calendar=connected` and `?channel=connected` say different
  // things and land on the same screen.
  useEffect(() => {
    const word = typeof params.channel === 'string' ? params.channel : '';
    if (word === '') return;
    setOutcome(CHANNEL_OUTCOME[word] ?? CHANNEL_OUTCOME.failed);
    if (word === 'connected') refresh();
  }, [params.channel, refresh]);

  async function connect(which: 'google' | 'microsoft') {
    setBusy(which);
    setProblem(undefined);
    const result = await connectCalendar(which);
    setBusy(undefined);
    if (!result.ok) setProblem(result.message ?? MESSAGES.connectProblem);
  }

  async function saveTheRules(next: {
    rule?: Rule;
    words?: string;
    internal?: boolean;
    consenting?: boolean;
  }) {
    const wanted = next.rule ?? rule;
    const words = (next.words ?? skipWords)
      .split(',')
      .map((w) => w.trim())
      .filter((w) => w !== '');
    const internal = next.internal ?? skipInternal;

    setBusy('rules');
    setProblem(undefined);
    setSaved(undefined);
    const result = await saveRules({
      rule: wanted,
      skipWords: words,
      skipWithoutOutsideGuests: internal,
      consenting: next.consenting,
    });
    setBusy(undefined);

    if (!result.ok) {
      // Put EVERYTHING back to what the server still has, rather than showing a setting that is
      // not really set. The tick especially: leaving it ticked when the consent did not save
      // would show somebody a confirmation they have not actually given.
      if (connection) {
        setRule(connection.rule);
        setSkipInternal(connection.skipWithoutOutsideGuests);
        setConfirmed(connection.hasConsent);
      }
      setProblem(result.message);
      return;
    }
    if (result.connection) {
      setConnection(result.connection);
      setConfirmed(result.connection.hasConsent);
    }
    setSaved('Saved');
  }

  /**
   * Choosing a rule.
   *
   * A broad rule cannot be chosen until the box below is ticked. Rather than refusing the press
   * and saying why, the choice is held: the rule shows as chosen, the confirmation appears, and
   * nothing is saved until it is ticked. Pressing a thing and having nothing happen is the worse
   * of the two.
   */
  function chooseRule(next: Rule) {
    setRule(next);
    setSaved(undefined);
    if (next === 'chosen' || confirmed) {
      void saveTheRules({ rule: next });
      return;
    }
    setProblem(undefined);
  }

  async function tickConsent() {
    setConfirmed(true);
    await saveTheRules({ consenting: true });
  }

  async function saveName() {
    setNameProblem(undefined);
    setBusy('name');
    try {
      const name = await saveBotName(nameDraft);
      setBot((b) => (b ? { ...b, botName: name } : b));
      setSaved('Saved');
    } catch (e) {
      setNameProblem((e as Error).message);
    } finally {
      setBusy(undefined);
    }
  }

  async function disconnect() {
    setBusy('disconnect');
    setProblem(undefined);
    const result = await disconnectCalendar();
    setBusy(undefined);
    setAsking(false);
    if (!result.ok) {
      setProblem(result.message ?? MESSAGES.disconnectProblem);
      return;
    }
    setConnection(undefined);
    setOutcome('Your calendar is disconnected.');
  }

  const switchedOff = !!bot && !bot.enabled && (!connection || !connection.botEnabled);
  // A broad rule is showing but has never been confirmed. The confirmation is what is in the way.
  const needsConsent = rule !== 'chosen' && !confirmed;

  return (
    <Screen testID="integrations-screen">
      <BackLink label="Settings" href="/settings" helpId="settingsIntegrations" />
      <Heading level={1}>Integrations</Heading>

      {load.state === 'loading' ? (
        <GlassPanel accessibilityLabel="Loading your integrations">
          <Skeleton width="70%" height={18} />
          <Skeleton width="50%" />
          <Skeleton width="60%" />
        </GlassPanel>
      ) : null}

      {load.state === 'error' ? (
        <GlassPanel>
          <Heading level={3}>Gyan could not load this</Heading>
          <Body>{load.message}</Body>
          <View style={{ alignSelf: 'flex-start' }}>
            <Button label="Try again" variant="secondary" onPress={refresh} />
          </View>
        </GlassPanel>
      ) : null}

      {load.state === 'ready' ? (
        <>
          {/* What just happened, when the person has come back from a sign-in. First on the
              page, because it is the answer to the thing they just did. */}
          {outcome ? (
            <GlassPanel strong accessibilityLabel="What just happened">
              <Body accessibilityLiveRegion="polite">{outcome}</Body>
            </GlassPanel>
          ) : null}

          {/* THE SWITCH. Nothing on this page can schedule anything while it is off, so saying so
              comes before offering a Connect button that would lead nowhere. */}
          {switchedOff ? (
            <GlassPanel testID="integrations-switched-off">
              <Heading level={3}>{MESSAGES.notEnabled}</Heading>
              <Body>{MESSAGES.notEnabledWhy}</Body>
            </GlassPanel>
          ) : null}

          {/* ------------------------------------------------------------------ */}
          {/* The connection                                                      */}
          {/* ------------------------------------------------------------------ */}
          {!connection ? (
            <Section
              title="Your calendar"
              hint="Gyan reads the meetings in your calendar so it can send a notetaker to the ones you choose. It can only read them, never change them."
            >
              <GlassPanel>
                <Body>
                  Gyan will be able to see the title, the time, the video link and who is invited,
                  for meetings in the next four weeks. It keeps none of it: nothing about a meeting
                  is saved except which ones you turn on.
                </Body>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two }}>
                  <Button
                    testID="integrations-connect-google"
                    label="Connect Google Calendar"
                    loading={busy === 'google'}
                    disabled={switchedOff || !!busy}
                    onPress={() => connect('google')}
                  />
                  <Button
                    testID="integrations-connect-microsoft"
                    label="Connect Outlook"
                    variant="secondary"
                    loading={busy === 'microsoft'}
                    disabled={switchedOff || !!busy}
                    onPress={() => connect('microsoft')}
                  />
                </View>
                {problem ? (
                  <Body small color="danger" accessibilityRole="alert">
                    {problem}
                  </Body>
                ) : null}
              </GlassPanel>
            </Section>
          ) : (
            <>
              <Section title="Your calendar">
                <GlassPanel strong accessibilityLabel="The calendar you have connected">
                  <SettingRow
                    testID="integrations-connected"
                    // The service leads and the address goes in the note. Together on one line
                    // they broke mid-address at 390 ("sam.carter@example.co / m"), which looks
                    // like a bug rather than a wrap.
                    value={PROVIDER_LABEL[connection.provider]}
                    note={
                      connection.status === 'connected'
                        ? `${connection.connectedEmail}. Gyan can read your meetings but not change them.`
                        : `${connection.connectedEmail}. ${MESSAGES.disconnected}`
                    }
                    action={
                      connection.status === 'connected' ? (
                        <Button
                          testID="integrations-disconnect"
                          label="Disconnect"
                          variant="secondary"
                          disabled={!!busy}
                          onPress={() => setAsking(true)}
                        />
                      ) : (
                        <Button
                          testID="integrations-reconnect"
                          label="Connect again"
                          loading={busy === connection.provider}
                          disabled={!!busy}
                          onPress={() => connect(connection.provider)}
                        />
                      )
                    }
                  />
                  {connection.status === 'disconnected' && connection.provider === 'google' ? (
                    <Body small color="textSecondary">
                      {MESSAGES.disconnectedWhyGoogle}
                    </Body>
                  ) : null}
                </GlassPanel>

                <View>
                  <NavRow
                    testID="integrations-row-upcoming"
                    title="Upcoming meetings"
                    summary="See what is coming, and turn single meetings on or off."
                    href="/upcoming"
                    divider={false}
                  />
                </View>
              </Section>

              {/* ---------------------------------------------------------------- */}
              {/* What Gyan may do by itself. The consequential half of the page.   */}
              {/* ---------------------------------------------------------------- */}
              <Section
                title="When Gyan joins by itself"
                hint="Whatever you choose here, you can always turn a single meeting on or off in Upcoming meetings."
              >
                <GlassPanel>
                  {/* A radiogroup, for the reason set out on the same wrapper in
                      `settings/security.tsx`: loose radios are unrelated controls to
                      anybody listening to the screen. */}
                  <View
                    accessibilityRole="radiogroup"
                    aria-label="When Gyan joins by itself"
                    accessibilityLabel="When Gyan joins by itself"
                    style={{ gap: Spacing.two }}>
                    {RULES.map((option) => (
                      <RuleChoice
                        key={option}
                        option={option}
                        chosen={rule === option}
                        disabled={!!busy || connection.status !== 'connected'}
                        onChoose={() => chooseRule(option)}
                      />
                    ))}
                  </View>
                </GlassPanel>

                {/* The confirmation, shown only when a broad rule has been picked and never
                    confirmed. It is not a dialog: these five lines are the whole argument
                    against this feature and they deserve to be read on the page, not dismissed. */}
                {needsConsent ? (
                  <GlassPanel strong testID="integrations-consent-panel">
                    <Heading level={3}>{AUTO_JOIN_CONSENT_TITLE}</Heading>
                    {AUTO_JOIN_CONSENT_LINES.map((line) => (
                      <Body key={line}>{line}</Body>
                    ))}
                    <Pressable
                      testID="integrations-consent"
                      accessibilityRole="checkbox"
                      accessibilityState={{ checked: confirmed }}
                      // Phones read accessibilityState; the web reads nothing from it. The other
                      // tick box in this same file already passed both and said so in a comment,
                      // and this one -- the auto-join consent, the fourth of Gyan's four consent
                      // boxes -- was missed. Found 2026-12-14.
                      aria-checked={confirmed}
                      accessibilityLabel={AUTO_JOIN_CONSENT_TICK}
                      onPress={tickConsent}
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: Spacing.two,
                        paddingVertical: Spacing.two,
                      }}
                    >
                      <TickBox checked={confirmed} />
                      <Body>{AUTO_JOIN_CONSENT_TICK}</Body>
                    </Pressable>
                    <Body small color="textSecondary">
                      {BOT_CONSENT_STATUS} wording: a lawyer has not checked these words yet.
                    </Body>
                  </GlassPanel>
                ) : null}

                {/* The brakes. Under the rules, because they only mean anything once a rule is
                    doing something, and they only ever reduce what is recorded. */}
                <GlassPanel>
                  <Heading level={3}>Meetings to leave alone</Heading>
                  <View style={{ gap: Spacing.one }}>
                    <TextField
                      testID="integrations-skip-words"
                      label="Skip meetings whose title contains"
                      value={skipWords}
                      autoCapitalize="none"
                      autoCorrect={false}
                      placeholder="private, 1:1, interview"
                      disabled={!!busy}
                      onChangeText={(text) => {
                        setSkipWords(text);
                        setSaved(undefined);
                      }}
                      onBlur={() => void saveTheRules({ words: skipWords })}
                    />
                    <Body small color="textSecondary">
                      Separate words with commas. Capital letters make no difference.
                    </Body>
                  </View>

                  <ToggleRow
                    label="Skip meetings with no outside guests"
                    note={`On means Gyan leaves meetings alone when everybody invited uses the same email ending as you (${domainOf(connection.connectedEmail)}).`}
                    value={skipInternal}
                    saving={busy === 'rules'}
                    onChange={(next) => {
                      setSkipInternal(next);
                      void saveTheRules({ internal: next });
                    }}
                  />
                  <View testID="integrations-skip-no-guests" />
                </GlassPanel>

                {problem ? (
                  <Body small color="danger" accessibilityRole="alert">
                    {problem}
                  </Body>
                ) : null}
                {saved && !problem ? (
                  <Body small color="success" accessibilityLiveRegion="polite">
                    {saved}
                  </Body>
                ) : null}
              </Section>
            </>
          )}

          {/* ------------------------------------------------------------------ */}
          {/* What the people in the meeting see.                                 */}
          {/* ------------------------------------------------------------------ */}
          <Section
            title="What people in the meeting see"
            hint={MESSAGES.visibleToEveryone}
          >
            <GlassPanel>
              <View style={{ gap: Spacing.one }}>
                <TextField
                  testID="integrations-bot-name"
                  label="The notetaker's name in the call"
                  value={nameDraft}
                  placeholder={bot?.effectiveName ?? 'gyan Notetaker'}
                  disabled={!!busy || bot?.isOwner === false}
                  error={nameProblem}
                  onChangeText={(text) => {
                    setNameDraft(text);
                    setNameProblem(undefined);
                    setSaved(undefined);
                  }}
                  onBlur={() => {
                    if (bot?.isOwner === false) return;
                    if (nameDraft.trim() === (bot?.botName ?? '')) return;
                    void saveName();
                  }}
                />
                <Body small color="textSecondary">
                  {bot?.isOwner === false
                    ? BOT_MESSAGES.notOwner
                    : `Leave it empty for ${bot?.effectiveName ?? 'gyan Notetaker'}.`}
                </Body>
              </View>
            </GlassPanel>
          </Section>
        </>
      ) : null}

      <ConfirmDialog
        visible={asking}
        title="Disconnect this calendar?"
        message="Gyan will lose access to your calendar and will delete what it kept. Any notetaker already booked for a future meeting is cancelled."
        details={[
          'Gyan can no longer read your meetings',
          'Which meetings you turned on is deleted',
          'Notes already made are kept',
        ]}
        confirmLabel="Disconnect"
        busy={busy === 'disconnect'}
        error={problem}
        testIDPrefix="integrations-disconnect-dialog"
        onConfirm={disconnect}
        onCancel={() => setAsking(false)}
      />

      {/* Posting into a channel. BELOW the calendar on purpose: a calendar is something Gyan
          READS, and a channel is somewhere Gyan WRITES, and this page is read by somebody
          deciding how much of their work Gyan may touch. */}
      <ChannelSection channels={channels} onChanged={refresh} />

      <View style={{ height: Spacing.six }} />
    </Screen>
  );
}

/**
 * One auto-join rule to choose from.
 *
 * A radio rather than three switches, because they are one choice and not three settings, and
 * built from a Pressable rather than a platform control so it looks the same on the web and on a
 * phone -- the same reasoning ToggleRow gives. The whole row is the target.
 */
function RuleChoice({
  option,
  chosen,
  disabled,
  onChoose,
}: {
  option: Rule;
  chosen: boolean;
  disabled: boolean;
  onChoose: () => void;
}) {
  return (
    <Pressable
      testID={`integrations-rule-${option.replace('_', '-')}`}
      accessibilityRole="radio"
      accessibilityState={{ checked: chosen, disabled }}
      // Phones read accessibilityState; the web reads aria-checked. Screen readers need both,
      // and React Native Web does not turn one into the other -- the same note ToggleRow carries.
      aria-checked={chosen}
      accessibilityLabel={`${RULE_LABEL[option]}. ${RULE_NOTE[option]}`}
      disabled={disabled}
      onPress={onChoose}
      style={{
        flexDirection: 'row',
        gap: Spacing.two,
        padding: Spacing.two,
        minHeight: 44,
        borderRadius: Radius.panel,
        borderWidth: 1,
        borderColor: chosen ? Colors.brand : Colors.glassBorder,
        backgroundColor: chosen ? Colors.glass : 'transparent',
        opacity: disabled ? 0.5 : 1,
      }}
    >
      <View style={{ paddingTop: 2 }}>
        <TickBox checked={chosen} round />
      </View>
      <View style={{ flex: 1, gap: Spacing.half }}>
        <Body weight={chosen ? 'semibold' : undefined}>{RULE_LABEL[option]}</Body>
        <Body small color="textSecondary">
          {RULE_NOTE[option]}
        </Body>
      </View>
    </Pressable>
  );
}

function domainOf(email: string): string {
  const at = email.lastIndexOf('@');
  return at > 0 ? email.slice(at) : email;
}
