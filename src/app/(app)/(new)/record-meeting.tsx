import { useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Platform, useWindowDimensions, View } from 'react-native';

import { LevelMeter, RecordingTime } from '@/components/notes/level-meter';
import { BackLink } from '@/components/ui/back-link';
import { Body } from '@/components/ui/body';
import { Button } from '@/components/ui/button';
import { GlassPanel } from '@/components/ui/glass-panel';
import { Heading } from '@/components/ui/heading';
import { Pressable } from '@/components/ui/pressable';
import { Screen } from '@/components/ui/screen';
import { Section } from '@/components/ui/section';
import { TextField } from '@/components/ui/text-field';
import { TemplateRow } from '@/components/notes/template-row';
import { chooseNoteTemplate } from '@/lib/summaries';
import { TickBox } from '@/components/ui/tick-box';
import { Colors, MinTouchTarget, Radius, Spacing, WideBreakpoint } from '@/constants/theme';
import {
  BOT_CONSENT_STATUS,
  BROWSER_CONSENT_LINES,
  BROWSER_CONSENT_TICK,
  BROWSER_CONSENT_TITLE,
  TELL_THE_MEETING_SENTENCE,
} from '@/content/bot-consent';
import {
  canRecordMeeting,
  CaptureError,
  listenFor,
  startCapture,
  unavailableReason,
  type Capture,
} from '@/lib/browser-capture';
import {
  failRecording,
  finishRecording,
  joinRecording,
  joiningProgress,
  limitState,
  limitStopped,
  limitWarning,
  listenProblem,
  LISTEN_GIVE_UP_MS,
  LISTEN_MS,
  MESSAGES,
  PART_SECONDS,
  PICKER_STEPS,
  savedSoFar,
  startRecording,
} from '@/lib/browser-recording';
import { holdSignOut } from '@/hooks/use-inactivity-signout';
import { copyText } from '@/lib/clipboard';
import { getUsage, isLimitReached, type Usage } from '@/lib/notes';
import { makeUploader, type UploadState, type Uploader } from '@/lib/recording-upload';
import { formatTime } from '@/lib/transcripts';

/**
 * Record meeting: recording a call from this browser, with no bot in it.
 *
 * HOW THIS SCREEN IS BUILT, AND WHY IT IS NOT A WIZARD. There are four things that happen here --
 * confirming, learning what the browser will ask, checking sound is arriving, and recording -- and
 * only ONE of them matters at any moment. Drawn as four panels stacked down the page, the three
 * that do not apply would sit there competing with the one that does, and during a recording the
 * person is in a meeting: they glance at this screen, they do not read it. So each stage stands
 * down once it is done, and the recording stage is almost empty on purpose.
 *
 * COLOUR MEANS ONE THING EACH, which is the whole of the visual design here. Blue is sound
 * arriving. Green is "heard". Orange is reserved for the single idea that recording is happening
 * now -- the dot and the Stop button -- so orange on this screen never means anything else.
 *
 * THE ORDER IS THE SAFEGUARD. The instructions and the Start button do not exist until the
 * consent is ticked. Not greyed out: absent. Nothing can record before the confirmation, and
 * making that physical rather than advisory is cheaper than any amount of checking.
 */
type Stage =
  | { name: 'before' }
  | { name: 'listening'; problem?: string }
  | { name: 'recording' }
  | { name: 'finishing'; message: string }
  | { name: 'failed'; message: string };

