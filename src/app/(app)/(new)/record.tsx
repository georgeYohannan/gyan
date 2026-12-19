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
import { holdSignOut } from '@/hooks/use-inactivity-signout';
import { Screen } from '@/components/ui/screen';
import { TemplateRow } from '@/components/notes/template-row';
import { chooseNoteTemplate } from '@/lib/summaries';
import { Section } from '@/components/ui/section';
import { TextField } from '@/components/ui/text-field';
import { TickBox } from '@/components/ui/tick-box';
import { Colors, MinTouchTarget, Radius, Spacing, WideBreakpoint } from '@/constants/theme';
import {
  BOT_CONSENT_STATUS,
  PHONE_CONSENT_LINES,
  PHONE_CONSENT_REMINDER,
  PHONE_CONSENT_TICK,
  PHONE_CONSENT_TITLE,
  PHONE_CONSENT_VERSION,
  PHONE_RECORDING_NOTICE,
  phoneConsentFingerprint,
} from '@/content/bot-consent';
import {
  failRecording,
  finishRecording,
  joinRecording,
  joiningProgress,
  limitState,
  limitStopped,
  limitWarning,
  MESSAGES as SHARED,
  PART_SECONDS,
  savedSoFar,
  startRecording,
} from '@/lib/browser-recording';
import { agreeTo, hasAgreedTo } from '@/lib/consent';
import {
  askForMicrophone,
  canRecord,
  freeSpace,
  unavailableReason,
  useMicRecorder,
  type MicRecorder,
} from '@/lib/mic-capture';
// The one existing way to ask how long a note may be, from the bot round. Reused rather than
// added again: it reads plans.max_meeting_minutes through the same database function.
import { getMeetingMinutesAllowed } from '@/lib/meeting-bot';
import { getUsage, isLimitReached, type Usage } from '@/lib/notes';
import {
  effectiveMaxMinutes,
  estimatedBytes,
  lengthNote,
  MESSAGES,
  QUIET_AFTER_MS,
  sentSoFar,
  spaceProblem,
} from '@/lib/phone-recording';
import { makeUploader, type UploadState, type Uploader } from '@/lib/recording-upload';
import { formatTime } from '@/lib/transcripts';

/**
 * Record: the people in the room with you, on this device's own microphone.
 *
 * WHAT THE SPEC ASKED FOR, SINCE WEEK ONE: "Big record button, timer, pause, and stop. The
 * recording saves and processes like an upload." The last clause is the important one -- from the
 * moment the file is in the bucket this is an ordinary note, and nothing downstream knows this
 * screen exists.
 *
 * ONE SCREEN, TWO KINDS OF MACHINE, ONE BRANCH. A browser hands over a piece of audio every five
 * seconds and they go up while the conversation is happening. A phone hands over nothing until it
 * stops, and then one whole file, which is cut up and sent afterwards. That is `recorder.kind`,
 * and it is the only thing on this screen that knows which machine it is on. Everything else --
 * the consent, the timer, the meter, the limit, the retrying, the note -- is the same code.
 *
 * HOW IT IS BUILT, AND WHY IT IS NOT A WIZARD. The same reasoning as Record meeting: four things
 * happen here and only one of them matters at any moment, and while recording the person is in a
 * conversation -- they glance at this screen, they do not read it. So each stage stands down once
 * it is done, and the recording stage is almost empty on purpose.
 *
 * COLOUR MEANS ONE THING EACH. Blue is sound arriving (the meter's lit segments). Green is
 * "heard". The record orange is kept for the single idea that recording is happening now -- the
 * dot beside the timer, the Record button and Stop -- so orange here never means anything else.
 *
 * THE ORDER IS THE SAFEGUARD, AND IT IS PHYSICAL RATHER THAN ADVISORY. On somebody's first ever
 * recording the Record button does not exist until the box is ticked. Not greyed out: absent.
 *
 * WHAT IS DELIBERATELY NOT HERE: the three-second listen that Record meeting does before it
 * starts the timer. There, a silent tab is the commonest failure and three seconds costs nothing
 * because the call is already running without Gyan. Here the conversation is in the room and
 * those three seconds are real words nobody gets back, so recording starts at once and the meter
 * is live. If nothing is heard for ten seconds the screen says so, quietly, and never blocks.
 */
