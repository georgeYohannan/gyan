import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { useWindowDimensions, View } from 'react-native';

import { WaysOn } from '@/components/notes/ways-on';
import { BackLink } from '@/components/ui/back-link';
import { Body } from '@/components/ui/body';
import { Button } from '@/components/ui/button';
import { GlassPanel } from '@/components/ui/glass-panel';
import { Heading } from '@/components/ui/heading';
import { Pressable } from '@/components/ui/pressable';
import { Screen } from '@/components/ui/screen';
import { Section } from '@/components/ui/section';
import { SettingRow } from '@/components/ui/setting-row';
import { Skeleton } from '@/components/ui/skeleton';
import { MaturityBadge } from '@/components/ui/status-badge';
import { TextField } from '@/components/ui/text-field';
import { TemplateRow } from '@/components/notes/template-row';
import { chooseNoteTemplate } from '@/lib/summaries';
import { TickBox } from '@/components/ui/tick-box';
import { MinTouchTarget, Spacing, WideBreakpoint } from '@/constants/theme';
import {
  BOT_CONSENT_LINES,
  BOT_CONSENT_STATUS,
  BOT_CONSENT_TICK,
  BOT_CONSENT_TITLE,
  QUIET_BOT_CONSENT_LINES,
  QUIET_BOT_CONSENT_TICK,
  QUIET_BOT_CONSENT_TITLE,
} from '@/content/bot-consent';
import {
  enabledPlatforms,
  getBotSettings,
  MATURITY_NOTE,
  MESSAGES,
  platformList,
  platformOffMessage,
  readMeetingLink,
  startBot,
  type BotSettings,
} from '@/lib/meeting-bot';
import { getPlanAndUsage, type PlanAndUsage } from '@/lib/plans';

/**
 * Meeting link: send a bot to a Zoom, Google Meet or Microsoft Teams call.
 *
 * WHAT THIS SCREEN IS REALLY FOR. It would be easy to build it as a form -- a box for a link, a
 * meter, a button -- but pasting a link is the least important thing happening here. The real job
 * is that somebody is about to put a recording device into a room with other people in it. So the
 * screen is ordered the way that conversation goes: which call, then what everybody in it will
 * see, then the confirmation, and only then the button. The plan's allowance comes last, because
 * it is admin.
 *
 * The section about the call does not exist until a link has been recognised. Before that there is
 * nothing true to say about it, and a panel of general advice above an empty box is the kind of
 * padding that makes a screen feel generated.
 */