export default function RecordMeetingScreen() {
  const router = useRouter();
  const { width } = useWindowDimensions();
  // A primary button is full width on a phone and the width of its words on a page. Without this
  // "Start recording" is a 768 point glowing bar at 1280 (docs/decisions.md, 2026-11-25).
  const wide = width >= WideBreakpoint;

  const [usage, setUsage] = useState<Usage>();
  const [confirmed, setConfirmed] = useState(false);
  const [title, setTitle] = useState('');
  const [templateId, setTemplateId] = useState<string | null>(null);
  const [stage, setStage] = useState<Stage>({ name: 'before' });
  /** True from the moment the browser hands over a shared tab until Gyan lets it go. */
  const [sharing, setSharing] = useState(false);
  const HOLDS_SIGN_OUT = sharing || stage.name === 'recording' || stage.name === 'finishing';

  /**
   * NOTHING SIGNS YOU OUT WHILE A SHARE IS LIVE.
   *
   * The founder reported this on 2026-12-17: they started a recording, went to work in another
   * tab -- which is exactly what this screen is for, because nothing joins the call and there is
   * nothing here to watch -- and Gyan's automatic sign-out threw them out from under it.
   *
   * It covers SENDING as well as recording. Finishing an hour-long meeting on a slow connection
   * can take longer than the whole timeout, and being signed out half way through would lose the
   * part that had not gone up yet.
   *
   * IT NOW STARTS AT THE SHARE AND NOT AT THE RECORDING, which is the half that was missing and
   * the half that bit the founder again on 2026-12-19. They shared a tab, Gyan could not hear the
   * meeting yet, and the screen sat on "Not recording yet" -- a stage that held nothing. Chrome's
   * sharing bar was up, so it looked for all the world like a recording in progress, and fifteen
   * minutes later they were signed out with no note to show for it. The honest test is not "is
   * Gyan recording" but "has this person handed Gyan a tab and walked away", and that begins the
   * instant the browser's picker closes.
   *
   * It cannot be held open for ever by a forgotten tab: `check` below gives up after
   * `LISTEN_GIVE_UP_MS` of silence and stops sharing, which lets this go.
   */
  useEffect(() => {
    if (!HOLDS_SIGN_OUT) return;
    return holdSignOut();
  }, [HOLDS_SIGN_OUT]);

  const [levels, setLevels] = useState({ mic: 0, tab: 0 });
  const [heard, setHeard] = useState({ mic: false, tab: false });
  const [elapsed, setElapsed] = useState(0);
  const [upload, setUpload] = useState<UploadState>({ uploaded: 0, waiting: 0, struggling: false });
  const [warning, setWarning] = useState<string>();
  const [copied, setCopied] = useState(false);
  const [starting, setStarting] = useState(false);

  const capture = useRef<Capture | undefined>(undefined);
  const uploader = useRef<Uploader | undefined>(undefined);
  const meetingId = useRef<string | undefined>(undefined);
  const maxMinutes = useRef<number | undefined>(undefined);
  const startedAt = useRef(0);
  /**
   * Whether the recording has already been wrapped up.
   *
   * FOUR THINGS CAN END A RECORDING and two of them can happen at once: the screen's own clock
   * reaching the plan's limit, the database saying the same thing a moment later, the browser's
   * "Stop sharing" bar, and the Stop button. Without this guard a second run would join the
   * pieces again -- and the second join finds no pieces, because the first one tidied them away,
   * so it would report "Gyan did not get any sound" over a note that is perfectly fine. The
   * note would be unharmed and the person would be told it had failed.
   */
  const wrappingUp = useRef(false);
  /** True while `check` is in its listening loop, so two of them cannot race. */
  const listening = useRef(false);
  const copyTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  /**
   * Hands the shared tab back to the browser and says so.
   *
   * One function for it because the share is let go in five different places -- the picker being
   * cancelled, listening giving up, Stop sharing, wrapping up, leaving the screen -- and the flag
   * that keeps the sign-out at bay has to come down in every one of them. Missing a single one
   * would leave a session held open by a share that no longer exists.
   */
  const letGoOfShare = useCallback(() => {
    capture.current?.release();
    capture.current = undefined;
    setSharing(false);
  }, []);

  useEffect(() => {
    getUsage().then(setUsage, () => undefined);
  }, []);

  // Everything let go on the way out: the microphone light goes out, sharing ends, and the retry
  // loop stops. Without this, leaving the screen mid-recording would keep both running.
  useEffect(
    () => () => {
      capture.current?.release();
      uploader.current?.stop();
      if (copyTimer.current) clearTimeout(copyTimer.current);
    },
    [],
  );

  const limitReached = !!usage && isLimitReached(usage.used, usage.limit);

  /** Stops everything, writes up what there is, and sends the person to the note. */
  const wrapUp = useCallback(
    async (reason: 'stopped' | 'limit', message: string) => {
      const id = meetingId.current;
      if (!id || wrappingUp.current) return;
      wrappingUp.current = true;
      setStage({ name: 'finishing', message });
      capture.current?.release();
      setSharing(false);
      await capture.current?.stop().catch(() => undefined);

      // Everything still on this computer goes up before the pieces are joined. Thirty seconds is
      // plenty for the handful of pieces that can still be waiting, and if it is not, the pieces
      // stay where they are and Home offers to finish it later.
      setStage({ name: 'finishing', message: MESSAGES.stillUploading });
      await uploader.current?.drain(30000);
      uploader.current?.stop();

      if ((uploader.current?.state().uploaded ?? 0) === 0) {
        await failRecording(id, MESSAGES.nothingRecorded);
        setStage({ name: 'failed', message: MESSAGES.nothingRecorded });
        return;
      }

      setStage({ name: 'finishing', message: MESSAGES.joining });
      try {
        await finishRecording(id, reason);
      } catch {
        // The pieces are safe; only the hand-over failed. Home can finish it.
        setStage({ name: 'failed', message: MESSAGES.joinProblem });
        return;
      }
      // A long meeting is joined a block at a time, so this says how far it has got rather than
      // sitting on one unchanging sentence for a minute. See `joinRecording`.
      const joined = await joinRecording(id, (done, total) => {
        setStage({ name: 'finishing', message: joiningProgress(done, total) });
      });
      if (!joined.ok) {
        setStage({ name: 'failed', message: joined.message ?? MESSAGES.joinProblem });
        return;
      }
      router.replace(`/note/${id}`);
    },
    [router],
  );

  /** The timer, the meters and the limit, all on one beat. */
  useEffect(() => {
    if (stage.name !== 'recording') return;
    const tick = setInterval(() => {
      const seconds = Math.floor((Date.now() - startedAt.current) / 1000);
      setElapsed(seconds);
      if (capture.current) setLevels(capture.current.levels());

      const allowed = maxMinutes.current;
      const where = limitState(seconds, allowed);
      if (allowed && where === 'warn') setWarning(limitWarning(seconds, allowed));
      if (allowed && where === 'over') {
        clearInterval(tick);
        void wrapUp('limit', limitStopped(allowed));
      }
    }, 1000);
    return () => clearInterval(tick);
  }, [stage.name, wrapUp]);

  /**
   * Asks the browser to put up its "leave site?" box before the page is closed mid-recording.
   *
   * WHAT THIS CAN AND CANNOT DO. It can only ask. The words are the browser's own and no page can
   * change them -- MDN: a page can "only show a generic browser-specified string in the displayed
   * dialog. This cannot be controlled by the webpage code." Chrome's are "Leave site? Changes you
   * made may not be saved," which is misleading here, so the sentence that IS true is printed on
   * the screen instead (MESSAGES.closingIsSafe). Earlier this passed its own text to
   * `returnValue` as though that would be displayed; it never was.
   *
   * `preventDefault` is what triggers the box now; `returnValue` is kept for Chrome and Edge
   * before 119, and it only has to be truthy. The box also needs the person to have interacted
   * with the page first, which pressing Start already satisfies.
   */
  useEffect(() => {
    if (Platform.OS !== 'web' || stage.name !== 'recording') return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = true;
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [stage.name]);

  async function start() {
    if (!usage || starting) return;
    setStarting(true);
    setWarning(undefined);
    try {
      const got = await startCapture(() => {
        // The browser's own "Stop sharing" bar. Not an error -- somebody ended the recording by
        // the other button, so write up what there is.
        if (meetingId.current) void wrapUp('stopped', MESSAGES.tabStopped);
      });
      capture.current = got;
      // The browser has handed over a tab. From here until Gyan lets it go, nothing signs this
      // person out -- see HOLDS_SIGN_OUT above.
      setSharing(true);

      // LISTEN BEFORE ANYTHING IS RECORDED OR COUNTED. A silent tab is caught here, which is the
      // difference between telling somebody now and handing them a useless note in ten minutes.
      setStage({ name: 'listening' });
      setStarting(false);
      await check();
    } catch (e) {
      setStarting(false);
      letGoOfShare();
      const code = e instanceof CaptureError ? e.code : 'failed';
      setStage({
        name: 'before',
      });
      setWarning(
        code === 'cancelled'
          ? MESSAGES.pickerCancelled
          : code === 'no_audio_track'
            ? MESSAGES.noAudioTrack
            : code === 'no_mic'
              ? MESSAGES.noMicPermission
              : MESSAGES.captureProblem,
      );
    }
  }

  /**
   * Keeps listening until it can hear both sides, then starts recording by itself.
   *
   * IT USED TO LISTEN EXACTLY ONCE, for three seconds, and then stop and wait for somebody to
   * press a button -- while the screen underneath said, in as many words, "Gyan starts the timer
   * once it can hear you both". That sentence was a promise the code did not keep, and it is how
   * the founder lost a meeting on 2026-12-19: they shared the meeting's tab before the call had
   * started making any noise, walked away to the call, and came back to a screen that had given
   * up three seconds in and recorded nothing at all.
   *
   * A meeting is not silent because something is wrong. It is silent because it has not started
   * yet, or somebody is between sentences. So the right thing is to keep listening, show what is
   * heard while waiting, and begin the moment both sides arrive -- which is what the screen
   * always claimed to do.
   *
   * IT STILL GIVES UP. After `LISTEN_GIVE_UP_MS` of genuine silence the share is handed back and
   * the sign-out is let go, so a tab shared and forgotten cannot hold a session open all night.
   */
  const check = useCallback(async () => {
    const got = capture.current;
    if (!got || !usage) return;
    // One listener at a time. "Check again" during a wait would otherwise start a second loop
    // racing the first, and two of them could both decide to start the same recording.
    if (listening.current) return;
    listening.current = true;
    setStage({ name: 'listening' });
    setHeard({ mic: false, tab: false });

    // The meters move while it listens, so somebody can see which source is quiet rather than
    // waiting three seconds for a verdict.
    const watching = setInterval(() => setLevels(got.levels()), 100);
    let problem: string | undefined;
    try {
      for (let waited = 0; waited < LISTEN_GIVE_UP_MS; waited += LISTEN_MS) {
        const result = await listenFor(got, LISTEN_MS);
        // Somebody pressed Stop sharing, or left the screen, while this was waiting.
        if (capture.current !== got) return;
        setHeard(result);
        problem = listenProblem(result);
        if (!problem) break;
        // Say what is missing WHILE waiting, rather than only at the end. Somebody watching can
        // unmute the call and see it picked up a moment later.
        setStage({ name: 'listening', problem });
      }
    } finally {
      clearInterval(watching);
      listening.current = false;
    }

    if (problem) {
      // Really silent, for minutes. Hand the tab back so nothing is left sharing, and let go of
      // the sign-out with it.
      letGoOfShare();
      setStage({ name: 'before' });
      setWarning(MESSAGES.gaveUpListening);
      return;
    }
    if (capture.current !== got) return;

    // Both sources arrived. Only now is a note made, which is also when the monthly limit is
    // checked -- so a refusal happens before a second is recorded.
    try {
      const made = await startRecording(usage.accountId, title.trim(), got.mimeType);
      meetingId.current = made.meetingId;
      maxMinutes.current = made.maxMinutes;
      // Swallowed on failure, like the phone recording's: a recording already running must never
      // be stopped because a template could not be set.
      if (templateId) void chooseNoteTemplate(made.meetingId, templateId).catch(() => undefined);
      uploader.current = makeUploader(usage.accountId, made.meetingId, (state) => {
        setUpload(state);
        // THE SERVER'S OWN VERDICT ON THE LENGTH LIMIT, which outranks the clock above.
        //
        // The clock is the quick path and is right nearly always. This is the backstop for when
        // it is not: a browser throttles timers in a background tab and a sleeping laptop stops
        // them, so the screen can believe a recording is shorter than it really is. Every piece
        // that lands asks the database, which counts real seconds of audio.
        //
        // Acted on here, where the answer arrives, rather than in an effect watching for it --
        // an effect would be calling setState during render, which React asks you not to do and
        // which cascades a render for every piece.
        if (state.overLimitMinutes) void wrapUp('limit', limitStopped(state.overLimitMinutes));
      });
      startedAt.current = Date.now();
      setElapsed(0);
      got.record((part, index) => uploader.current?.add(part, index));
      setStage({ name: 'recording' });
    } catch (e) {
      letGoOfShare();
      setStage({ name: 'failed', message: (e as Error).message || MESSAGES.startProblem });
    }
    // `templateId` was missing here before and is a real omission, not noise: this function reads
    // it when the recording starts, so without it a template chosen after the screen settled
    // would have been ignored.
  }, [letGoOfShare, templateId, title, usage, wrapUp]);

  async function tellTheMeeting() {
    try {
      await copyText(TELL_THE_MEETING_SENTENCE);
      setCopied(true);
      if (copyTimer.current) clearTimeout(copyTimer.current);
      copyTimer.current = setTimeout(() => setCopied(false), 2500);
    } catch {
      setWarning('Gyan could not copy it. Select the sentence and copy it yourself.');
    }
  }

  // -------------------------------------------------------------------------------------------
  // Not available here. A phone browser cannot capture another app's sound at all, and Safari
  // and Firefox hand back no audio track, so this is a statement of fact rather than a failure.
  // -------------------------------------------------------------------------------------------
  if (!canRecordMeeting) {
    return (
      <Screen testID="record-meeting-screen">
        <BackLink label="New note" href="/new-note" helpId="recordMeeting" />
        <Heading level={1}>Record meeting</Heading>
        <GlassPanel style={{ gap: Spacing.three }} testID="record-meeting-unavailable">
          <Body>{unavailableReason === 'phone' ? MESSAGES.notOnPhone : MESSAGES.needsChromium}</Body>
          <View style={wide ? { alignSelf: 'flex-start' } : undefined}>
            <Button label="Back to New note" variant="secondary" onPress={() => router.replace('/new-note')} />
          </View>
        </GlassPanel>
      </Screen>
    );
  }

  return (
    <Screen testID="record-meeting-screen">
      <BackLink label="New note" href="/new-note" helpId="recordMeeting" />
      <View style={{ gap: Spacing.two }}>
        <Heading level={1}>Record meeting</Heading>
        <Body color="textSecondary">
          Gyan records the call in this browser. No bot joins, and nobody else in the call sees
          anything.
        </Body>
      </View>

      {limitReached ? (
        <Body color="danger" accessibilityRole="alert" testID="record-meeting-limit">
          {MESSAGES.limitReachedMonth}
        </Body>
      ) : null}

      {/* ----------------------------------------------------------------------------------- */}
      {/* Before. The confirmation comes first and nothing else exists until it is ticked.    */}
      {/* ----------------------------------------------------------------------------------- */}
      {stage.name === 'before' && !limitReached ? (
        <>
          <Section title={BROWSER_CONSENT_TITLE}>
            {/* Four lines rather than a list: the first three are facts about what will happen,
                the last is the thing being confirmed. Nothing here is in an order. */}
            <View style={{ gap: Spacing.three }}>
              {BROWSER_CONSENT_LINES.map((line) => (
                <Body key={line}>{line}</Body>
              ))}
            </View>

            {/* The whole row is the target, not the 24 point square. */}
            <Pressable
              testID="record-meeting-consent"
              accessibilityRole="checkbox"
              accessibilityState={{ checked: confirmed }}
              // Phones read accessibilityState; the web reads nothing from it. See record.tsx.
              aria-checked={confirmed}
              accessibilityLabel={BROWSER_CONSENT_TICK}
              onPress={() => setConfirmed((was) => !was)}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: Spacing.three,
                minHeight: MinTouchTarget,
              }}>
              <TickBox checked={confirmed} nudgeDown />
              <View style={{ flex: 1 }}>
                <Body>{BROWSER_CONSENT_TICK}</Body>
              </View>
            </Pressable>

            {/* Said on the screen, not only in a file, so anybody testing it can see at a glance
                that these words are not signed off. */}
            <Body small color="textSecondary">
              {BOT_CONSENT_STATUS} wording: a lawyer has not checked these words yet.
            </Body>
          </Section>

          {confirmed ? (
            <>
              <Section
                title="What the browser will ask"
                hint="Gyan cannot choose the tab for you. The browser asks, every time.">
                {/* Numbered, because this really is a sequence: five things happen in the
                    browser's own box, in this order. */}
                <View style={{ gap: Spacing.three }} testID="record-meeting-steps">
                  {PICKER_STEPS.map((step, i) => (
                    <View key={step} style={{ flexDirection: 'row', gap: Spacing.three }}>
                      <View style={{ width: 18 }}>
                        <Body color="textSecondary">{i + 1}</Body>
                      </View>
                      <View style={{ flex: 1 }}>
                        <Body>{step}</Body>
                      </View>
                    </View>
                  ))}
                </View>
              </Section>

              <Section title="This note">
                <TextField
                  testID="record-meeting-title"
                  label="Title (optional)"
                  value={title}
                  onChangeText={setTitle}
                  editable={!starting}
                />
                  <TemplateRow testID="record-meeting-template" onChange={setTemplateId} />
                <View style={wide ? { alignSelf: 'flex-start' } : undefined}>
                  <Button
                    testID="record-meeting-start"
                    label="Start recording"
                    variant="record"
                    loading={starting}
                    disabled={!usage || starting}
                    onPress={start}
                  />
                </View>
              </Section>
            </>
          ) : (
            <Body small color="textSecondary" testID="record-meeting-not-ticked">
              {MESSAGES.notTicked}
            </Body>
          )}
        </>
      ) : null}

      {/* ----------------------------------------------------------------------------------- */}
      {/* Listening. The one stage that is an instrument rather than a form.                  */}
      {/* ----------------------------------------------------------------------------------- */}
      {stage.name === 'listening' ? (
        <GlassPanel style={{ gap: Spacing.four }} testID="record-meeting-listening">
          <Heading level={3}>{stage.problem ? 'Not recording yet' : 'Listening'}</Heading>
          <View style={{ gap: Spacing.three }}>
            <LevelMeter label="You" level={levels.mic} heard={heard.mic} testID="record-meeting-level-mic" />
            <LevelMeter
              label="The meeting"
              level={levels.tab}
              heard={heard.tab}
              testID="record-meeting-level-tab"
            />
          </View>
          {stage.problem ? (
            <>
              <Body color="danger" accessibilityRole="alert" testID="record-meeting-problem">
                {stage.problem}
              </Body>
              <View
                style={[
                  { flexDirection: 'row', gap: Spacing.three, flexWrap: 'wrap' },
                  wide ? { alignSelf: 'flex-start' } : undefined,
                ]}>
                <Button testID="record-meeting-recheck" label="Check again" onPress={check} glow={false} />
                <Button
                  testID="record-meeting-cancel"
                  label="Stop sharing"
                  variant="secondary"
                  onPress={() => {
                    letGoOfShare();
                    setStage({ name: 'before' });
                  }}
                />
              </View>
            </>
          ) : (
            <Body color="textSecondary">
              Say something, and make sure the call is not muted. Gyan starts the timer once it can
              hear you both.
            </Body>
          )}
        </GlassPanel>
      ) : null}

      {/* ----------------------------------------------------------------------------------- */}
      {/* Recording. Almost empty on purpose: the person is in a meeting, not on this screen.  */}
      {/* ----------------------------------------------------------------------------------- */}
      {stage.name === 'recording' ? (
        <GlassPanel style={{ gap: Spacing.four }} testID="record-meeting-recording">
          <RecordingTime label={formatTime(elapsed * 1000)} testID="record-meeting-timer" />

          <View style={{ gap: Spacing.two }}>
            <LevelMeter label="You" level={levels.mic} heard={heard.mic} testID="record-meeting-level-mic" />
            <LevelMeter
              label="The meeting"
              level={levels.tab}
              heard={heard.tab}
              testID="record-meeting-level-tab"
            />
          </View>

          <View style={{ gap: Spacing.two }}>
            <Body small color="textSecondary" testID="record-meeting-upload-state">
              {upload.struggling
                ? MESSAGES.uploadRetrying
                : upload.waiting > 0
                  ? MESSAGES.savedHere
                  : savedSoFar(upload.uploaded * PART_SECONDS, elapsed)}
            </Body>
            {/* The answer to the browser's own "Changes you made may not be saved", which it
                shows if this tab is closed and which cannot be reworded. Said here because here
                is the only place Gyan gets to tell the truth about it. */}
            <Body small color="textSecondary" testID="record-meeting-closing-is-safe">
              {MESSAGES.closingIsSafe}
            </Body>
            {warning ? (
              <Body small color="danger" accessibilityRole="alert" testID="record-meeting-warning">
                {warning}
              </Body>
            ) : null}
          </View>

          <View
            style={[
              { flexDirection: 'row', gap: Spacing.three, flexWrap: 'wrap', flexShrink: 1 },
              wide ? { alignSelf: 'flex-start' } : undefined,
            ]}>
            <Button
              testID="record-meeting-stop"
              label="Stop recording"
              variant="record"
              onPress={() => wrapUp('stopped', MESSAGES.stillUploading)}
            />
            <Button
              testID="record-meeting-tell"
              label={copied ? 'Copied' : 'Tell the meeting'}
              variant="secondary"
              onPress={tellTheMeeting}
            />
          </View>

          <Body small color="textSecondary">
            Tell the meeting copies one sentence you can paste into the meeting chat.
          </Body>
        </GlassPanel>
      ) : null}

      {/* ----------------------------------------------------------------------------------- */}
      {stage.name === 'finishing' ? (
        <GlassPanel accessibilityRole="progressbar" accessibilityLabel="Finishing the recording">
          <Body testID="record-meeting-finishing">{stage.message}</Body>
          <View
            style={{
              height: 8,
              borderRadius: Radius.pill,
              backgroundColor: Colors.skeleton,
              overflow: 'hidden',
              marginTop: Spacing.three,
            }}>
            <View
              style={{ height: 8, width: '35%', backgroundColor: Colors.brand, borderRadius: Radius.pill }}
            />
          </View>
        </GlassPanel>
      ) : null}

      {stage.name === 'failed' ? (
        <GlassPanel style={{ borderColor: Colors.dangerBorder, gap: Spacing.three }}>
          <Body color="danger" accessibilityRole="alert" testID="record-meeting-failed">
            {stage.message}
          </Body>
          <View style={wide ? { alignSelf: 'flex-start' } : undefined}>
            <Button label="Back to New note" variant="secondary" onPress={() => router.replace('/new-note')} />
          </View>
        </GlassPanel>
      ) : null}

      {/* The warning from a go that did not get started sits with the stage it belongs to. */}
      {stage.name === 'before' && warning ? (
        <Body color="danger" accessibilityRole="alert" testID="record-meeting-warning">
          {warning}
        </Body>
      ) : null}
    </Screen>
  );
}