/**
 * Turns whatever went wrong into a sentence a person can act on.
 *
 * THE BUG THIS EXISTS FOR. A browser's microphone failure arrives as a `MicError`, whose
 * `message` is its CODE -- 'denied', 'blocked', 'failed' -- because the code is what the screen
 * is meant to branch on. The first version of this screen printed `error.message` straight into
 * the warning, so somebody who tapped "Don't allow" was shown the single word **denied**. It
 * looked like a sentence was missing rather than like a mistake, and a browser script is what
 * found it.
 *
 * The code is read off the error rather than by instanceof, because `MicError` only exists in
 * the web half of `mic-capture` -- on a phone the refusal comes back through
 * `askForMicrophone()` instead, and this screen must not need to know which half it is talking
 * to.
 */
function whyItDidNotStart(e: unknown): string {
  const code = (e as { code?: string } | undefined)?.code;
  if (code === 'blocked') return Platform.OS === 'web' ? MESSAGES.micBlockedWeb : MESSAGES.micBlocked;
  if (code === 'denied') return MESSAGES.micRefused;
  if (code === 'failed') return MESSAGES.startProblem;

  const said = (e as Error | undefined)?.message ?? '';
  if (said === 'consent_not_saved') {
    return 'Gyan could not save your confirmation, so it has not started recording. Check your connection and try again.';
  }
  // A message the database wrote for a person -- the monthly limit, mostly. Those are already
  // plain sentences; anything else falls back rather than being shown raw.
  return said.includes(' ') ? said : MESSAGES.startProblem;
}

type Stage =
  | { name: 'before' }
  | { name: 'recording'; paused: boolean }
  | { name: 'sending'; message: string }
  /**
   * Nothing could be sent, and nothing is wrong.
   *
   * Its own stage rather than `failed`, because a phone recording that could not be uploaded is
   * NOT a failure: the whole file is sitting on the device, untouched, and Home will send it.
   * Showing it under a red border over the word "failed" would tell somebody their meeting was
   * lost at the exact moment it was completely safe.
   */
  | { name: 'later'; message: string }
  | { name: 'failed'; message: string };