export default function MeetingLinkScreen() {
  const router = useRouter();
  const { width } = useWindowDimensions();
  // A primary button is full width on a phone and the width of its words on a page. Without this
  // "Send the bot" is a 768 point glowing bar at 1280, which is the same thing the redesign
  // already fixed on Home (docs/decisions.md, 2026-11-24). Found by looking at the screenshot.
  const wide = width >= WideBreakpoint;
  const [settings, setSettings] = useState<BotSettings>();
  const [plan, setPlan] = useState<PlanAndUsage>();
  const [loadFailed, setLoadFailed] = useState(false);
  const [link, setLink] = useState('');
  const [templateId, setTemplateId] = useState<string | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [sending, setSending] = useState(false);
  const [problem, setProblem] = useState<string>();

  useEffect(() => {
    let alive = true;
    Promise.all([getBotSettings(), getPlanAndUsage().catch(() => undefined)]).then(
      ([gotSettings, gotPlan]) => {
        if (!alive) return;
        setSettings(gotSettings);
        setPlan(gotPlan);
      },
      () => {
        if (alive) setLoadFailed(true);
      },
    );
    return () => {
      alive = false;
    };
  }, []);

  const typed = link.trim();
  const platforms = settings?.platforms ?? [];
  // Three answers, not two (prompt 15.5). A link Gyan has never supported, a link to a platform
  // the founder has switched off this week, and a link that works are three different things to
  // be told -- and only the third leads to a button.
  const read = typed === '' ? { kind: 'unknown' as const } : readMeetingLink(typed, platforms);
  const platform = read.kind === 'unknown' ? null : read.platform;
  const ready = read.kind === 'ok';
  // GoTo Meeting will not carry the notice, so a different set of words is confirmed there. See
  // consentFor in src/lib/meeting-bot.ts and the note in src/content/bot-consent.ts.
  const quiet = !!platform && !platform.chatNotice;
  const consentLines = quiet ? QUIET_BOT_CONSENT_LINES : BOT_CONSENT_LINES;
  const consentTitle = quiet ? QUIET_BOT_CONSENT_TITLE : BOT_CONSENT_TITLE;
  const consentTick = quiet ? QUIET_BOT_CONSENT_TICK : BOT_CONSENT_TICK;
  const hoursLeft = plan ? Math.max(0, plan.botHoursPerMonth - plan.botHoursUsed) : undefined;
  const outOfHours = plan ? plan.botHoursPerMonth <= 0 || plan.botHoursUsed >= plan.botHoursPerMonth : false;

  async function send() {
    if (!ready || !confirmed || sending) return;
    setSending(true);
    setProblem(undefined);
    const result = await startBot(typed, platforms);
    if (result.ok) {
      // Straight to the note, because the next thing that happens is in the call, not here.
      // The template the person picked. Swallowed on failure: the bot is already on its way to
      // the call and nothing about a template choice may stand in front of that.
      if (templateId) void chooseNoteTemplate(result.meetingId, templateId).catch(() => undefined);
      router.replace(`/note/${result.meetingId}`);
      return;
    }
    setSending(false);
    setProblem(result.message);
  }

  // ---------------------------------------------------------------------------
  // The switch is off. This is the state every account is in until it is turned on by hand.
  // ---------------------------------------------------------------------------
  if (settings && !settings.enabled) {
    return (
      <Screen testID="meeting-link-screen">
        <BackLink label="New note" href="/new-note" helpId="meetingLink" />
        <Heading level={1}>Meeting link</Heading>
        <GlassPanel style={{ gap: Spacing.three }} testID="meeting-link-coming-soon">
          <Heading level={3}>{MESSAGES.comingSoon}</Heading>
          <Body color="textSecondary">{MESSAGES.comingSoonWhy}</Body>
        </GlassPanel>
        {/* The switch being off is not a dead end either. Uploading a recording and pasting a
            transcript both work today, and this is the screen somebody came to looking for a way
            to get a meeting into Gyan. */}
        <WaysOn testID="meeting-link-ways-on-off" />
      </Screen>
    );
  }

  return (
    <Screen testID="meeting-link-screen">
      <BackLink label="New note" href="/new-note" helpId="meetingLink" />
      <View style={{ gap: Spacing.two }}>
        <Heading level={1}>Meeting link</Heading>
        <Body color="textSecondary">Gyan joins the call, records it, and writes the notes afterwards.</Body>
      </View>

      {loadFailed ? (
        <Body color="danger" accessibilityRole="alert">
          {MESSAGES.loadProblem}
        </Body>
      ) : null}

      {!settings && !loadFailed ? (
        <View style={{ gap: Spacing.three }}>
          <Skeleton height={56} />
          <Skeleton height={20} width="70%" />
        </View>
      ) : null}

      {settings ? (
        <>
          <Section title="Which call">
            <TextField
              testID="meeting-link-url"
              label="Paste the link to the call"
              value={link}
              onChangeText={(next) => {
                setLink(next);
                setProblem(undefined);
              }}
              placeholder="https://meet.google.com/..."
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="url"
              editable={!sending}
            />

            <TemplateRow testID="meeting-link-template" onChange={setTemplateId} />

            {/* The box itself no longer carries the error. A link Gyan cannot use needs more than
                one red line under a field: it needs to say which calls it CAN join, and to offer
                the other ways in. So that lives in its own panel below. */}

            {typed !== '' && read.kind === 'unknown' ? (
              <View style={{ gap: Spacing.two }} testID="meeting-link-unsupported">
                <Body color="danger" accessibilityRole="alert">
                  {MESSAGES.badLinkShort}
                </Body>
                <Body small color="textSecondary">
                  {enabledPlatforms(platforms).length > 0
                    ? `Gyan can join a ${platformList(platforms)} call. Paste the whole link from the invitation, not just part of it.`
                    : MESSAGES.noPlatforms}
                </Body>
              </View>
            ) : null}

            {read.kind === 'off' ? (
              // A platform Gyan does know about, switched off in the table. Said kindly and said
              // as temporary, because it is: nothing about it is the person's fault.
              <View style={{ gap: Spacing.two }} testID="meeting-link-platform-off">
                <Body color="danger" accessibilityRole="alert">
                  {platformOffMessage(read.platform, platforms)}
                </Body>
              </View>
            ) : null}

            {platform && read.kind === 'ok' ? (
              // Only now is there anything true to say. Naming the platform back is the quickest
              // way for somebody to see they pasted the link they meant to -- and the badge beside
              // it says whether anybody has ever watched Gyan work on that platform.
              <View style={{ gap: Spacing.two }} testID="meeting-link-what-happens">
                <View
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: Spacing.two,
                    flexWrap: 'wrap',
                  }}>
                  <Body>
                    Gyan joins your {platform.label} call as {settings.effectiveName}.
                  </Body>
                  <MaturityBadge maturity={platform.maturity} testID="meeting-link-maturity" />
                </View>
                {/* Beta says it out loud rather than leaving the badge to be guessed at. */}
                {platform.maturity === 'beta' ? (
                  <Body small color="textSecondary" testID="meeting-link-maturity-note">
                    {MATURITY_NOTE.beta}
                  </Body>
                ) : null}
                <Body small color="textSecondary" testID="meeting-link-admit">
                  {platform.admitAdvice}
                </Body>
                {/* WHAT THIS PLATFORM CANNOT DO, from its own row. Worth saying before somebody
                    sends a bot to a meeting with a password on it and waits for a note. */}
                {platform.limits.length > 0 ? (
                  <View style={{ gap: Spacing.one }} testID="meeting-link-limits">
                    <Body small color="textSecondary">
                      Worth knowing about {platform.label}:
                    </Body>
                    {platform.limits.map((line) => (
                      <Body key={line} small color="textSecondary">
                        {'\u2022  '}
                        {line}
                      </Body>
                    ))}
                  </View>
                ) : null}
                <Body small color="textSecondary">
                  {platform.chatNotice
                    ? 'Everybody in the call can see the bot by name, and it says in the meeting chat that it is recording.'
                    : 'Everybody in the call can see the bot by name. It cannot write in the chat on this platform, so it cannot say that it is recording.'}
                </Body>
              </View>
            ) : null}
          </Section>

          <Section title={consentTitle}>
            {/* The promises, as lines rather than a list: they are not steps and nothing is in an
                order.

                WHICH LINES DEPENDS ON THE PLATFORM (prompt 15.5). The ordinary third line says
                "Gyan will also say so in the meeting chat when it joins", and on GoTo Meeting
                that is false -- GoTo does not let a bot write in the chat at all. So that
                platform has its own four lines, which say plainly that the bot's name in the
                participant list is the only notice and that telling the room is the person's job.
                Asking somebody to confirm a sentence that is not true would be worse than asking
                nothing. */}
            <View style={{ gap: Spacing.two }} testID={quiet ? 'meeting-link-quiet-consent' : 'meeting-link-consent-lines'}>
              {consentLines.map((line) => (
                <Body key={line}>{line}</Body>
              ))}
            </View>

            {/* The whole row is the target, not the 24 point square. */}
            <Pressable
              testID="meeting-link-consent"
              accessibilityRole="checkbox"
              accessibilityState={{ checked: confirmed }}
              // Phones read accessibilityState; the web reads nothing from it. See record.tsx.
              aria-checked={confirmed}
              accessibilityLabel={consentTick}
              disabled={sending}
              onPress={() => setConfirmed((was) => !was)}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: Spacing.three,
                minHeight: MinTouchTarget,
              }}>
              <TickBox checked={confirmed} />
              <View style={{ flex: 1 }}>
                <Body>{consentTick}</Body>
              </View>
            </Pressable>

            <View style={wide ? { alignSelf: 'flex-start' } : undefined}>
              <Button
                testID="meeting-link-send"
                label="Send the bot"
                glow
                loading={sending}
                disabled={!ready || !confirmed || sending || outOfHours}
                onPress={send}
              />
            </View>

            {!confirmed && ready ? (
              <Body small color="textSecondary">
                {MESSAGES.notTicked}
              </Body>
            ) : null}

            {problem ? (
              <Body color="danger" accessibilityRole="alert">
                {problem}
              </Body>
            ) : null}

            {/* Said on the screen, not only in a file. The founder has to be able to see at a
                glance that these words are not signed off, and so does anybody testing it. */}
            <Body small color="textSecondary">
              {BOT_CONSENT_STATUS} wording: a lawyer has not checked these words yet.
            </Body>
          </Section>

          {/* EVERY REFUSAL ENDS WITH A WAY ON (prompt 15.5). A link Gyan cannot use, a platform
              that is off, a bot the service would not send, no hours left -- the meeting is still
              going to happen, and these are the ways Gyan can still write it up. */}
          {problem || outOfHours || read.kind === 'off' || (typed !== '' && read.kind === 'unknown') ? (
            <WaysOn testID="meeting-link-ways-on" />
          ) : null}

          {plan ? (
            <Section title="What your plan allows">
              <SettingRow
                testID="meeting-link-hours"
                value={
                  plan.botHoursPerMonth <= 0
                    ? 'No meeting bot hours on this plan'
                    : `${round(hoursLeft ?? 0)} of ${round(plan.botHoursPerMonth)} hours left this month`
                }
                note={
                  plan.botHoursPerMonth <= 0
                    ? 'A bigger plan includes hours of meeting bot.'
                    : 'A bot uses an hour for every hour it is in a call. Time starts again on the 1st.'
                }
              />
              <SettingRow
                testID="meeting-link-max-minutes"
                value={
                  plan.maxMeetingMinutes
                    ? `Up to ${plan.maxMeetingMinutes} minutes in one call`
                    : 'No limit on how long one call may be'
                }
                note={
                  plan.maxMeetingMinutes
                    ? 'Gyan leaves the call when it reaches that, and writes the notes from what it has.'
                    : 'Gyan stays until the call ends.'
                }
              />
              {outOfHours ? (
                <Body color="danger" accessibilityRole="alert">
                  {plan.botHoursPerMonth <= 0 ? MESSAGES.comingSoonHours : MESSAGES.outOfHours}
                </Body>
              ) : null}
            </Section>
          ) : null}
        </>
      ) : null}
    </Screen>
  );
}

/** Hours, to one place, with no trailing ".0" to make a whole number look like a measurement. */
function round(hours: number): string {
  const one = Math.round(hours * 10) / 10;
  return Number.isInteger(one) ? String(one) : one.toFixed(1);
}