export default function RecordScreen() {
  const router = useRouter();
  const { width } = useWindowDimensions();
  // A primary button is full width on a phone and the width of its words on a page. Without this
  // "Record" is a 768 point glowing bar at 1280 (docs/decisions.md, 2026-11-25).
  const wide = width >= WideBreakpoint;

  const recorder: MicRecorder = useMicRecorder();

  const [usage, setUsage] = useState<Usage>();
  const [planMinutes, setPlanMinutes] = useState<number | undefined>(undefined);
  /** undefined while we do not yet know whether this person has ever confirmed. */
  const [agreed, setAgreed] = useState<boolean | undefined>(undefined);
  const [confirmed, setConfirmed] = useState(false);
  const [title, setTitle] = useState('');
  /** The template this recording will be written up with. The person's default to start. */
  const [templateId, setTemplateId] = useState<string | null>(null);
  const [stage, setStage] = useState<Stage>({ name: 'before' });
  const HOLDS_SIGN_OUT = stage.name === 'recording' || stage.name === 'sending';

  /**
   * NOTHING SIGNS YOU OUT WHILE A RECORDING IS RUNNING.
   *
   * The founder reported this on 2026-12-17: they started a recording, went to work in another
   * tab -- which is exactly what this screen is for, because nothing joins the call and there is
   * nothing here to watch -- and Gyan's automatic sign-out threw them out from under it.
   *
   * It covers SENDING as well as recording. Finishing an hour-long meeting on a slow connection
   * can take longer than the whole timeout, and being signed out half way through would lose the
   * part that had not gone up yet.
   */
  useEffect(() => {
    if (!HOLDS_SIGN_OUT) return;
    return holdSignOut();
  }, [HOLDS_SIGN_OUT]);

  const [level, setLevel] = useState(0);
  const [heard, setHeard] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [upload, setUpload] = useState<UploadState>({ uploaded: 0, waiting: 0, struggling: false });
  const [pieceCount, setPieceCount] = useState(0);
  const [warning, setWarning] = useState<string>();
  const [quiet, setQuiet] = useState(false);
  const [starting, setStarting] = useState(false);

  const uploader = useRef<Uploader | undefined>(undefined);
  const meetingId = useRef<string | undefined>(undefined);
  const maxMinutes = useRef<number | undefined>(undefined);
  /**
   * Whether the recording has already been wrapped up.
   *
   * FIVE THINGS CAN END A RECORDING here and two of them can happen at once: Stop, the screen's
   * clock reaching the plan's limit, the OS stopping at the same limit a moment apart, the
   * database saying so when a piece lands, and a phone call. Without this guard a second run
   * would join the pieces again -- and the second join finds none, because the first tidied them
   * away, so it would report "Gyan did not get any sound" over a note that is perfectly fine.
   */
  const wrappingUp = useRef(false);
  /** Set when the person presses Pause, so an interruption is not mistaken for one. */
  const pausedOnPurpose = useRef(false);
  const quietSince = useRef<number | undefined>(undefined);

  useEffect(() => {
    getUsage().then(setUsage, () => undefined);
    getMeetingMinutesAllowed().then(setPlanMinutes, () => undefined);
    hasAgreedTo(PHONE_CONSENT_VERSION).then(setAgreed, () => setAgreed(false));
  }, []);

  // Everything let go on the way out: the microphone light goes out and the retry loop stops.
  // Without this, leaving the screen mid-recording would keep both running.
  useEffect(
    () => () => {
      recorder.release();
      uploader.current?.stop();
    },
    [recorder],
  );

  const limitReached = !!usage && isLimitReached(usage.used, usage.limit);
  /** The full confirmation is only for somebody who has never given it. */
  const needsConsent = agreed === false;
  const mayRecord = !needsConsent || confirmed;

  /** Stops everything, writes up what there is, and sends the person to the note. */
  const wrapUp = useCallback(
    async (reason: 'stopped' | 'limit' | 'interrupted', message: string) => {
      const id = meetingId.current;
      if (!id || wrappingUp.current) return;
      wrappingUp.current = true;
      setStage({ name: 'sending', message });

      await recorder.stop().catch(() => undefined);

      // ------------------------------------------------------------------------------------
      // THE ONE BRANCH ON WHICH MACHINE THIS IS.
      //
      // 'live' (a browser): the pieces have been going up all along, so there is nothing to cut
      // and the only thing left is to let the last few land.
      //
      // 'file' (a phone): the recorder has just closed one file, and until this moment not a
      // byte has left the phone. The file is cut into pieces here and each is written to the
      // phone's own storage before it is uploaded, so the rule holds -- a piece is never only in
      // a variable -- and a dropped connection costs a retry rather than the recording.
      // ------------------------------------------------------------------------------------
      // WHAT IS TRUE AT THIS MOMENT IS DIFFERENT ON THE TWO MACHINES, so the sentence is too.
      // On a phone not a byte has left yet and the whole recording is sitting on the device; in
      // a browser the pieces have been going up for the whole conversation and only the last few
      // are left. "The recording is on your phone" was shown for both, and in a browser it was
      // simply not true.
      const sending = recorder.kind === 'file' ? MESSAGES.keptOnPhone : SHARED.stillUploading;

      if (recorder.kind === 'file') {
        setStage({ name: 'sending', message: sending });
        try {
          const cut = await recorder.pieces();
          setPieceCount(cut.count);
          for (let i = 0; i < cut.count; i++) {
            uploader.current?.add(await cut.read(i), i);
          }
        } catch {
          // The recording is still on the phone and Home offers to finish it, which is a better
          // place to try again from than a screen somebody is about to leave.
          setStage({ name: 'failed', message: SHARED.joinProblem });
          return;
        }
      }

      // Everything waiting goes up before the pieces are joined. A phone recording's pieces are
      // bigger than a browser's and there may be a dozen of them, so this waits longer than the
      // browser screen's thirty seconds -- and if it is still not done, the pieces and the
      // recording both stay where they are and Home offers to finish it.
      setStage({ name: 'sending', message: sending });
      await uploader.current?.drain(recorder.kind === 'file' ? 120000 : 30000);
      uploader.current?.stop();

      if ((uploader.current?.state().uploaded ?? 0) === 0) {
        // ----------------------------------------------------------------------------------
        // NOTHING WAS SENT, AND WHAT THAT MEANS DEPENDS ON THE MACHINE.
        //
        // In a BROWSER it means the audio never left the tab, so there is genuinely nothing to
        // write up and the note is failed -- which is what has happened since prompt 14.6.
        //
        // On a PHONE it means the opposite. A phone does not upload until Stop, so somebody who
        // recorded an hour with no signal has uploaded nothing BY DEFINITION, and the entire
        // recording is on the device. Failing the note there would be wrong twice: it would tell
        // them their meeting was lost at the moment it was completely safe, and a failed note is
        // not offered by Finish it on Home, so it would also take away the way to send it.
        // The note is left exactly as it is, at Recording, which is what Home looks for.
        // ----------------------------------------------------------------------------------
        if (recorder.kind === 'file') {
          setStage({ name: 'later', message: MESSAGES.savedForLater });
          return;
        }
        await failRecording(id, SHARED.nothingRecorded);
        setStage({ name: 'failed', message: SHARED.nothingRecorded });
        return;
      }

      setStage({ name: 'sending', message: SHARED.joining });
      try {
        await finishRecording(id, reason);
      } catch {
        // The pieces are safe; only the hand-over failed. Home can finish it.
        setStage({ name: 'failed', message: SHARED.joinProblem });
        return;
      }
      // A long recording is joined a block at a time; this says how far it has got.
      const joined = await joinRecording(id, (done, total) => {
        setStage({ name: 'sending', message: joiningProgress(done, total) });
      });
      if (!joined.ok) {
        setStage({ name: 'failed', message: joined.message ?? SHARED.joinProblem });
        return;
      }
      // Safe on the server now, so the copy on the phone has done its job.
      await recorder.discard().catch(() => undefined);
      router.replace(`/note/${id}`);
    },
    [recorder, router],
  );

  /** The timer, the meter, the quiet warning and the limit, all on one beat. */
  useEffect(() => {
    if (stage.name !== 'recording') return;
    const tick = setInterval(() => {
      const seconds = recorder.seconds();
      setElapsed(seconds);
      const now = recorder.level();
      setLevel(now);
      const anything = recorder.heard();
      setHeard(anything);

      // Said quietly, after ten seconds, and never a reason to stop. A recording of a quiet
      // room is still a recording, and refusing to make one because nothing has been said yet
      // would be the screen second-guessing the person holding the phone.
      if (stage.paused) {
        quietSince.current = undefined;
        setQuiet(false);
      } else if (anything) {
        quietSince.current = undefined;
        setQuiet(false);
      } else {
        quietSince.current = quietSince.current ?? Date.now();
        setQuiet(Date.now() - quietSince.current > QUIET_AFTER_MS);
      }

      // The system took the microphone away -- a phone call, usually. Not a failure: what was
      // recorded is safe, and saying so is better than a timer that silently stopped moving.
      if (!stage.paused && !pausedOnPurpose.current && recorder.interrupted()) {
        clearInterval(tick);
        void wrapUp('interrupted', MESSAGES.interruptedByCall);
        return;
      }

      const allowed = maxMinutes.current;
      const where = limitState(seconds, allowed);
      if (allowed && where === 'warn') setWarning(limitWarning(seconds, allowed));
      if (allowed && where === 'over') {
        clearInterval(tick);
        void wrapUp('limit', limitStopped(allowed));
      }
    }, 1000);
    return () => clearInterval(tick);
  }, [recorder, stage, wrapUp]);

  /**
   * Asks the browser to put up its "leave site?" box before the page is closed mid-recording.
   *
   * Web only, and it can only ask: the words are the browser's own and no page may change them.
   * The sentence that IS true is printed on the screen instead.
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
    if (!usage || starting || !mayRecord) return;
    setStarting(true);
    setWarning(undefined);
    setQuiet(false);
    quietSince.current = undefined;

    try {
      // 1. THE CONFIRMATION IS WRITTEN DOWN BEFORE THE MICROPHONE IS EVEN ASKED FOR, and a
      //    failure to write it stops the recording. A first recording with no record behind it
      //    is the one outcome this feature must not have.
      if (needsConsent) {
        await agreeTo(PHONE_CONSENT_VERSION, phoneConsentFingerprint());
        setAgreed(true);
      }

      // 2. The microphone.
      const permission = await askForMicrophone();
      if (permission !== 'granted') {
        setStarting(false);
        setWarning(
          permission === 'blocked'
            ? Platform.OS === 'web'
              ? MESSAGES.micBlockedWeb
              : MESSAGES.micBlocked
            : MESSAGES.micRefused,
        );
        return;
      }

      // 3. Room on the phone, before a second is recorded. Asked against the longest recording
      //    this plan allows, because that is what might really happen.
      const allowed = effectiveMaxMinutes(planMinutes);
      const problem = spaceProblem(await freeSpace(), estimatedBytes(allowed));
      if (problem) {
        setStarting(false);
        setWarning(problem);
        return;
      }

      // 4. The note and the consent, written together -- which is also when the monthly limit is
      //    checked, so a refusal happens before a second is recorded.
      const made = await startRecording(usage.accountId, title.trim(), recorder.mimeType, 'phone');
      meetingId.current = made.meetingId;
      maxMinutes.current = made.maxMinutes;

      // The template the person picked below the clock. Swallowed on failure: a recording that
      // has already started must never be stopped because a template could not be set, and the
      // server falls back to their default and then to the general template by itself.
      if (templateId) void chooseNoteTemplate(made.meetingId, templateId).catch(() => undefined);

      uploader.current = makeUploader(
        usage.accountId,
        made.meetingId,
        (state) => {
          setUpload(state);
          // THE SERVER'S OWN VERDICT ON THE LENGTH LIMIT, which outranks the clock above.
          if (state.overLimitMinutes) void wrapUp('limit', limitStopped(state.overLimitMinutes));
        },
        {
          contentType: recorder.mimeType,
          partExtension: recorder.partExtension,
          // A phone's pieces are two megabytes of a file that was finished before any of it went
          // up, so the number of pieces says nothing about the length. The real recorded seconds
          // are already known by then, and that is what the database is told.
          secondsFor:
            recorder.kind === 'file' ? () => recorder.seconds() : undefined,
        },
      );

      // 5. Record. On a phone the plan's limit goes to the OS, which keeps counting when the
      //    screen is off; in a browser the screen's own clock does it.
      const limitSeconds = effectiveMaxMinutes(made.maxMinutes) * 60;
      // PASSED IN, NOT ASSIGNED ONTO THE RECORDER. The recorder is a memoised value and this
      // project builds with the React Compiler, which may freeze one -- writing a property onto
      // it is undefined behaviour that the linter catches and a device would not.
      await recorder.start(limitSeconds, made.meetingId, (part, index) =>
        uploader.current?.add(part, index),
      );

      pausedOnPurpose.current = false;
      wrappingUp.current = false;
      setElapsed(0);
      setStarting(false);
      setStage({ name: 'recording', paused: false });
    } catch (e) {
      setStarting(false);
      recorder.release();

      // A NOTE THAT WAS MADE AND THEN NEVER RECORDED MUST NOT SIT AT RECORDING FOR EVER.
      //
      // Everything that can refuse before the note exists does so above -- the confirmation, the
      // microphone, the room on the phone, the monthly limit. What is left is the recorder itself
      // failing to open after the note has been made, and until this was added that note stayed
      // on Home saying Recording, with nothing in it, and Home would never offer to finish it
      // because it has no pieces. Failing it says what happened and keeps it out of the way; a
      // failed note has never counted towards the month.
      const made = meetingId.current;
      if (made) {
        meetingId.current = undefined;
        await failRecording(made, MESSAGES.startProblem).catch(() => undefined);
      }

      setWarning(whyItDidNotStart(e));
      setStage({ name: 'before' });
    }
  }

  async function pause() {
    pausedOnPurpose.current = true;
    await recorder.pause().catch(() => undefined);
    setStage({ name: 'recording', paused: true });
  }

  async function resume() {
    await recorder.resume().catch(() => undefined);
    pausedOnPurpose.current = false;
    setStage({ name: 'recording', paused: false });
  }

  // -------------------------------------------------------------------------------------------
  // Not available here. Safari's recorder writes a container that cannot be cut into pieces, so
  // this is a statement of fact rather than a failure. A phone never reaches it.
  // -------------------------------------------------------------------------------------------
  if (!canRecord) {
    return (
      <Screen testID="record-screen">
        <BackLink label="New note" href="/new-note" helpId="record" />
        <Heading level={1}>Record</Heading>
        <GlassPanel style={{ gap: Spacing.three }} testID="record-unavailable">
          <Body>{unavailableReason === 'browser' ? MESSAGES.needsAnotherBrowser : MESSAGES.startProblem}</Body>
          <View style={wide ? { alignSelf: 'flex-start' } : undefined}>
            <Button label="Back to New note" variant="secondary" onPress={() => router.replace('/new-note')} />
          </View>
        </GlassPanel>
      </Screen>
    );
  }

  // Live. Worth a name of its own because three things on this screen turn over together the
  // moment a recording starts: the title stands down so the clock can be the one large thing, the
  // instruction about telling the room is replaced by a notice the room can read, and the screen
  // stretches to the window so that notice can sit at the bottom where somebody leaning over the
  // phone will find it.
  const live = stage.name === 'recording';

  return (
    <Screen testID="record-screen" style={live ? { flex: 1 } : undefined}>
      <BackLink label="New note" href="/new-note" helpId="record" />
      {/* THE LEAD IS THE INSTRUCTION, NOT A DESCRIPTION, and the first version had it the other
          way round. Under the title it said "Gyan records the people in the room with you and
          writes up what was said" -- which the card they just tapped had already told them -- and
          the one sentence that asks something of them sat four elements lower in the same grey
          as everything else. Telling the room is the only thing that tells the other people
          anything, so it goes where the eye lands and nothing competes with it. It is also the
          half of the consent promise that survives asking the long confirmation once. */}
      {/* AND IT GOES AWAY ONCE RECORDING STARTS, both halves of it. The instruction asks for
          something that can only be done "before you start", so from the moment there is a
          recording it is asking for a moment that has gone -- and it was asking for it from the
          most prominent spot on the screen, which is the place a notice that IS still true has to
          go. PHONE_RECORDING_NOTICE takes over at the bottom of this screen. The title steps
          aside with it because `display` means the single largest thing on a screen: a 26 point
          "Record" above a 40 point clock makes two large things, and then neither is. */}
      {live ? null : (
        <View style={{ gap: Spacing.two }}>
          <Heading level={1}>Record</Heading>
          <Body testID="record-reminder">{PHONE_CONSENT_REMINDER}</Body>
        </View>
      )}

      {limitReached ? (
        <Body color="danger" accessibilityRole="alert" testID="record-limit">
          {SHARED.limitReachedMonth}
        </Body>
      ) : null}

      {/* ----------------------------------------------------------------------------------- */}
      {/* Before. On a first recording the confirmation comes first and the button does not    */}
      {/* exist until it is ticked. Afterwards, the one-line reminder, every single time.      */}
      {/* ----------------------------------------------------------------------------------- */}
      {stage.name === 'before' && !limitReached ? (
        <>
          {needsConsent ? (
            <Section title={PHONE_CONSENT_TITLE}>
              {/* Four lines rather than a list: the first three are facts about what will
                  happen, the last is the thing being confirmed. Nothing here is in an order. */}
              <View style={{ gap: Spacing.three }}>
                {PHONE_CONSENT_LINES.map((line) => (
                  <Body key={line}>{line}</Body>
                ))}
              </View>

              {/* The whole row is the target, not the 24 point square. */}
              <Pressable
                testID="record-consent"
                accessibilityRole="checkbox"
                accessibilityState={{ checked: confirmed }}
                // Phones read accessibilityState; the web reads nothing from it -- react-native-web
                // 0.21 drops a Pressable's checked/selected silently, so on the web app this box
                // announced itself as a checkbox with no indication of whether it was ticked. On a
                // CONSENT box that is the worst place in Gyan for it. Found 2026-12-14.
                aria-checked={confirmed}
                accessibilityLabel={PHONE_CONSENT_TICK}
                onPress={() => setConfirmed((was) => !was)}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: Spacing.three,
                  minHeight: MinTouchTarget,
                }}>
                <TickBox checked={confirmed} nudgeDown />
                <View style={{ flex: 1 }}>
                  <Body>{PHONE_CONSENT_TICK}</Body>
                </View>
              </Pressable>

              {/* Said on the screen, not only in a file, so anybody testing it can see at a
                  glance that these words are not signed off. */}
              <Body small color="textSecondary">
                {BOT_CONSENT_STATUS} wording: a lawyer has not checked these words yet.
              </Body>
            </Section>
          ) : null}

          {mayRecord ? (
            /* NO "This note" HEADING OVER THIS. It labelled a single optional field, which is a
               label that earns nothing -- and a heading above a lone input is one of the
               commonest tells of a screen assembled rather than designed. */
            <View style={{ gap: Spacing.three }}>
              <TextField
                testID="record-title"
                label="Title (optional)"
                value={title}
                onChangeText={setTitle}
                editable={!starting}
              />
              <TemplateRow testID="record-template" onChange={setTemplateId} />
              {/* Centred on a phone, where it is the only thing on the screen and both thumbs
                  can reach it. Left on a wide window, with everything else on that edge. */}
              <View style={wide ? { alignSelf: 'flex-start' } : { alignItems: 'center' }}>
                <Button
                  testID="record-start"
                  label="Record"
                  variant="record"
                  round
                  loading={starting}
                  disabled={!usage || starting || agreed === undefined}
                  onPress={start}
                />
              </View>
              {/* One quiet line, under the button rather than over it: a fact worth knowing once,
                  on a screen whose job is a single orange button. The five-minute warning and
                  the clean stop at the limit are still there; this is so nobody finds out at
                  minute fifty-five of a meeting they cannot hold again. */}
              {lengthNote(planMinutes) ? (
                <Body small color="textSecondary" testID="record-length-note">
                  {lengthNote(planMinutes)}
                </Body>
              ) : null}
            </View>
          ) : (
            <Body small color="textSecondary" testID="record-not-ticked">
              {MESSAGES.notTicked}
            </Body>
          )}
        </>
      ) : null}

      {/* ----------------------------------------------------------------------------------- */}
      {/* Recording. Almost empty on purpose: the person is in a conversation, not on a screen. */}
      {/* ----------------------------------------------------------------------------------- */}
      {stage.name === 'recording' ? (
        /* `marginTop: 'auto'` here and on the notice below splits the empty half of the screen in
           two rather than leaving all of it in one lump. The screen is deliberately almost empty
           while recording, but emptiness collected at the bottom reads as a page that failed to
           finish loading; the same emptiness shared out reads as room. It drops the clock to
           about a third of the way down, which is where a phone lying flat on a table is read
           from. */
        <GlassPanel style={{ gap: Spacing.four, marginTop: 'auto' }} testID="record-recording">
          {/* Centred on a phone and left on a wide window, the same rule the Record button
              follows. On a phone this is the only thing anybody glances at mid-conversation, so
              it sits in the middle of the glass with nothing beside it to share the line with. */}
          <View style={wide ? undefined : { alignItems: 'center' }}>
            <RecordingTime
              label={formatTime(elapsed * 1000)}
              paused={stage.paused}
              testID="record-timer"
            />
          </View>

          <LevelMeter
            label={stage.paused ? 'Paused' : 'You and the room'}
            level={stage.paused ? 0 : level}
            heard={heard}
            testID="record-level"
          />

          <View style={{ gap: Spacing.two }}>
            <Body small color="textSecondary" testID="record-upload-state">
              {recorder.kind === 'file'
                ? MESSAGES.closingIsSafe
                : upload.struggling
                  ? SHARED.uploadRetrying
                  : upload.waiting > 0
                    ? SHARED.savedHere
                    : // From the STATE, not from the uploader. Reading a ref while rendering is
                      // a React rule this broke, and the number is already here: in a browser one
                      // piece IS five seconds of audio, which is the whole reason this branch is
                      // the browser's and not the phone's.
                      savedSoFar(upload.uploaded * PART_SECONDS, elapsed)}
            </Body>
            {quiet ? (
              <Body small color="danger" accessibilityRole="alert" testID="record-quiet">
                {MESSAGES.quiet}
              </Body>
            ) : null}
            {warning ? (
              <Body small color="danger" accessibilityRole="alert" testID="record-warning">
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
              testID="record-stop"
              label="Stop recording"
              variant="record"
              onPress={() => wrapUp('stopped', MESSAGES.stopped)}
            />
            {stage.paused ? (
              <Button testID="record-resume" label="Resume" variant="secondary" onPress={resume} />
            ) : (
              <Button testID="record-pause" label="Pause" variant="secondary" onPress={pause} />
            )}
          </View>

          {stage.paused ? (
            <Body small color="textSecondary">
              Paused. The timer stops while you are paused, so a pause does not count against your
              plan&rsquo;s length limit.
            </Body>
          ) : null}
        </GlassPanel>
      ) : null}

      {/* ----------------------------------------------------------------------------------- */}
      {/* THE NOTICE FOR THE ROOM, at the bottom and outside the glass.                        */}
      {/*                                                                                      */}
      {/* It is not in the panel with the clock and the buttons because it is not addressed to  */}
      {/* the same person. Everything inside that panel is for whoever is holding the phone;    */}
      {/* this is for whoever picks it up or leans over to read it, which is why it sits at the  */}
      {/* far edge of the screen in plain body text rather than as one more line of controls.   */}
      {/*                                                                                      */}
      {/* NOT WHILE PAUSED. It says Gyan is recording this conversation, and while paused that  */}
      {/* is not true. A consent notice that overstates by even one sentence is worse than the  */}
      {/* silence, and the panel already says Paused in three places -- the meter's label, the  */}
      {/* stopped clock and the line under the buttons.                                        */}
      {/*                                                                                      */}
      {/* THE SLOT STAYS EVEN WHEN THE WORDS DO NOT. Pausing emptied it, the auto margin above   */}
      {/* swallowed the whole bottom half, and the clock slid to the bottom of the screen and    */}
      {/* back again on resume. A panel that jumps about is a panel somebody looks at instead of */}
      {/* the conversation they are in. An empty view with the same auto margin holds the shape. */}
      {live ? (
        <View style={{ marginTop: 'auto' }}>
          {stage.paused ? null : <Body testID="record-notice">{PHONE_RECORDING_NOTICE}</Body>}
        </View>
      ) : null}

      {/* ----------------------------------------------------------------------------------- */}
      {stage.name === 'sending' ? (
        <GlassPanel accessibilityRole="progressbar" accessibilityLabel="Sending the recording">
          <Body testID="record-sending">{stage.message}</Body>
          {pieceCount > 0 ? (
            <Body small color="textSecondary" testID="record-pieces">
              {sentSoFar(upload.uploaded, pieceCount)}
            </Body>
          ) : null}
          <View
            style={{
              height: 8,
              borderRadius: Radius.pill,
              backgroundColor: Colors.skeleton,
              overflow: 'hidden',
              marginTop: Spacing.three,
            }}>
            <View
              style={{
                height: 8,
                width: pieceCount > 0 ? `${Math.min(100, Math.round((upload.uploaded / pieceCount) * 100))}%` : '35%',
                backgroundColor: Colors.brand,
                borderRadius: Radius.pill,
              }}
            />
          </View>
        </GlassPanel>
      ) : null}

      {stage.name === 'later' ? (
        <GlassPanel style={{ gap: Spacing.three, borderLeftWidth: 3, borderLeftColor: Colors.record }}>
          <Body accessibilityRole="alert" testID="record-later">
            {stage.message}
          </Body>
          <View style={wide ? { alignSelf: 'flex-start' } : undefined}>
            <Button label="Go to Home" variant="secondary" onPress={() => router.replace('/')} />
          </View>
        </GlassPanel>
      ) : null}

      {stage.name === 'failed' ? (
        <GlassPanel style={{ borderColor: Colors.dangerBorder, gap: Spacing.three }}>
          <Body color="danger" accessibilityRole="alert" testID="record-failed">
            {stage.message}
          </Body>
          <View style={wide ? { alignSelf: 'flex-start' } : undefined}>
            <Button label="Back to New note" variant="secondary" onPress={() => router.replace('/new-note')} />
          </View>
        </GlassPanel>
      ) : null}

      {/* The warning from a go that did not get started sits with the stage it belongs to. */}
      {stage.name === 'before' && warning ? (
        <Body color="danger" accessibilityRole="alert" testID="record-warning">
          {warning}
        </Body>
      ) : null}
    </Screen>
  );
}
