/**
 * Recording a meeting from the browser, from the app's side -- the half that is not the browser.
 *
 * WHAT IS IN HERE AND WHY IT IS SPLIT THIS WAY. Everything in this file is plain arithmetic,
 * plain words and database calls, so it can be unit-tested without a browser. The part that
 * genuinely needs `getDisplayMedia`, `AudioContext` and `MediaRecorder` lives in
 * `src/lib/browser-capture.web.ts`, with a stub beside it for phones, which is the same shape
 * `audio-extract.ts` / `.web.ts` already uses.
 *
 * IT NOW SERVES TWO KINDS OF RECORDING, NOT ONE (prompt 17). Recording the people in the room
 * with you, on a phone's own microphone, goes through the same four doors: a note and a consent
 * written together, a count of the pieces as they land, a finish, and a server-side join. Only
 * `kind` differs. The things that are genuinely different about a phone -- the audio settings, the
 * decibel arithmetic, its own words -- are in `src/lib/phone-recording.ts`, and the microphone
 * itself is in `src/lib/mic-capture.ts` / `.web.ts`.
 *
 * NOTHING IN HERE IS A LIMIT. How long a recording may be comes out of `plans.max_meeting_minutes`
 * and is handed back by the database when a recording starts. The monthly meeting count is checked
 * by the database before a second is recorded. There is no number in this file that a plan decides.
 */
import {
  BROWSER_CONSENT_VERSION,
  browserConsentFingerprint,
  PHONE_CONSENT_VERSION,
  phoneConsentFingerprint,
} from '@/content/bot-consent';
import { PHONE_FILE_NAME, PHONE_MIME, PHONE_PART_EXTENSION } from '@/lib/phone-recording';
import { newId } from '@/lib/new-id';
import { getSupabase } from '@/lib/supabase';

/**
 * Which kind of recording a row is. It is the note's `source` too, so there is one word for it
 * rather than two that could disagree.
 */
export type RecordingKind = 'browser' | 'phone';

/**
 * What a recording is IN, decided by what the recorder actually produced.
 *
 * THE BUG THIS REPLACED, found by the founder on 2026-12-14 on the first real recording ever
 * made. These two used to be chosen by the KIND of recording, and the kind is not the same
 * question as the container. The Record screen records the room on a phone AND in a browser --
 * one kind, because it asks for one confirmation and makes one sort of note -- but a phone
 * writes MPEG-4 and a browser writes WebM, because a browser cannot produce an MPEG-4 that is
 * safe to cut into pieces. So recording the room on a laptop uploaded `000000.webm` while the
 * server, reading the note's source, went looking for `000000.m4a`, found nothing, and said
 * "Gyan did not get any sound from that recording" over a recording that was sitting right
 * there. Both halves of the same question now read the mime type the recorder itself reported,
 * which the app sends at the start and the database has stored in `mime_type` all along.
 *
 * `supabase/functions/join-recording/settings.ts` holds the same table, because a server
 * function cannot import from the app, and `__tests__/phone-recording-test.ts` fails if the two
 * ever drift -- the same arrangement the consent wording uses.
 */
export type Container = {
  /** What the joined recording is called. */
  fileName: string;
  /** What the pieces and the joined file are uploaded as. */
  contentType: string;
  /** What each piece is called: `000000` and this. */
  partExtension: string;
};

export const CONTAINERS: Record<'webm' | 'mp4', Container> = {
  webm: { fileName: 'meeting.webm', contentType: 'audio/webm', partExtension: '.webm' },
  mp4: { fileName: PHONE_FILE_NAME, contentType: PHONE_MIME, partExtension: PHONE_PART_EXTENSION },
};

/**
 * Which container a mime type means. Anything unrecognised is WebM, because that is what every
 * browser produces and what every recording before prompt 17 was.
 */
export function containerFor(mime: string | undefined): Container {
  return /^audio\/(mp4|m4a|x-m4a|aac)/i.test(mime ?? '') ? CONTAINERS.mp4 : CONTAINERS.webm;
}

export function partExtensionFor(mime: string | undefined): string {
  return containerFor(mime).partExtension;
}

export function fileNameFor(mime: string | undefined): string {
  return containerFor(mime).fileName;
}

/**
 * How loud counts as "something is arriving".
 *
 * Measured as root-mean-square over one reading of the waveform, where 0 is perfect silence and
 * 1 is as loud as the format can go. 0.004 is about -48 dB: comfortably above the noise a muted
 * microphone or a silent tab produces, and comfortably below anything a person or a call makes.
 *
 * Why a floor at all rather than "is it exactly zero". A muted browser tab does not hand over
 * silence; it hands over an almost-silent stream with a little dither in it. A check for zero
 * would pass a tab that is sending nothing anybody can hear.
 */
export const SILENCE_FLOOR = 0.004;

/** How long to listen before deciding, in milliseconds. Long enough for somebody to say a word. */
export const LISTEN_MS = 3000;

/**
 * How long Gyan keeps listening for both sides before it hands the tab back.
 *
 * Five minutes is long enough to cover the ordinary reason a meeting is quiet -- it has not begun
 * yet, somebody is still joining -- and short enough that a tab shared and forgotten does not sit
 * there sharing, and holding the automatic sign-out open, all night.
 */
export const LISTEN_GIVE_UP_MS = 5 * 60 * 1000;

/** How close to the plan's limit before the person is warned, in seconds. */
export const WARN_BEFORE_SECONDS = 300;

/** How much audio is in one piece. Five seconds is the unit of what can be lost. */
export const PART_SECONDS = 5;

export const MESSAGES = {
  // --- not available here ---
  needsChromium:
    'Recording a call needs Google Chrome, Microsoft Edge or another Chromium browser on a computer. Safari and Firefox cannot hand Gyan the sound from a meeting tab. You can still upload a recording, or send a bot to the call.',
  notOnPhone:
    'A phone browser cannot capture the sound of another app, so recording a call is only on a computer. To record people in the room with you, use Record.',

  // --- getting the sound ---
  pickerCancelled: 'No tab was shared, so nothing was recorded. Press Start when you are ready.',
  noAudioTrack:
    'You shared the tab, but not its sound. Press Start again, choose the meeting’s tab, and turn on “Also share tab audio” at the bottom of the box before you press Share.',
  noMicPermission:
    'Gyan needs your microphone to record your own voice. Allow it in the browser’s address bar, then press Start again.',
  silentTab:
    'Gyan can hear you, but nothing from the meeting tab. Check the call is not muted, and that you shared the meeting’s tab and not this one.',
  silentMic:
    'Gyan can hear the meeting, but not you. Say something, check your microphone is not muted, and press Check again.',
  silentBoth:
    'Gyan cannot hear anything yet. Say something, and make sure the call is not muted. Gyan keeps listening and starts on its own.',
  gaveUpListening:
    'Gyan listened for five minutes and never heard the meeting, so it stopped sharing and recorded nothing. Nothing has been counted against your plan. Start again once the call is running and you can hear people talking.',
  captureProblem:
    'Gyan could not start recording in this browser. Please reload the page and try again.',
  tabStopped:
    'Sharing stopped, so Gyan stopped recording. Everything up to that point is being written up.',

  // --- consent ---
  notTicked: 'Tick the box above to start recording.',

  // --- saving and uploading ---
  savedHere: 'Saved on this computer, waiting to upload.',
  uploadRetrying:
    'Gyan cannot reach the internet. It is still recording, and everything is saved on this computer until the connection comes back.',
  stillUploading: 'Recording stopped. Sending the last pieces…',
  joining: 'Putting the recording together…',
  // --- putting the pieces together ---
  //
  // THREE SENTENCES WHERE THERE USED TO BE ONE, and that is the point of them. Until 2026-12-19
  // the app's "could not reach the server" and the server's "could not join the pieces" were the
  // SAME STRING, so a real failure -- the server being killed half way through a 165-piece join
  // -- was indistinguishable from a dropped connection. It took a live reproduction to tell
  // which it had been. Each one now says what happened and what to do about it.
  //
  // All three point at "Finish it" on Home, which exists. The old wording sent people to a
  // "Retry" button on the note screen that was never built for a note stuck at Uploading.
  joinProblem:
    'Gyan saved your recording but could not put it together just now. Your recording is safe — open Home and press “Finish it” to carry on.',
  cannotReachServer:
    'Gyan could not reach the server to finish that recording. Your recording is safe — check your connection, then open Home and press “Finish it”.',
  joinTakingTooLong:
    'That is a long recording and Gyan is still putting it together. Nothing is lost — open Home and press “Finish it” to carry on from where it got to.',
  nothingRecorded:
    'Gyan did not get any sound, so there is nothing to write up. Nothing has been counted against your plan.',
  interrupted:
    'This recording stopped before you pressed Stop. Everything that reached Gyan is still here.',

  // --- starting ---
  limitReachedMonth:
    'You have used all your meetings this month, so Gyan cannot start a recording. They start again on the 1st. Pasting text still works.',
  startProblem: 'Gyan could not start a recording just now. Please try again.',

  /**
   * Said ON THE SCREEN while recording, because the browser's own box cannot say it.
   *
   * This used to be the text handed to `beforeunload`, which never showed it. MDN is explicit:
   * a page can "only show a generic browser-specified string in the displayed dialog. This
   * cannot be controlled by the webpage code." What Chrome actually puts up is "Leave site?
   * Changes you made may not be saved." -- which here is not merely generic but WRONG: the
   * recording has been uploaded in five-second pieces the whole time, so what is saved is
   * nearly all of it. Somebody reading Chrome's box is being told the opposite of the truth.
   *
   * So the true sentence lives on the page, where Gyan controls the words, and the browser's box
   * is left to be the blunt instrument it is. Found on 2026-12-02 from the founder's screenshot.
   */
  closingIsSafe:
    'If this tab closes, Gyan keeps every piece it has already saved. Finish the note from Home.',
} as const;

/**
 * "Saved so far: 0:35 of 1:04." -- both numbers, always.
 *
 * WHY BOTH. It used to say only the first one, and that is how a recording can fall minutes
 * behind without anybody being able to tell. The founder's own screenshot showed 0:35 saved
 * against a clock reading 1:04, and there was no way to know from the screen whether that was
 * normal. Sending happens a piece at a time, so being ONE piece behind -- five seconds -- is the
 * healthy state and always true; anything more means the connection is not keeping up. Printing
 * the pair makes the difference between those two readable at a glance and costs three words.
 *
 * It deliberately does not judge. There is no threshold here that decides when a gap is "bad",
 * because the honest answer depends on the connection, and a number somebody can read beats a
 * verdict Gyan would have to guess at.
 */
export function savedSoFar(savedSeconds: number, elapsedSeconds: number): string {
  const clock = (total: number) => {
    const safe = Number.isFinite(total) && total > 0 ? Math.floor(total) : 0;
    return `${Math.floor(safe / 60)}:${String(safe % 60).padStart(2, '0')}`;
  };
  // Never claim more is saved than has been recorded, which rounding at the last piece can do.
  const saved = Math.min(savedSeconds, Math.max(elapsedSeconds, 0));
  return `Saved so far: ${clock(saved)} of ${clock(elapsedSeconds)}.`;
}

/**
 * The numbered instructions shown BEFORE the browser's own box opens.
 *
 * They are here rather than written into the screen because the browser's box is drawn by the
 * browser, outside the page, so no screenshot of Gyan can ever show it. Words are all Gyan has,
 * and words that are wrong are worse than none -- which is why the founder's checklist asks them
 * to read these against the real box.
 */
export const PICKER_STEPS = [
  'Open the meeting in another tab of this browser.',
  'Press Start recording. The browser will ask what you want to share.',
  'Choose Chrome Tab, then the meeting’s tab.',
  'Turn on “Also share tab audio” at the bottom. Without it Gyan gets no sound at all.',
  'Press Share.',
] as const;

/** Loudness of one reading of the waveform, 0 to 1. */
export function loudness(samples: Uint8Array): number {
  if (samples.length === 0) return 0;
  let sum = 0;
  for (let i = 0; i < samples.length; i++) {
    // The browser hands back bytes where 128 is silence, so the middle has to come out first.
    const centred = (samples[i] - 128) / 128;
    sum += centred * centred;
  }
  const rms = Math.sqrt(sum / samples.length);
  // Never hand back something that is not a number. An odd reading from the browser would
  // otherwise make every comparison against the floor false in a way that reads as silence
  // rather than as a problem.
  return Number.isFinite(rms) ? rms : 0;
}

export type Heard = { mic: boolean; tab: boolean };

/** Which of the two sources has been heard above the floor. */
export function heardFrom(micPeak: number, tabPeak: number): Heard {
  return { mic: micPeak > SILENCE_FLOOR, tab: tabPeak > SILENCE_FLOOR };
}

/**
 * What to say after listening. Undefined means both sources arrived and recording can start.
 *
 * The three messages are deliberately different, because the thing to do about each is different:
 * a silent tab is usually the wrong tab or a muted call, a silent microphone is usually the
 * person not having spoken yet, and both silent is usually neither.
 */
export function listenProblem(heard: Heard): string | undefined {
  if (heard.mic && heard.tab) return undefined;
  if (!heard.mic && !heard.tab) return MESSAGES.silentBoth;
  if (!heard.tab) return MESSAGES.silentTab;
  return MESSAGES.silentMic;
}

export type LimitState = 'ok' | 'warn' | 'over';

/** How the recording stands against the plan's length limit. */
export function limitState(seconds: number, maxMinutes?: number): LimitState {
  if (!maxMinutes || maxMinutes <= 0) return 'ok';
  const allowed = maxMinutes * 60;
  if (seconds >= allowed) return 'over';
  if (seconds >= allowed - WARN_BEFORE_SECONDS) return 'warn';
  return 'ok';
}

/** The warning as the limit comes up, in plain words. */
export function limitWarning(seconds: number, maxMinutes: number): string {
  const left = Math.max(0, Math.ceil((maxMinutes * 60 - seconds) / 60));
  const minutes = left === 1 ? '1 minute' : `${left} minutes`;
  return `${minutes} left. Your plan allows ${maxMinutes} minutes in one note, and Gyan will stop there and write up what it has.`;
}

/** What is said when the limit stops the recording. It is not a failure and does not say so. */
export function limitStopped(maxMinutes: number): string {
  return `Your plan allows ${maxMinutes} minutes in one note, so Gyan stopped there. It is writing up everything it recorded.`;
}

/**
 * Where one piece of a recording is kept.
 *
 * Padded to six digits so the pieces sort in the order they were made when the server lists them.
 * The server joins them in that order, and a recording is only as good as that order being right.
 */
export function partPath(
  accountId: string,
  meetingId: string,
  index: number,
  ext: string = '.webm',
): string {
  return `${accountId}/${meetingId}/parts/${String(index).padStart(6, '0')}${ext}`;
}

/** Where the joined recording ends up. The server writes this, not the app. */
export function recordingPath(
  accountId: string,
  meetingId: string,
  fileName: string = 'meeting.webm',
): string {
  return `${accountId}/${meetingId}/${fileName}`;
}

/** A note being recorded right now, or one left behind by a tab or an app that closed. */
export type Unfinished = {
  meetingId: string;
  title: string;
  partsUploaded: number;
  secondsRecorded: number;
  startedAt: string;
  /**
   * Which kind it is, because finishing one is not the same work as finishing the other: a
   * browser recording's pieces are waiting in the browser's own storage, and a phone recording's
   * are read out of the one file still sitting on the phone.
   */
  kind: RecordingKind;
  /**
   * What the recorder produced, which is NOT decided by `kind`: the Record screen makes a
   * 'phone' recording in a browser too, and a browser writes WebM. Finishing one has to send
   * its pieces under the extension they were made with, or the server will not find them.
   */
  mime: string;
};

/**
 * Starts a recording: the note and the consent, written together.
 *
 * The note's id is made HERE, the same reasoning `create_note` and `startBot` use: pressing Start
 * twice cannot make two notes, because the second one hits the same primary key.
 *
 * Hands back the plan's length limit, so the screen can count down to it without a second call.
 */
export async function startRecording(
  accountId: string,
  title: string,
  mimeType: string,
  kind: RecordingKind = 'browser',
): Promise<{ meetingId: string; maxMinutes?: number }> {
  const meetingId = newId();
  // Each kind sends its OWN consent version and its own fingerprint, which is the whole reason
  // `bot-consent.ts` keeps a separate fingerprint function per set: a lawyer rewording the browser
  // lines must not invalidate a confirmation somebody gave for recording a room.
  const consent =
    kind === 'phone'
      ? { version: PHONE_CONSENT_VERSION, hash: phoneConsentFingerprint() }
      : { version: BROWSER_CONSENT_VERSION, hash: browserConsentFingerprint() };
  const { data, error } = await getSupabase().rpc('start_browser_recording', {
    p_meeting_id: meetingId,
    p_account_id: accountId,
    // Named after what the recorder PRODUCES, not after the kind of recording this is. The
    // server works the same name out from the same mime type, and the two must agree or the
    // joined file lands somewhere the transcript step never looks.
    p_file_path: recordingPath(accountId, meetingId, fileNameFor(mimeType)),
    p_title: title,
    p_consent_version: consent.version,
    p_consent_hash: consent.hash,
    p_mime: mimeType,
    p_kind: kind,
  });
  if (error) {
    const said = error.message ?? '';
    throw new Error(said.includes('limit_reached') ? MESSAGES.limitReachedMonth : MESSAGES.startProblem);
  }
  return {
    meetingId,
    maxMinutes: typeof data === 'number' && Number.isFinite(data) && data > 0 ? data : undefined,
  };
}

/**
 * Tells the database a piece has landed, and asks whether the plan's limit has been passed.
 *
 * Totals are sent rather than increments, so a call retried after a flaky connection cannot
 * double-count and an answer arriving out of order cannot wind the count backwards.
 *
 * A failure here is deliberately swallowed into "do not know". The piece is already in storage,
 * which is the part that matters; losing the count costs the countdown, not the recording.
 */
export async function recordPart(
  meetingId: string,
  parts: number,
  seconds: number,
): Promise<number | undefined> {
  const { data, error } = await getSupabase().rpc('record_recording_part', {
    p_meeting_id: meetingId,
    p_parts: parts,
    p_seconds: seconds,
  });
  if (error) return undefined;
  return typeof data === 'number' && Number.isFinite(data) ? data : undefined;
}

/**
 * What the screen says while a long recording is being put together a block at a time.
 *
 * Kept out of `MESSAGES` on purpose: everything in there is a finished sentence, and a test
 * walks the lot of them checking they read as plain words. A function is not a sentence.
 */
export function joiningProgress(joined: number, total: number): string {
  const done = Math.min(99, Math.round((joined / Math.max(1, total)) * 100));
  return `Putting your recording together… ${done}%`;
}

export type FinishedReason = 'stopped' | 'limit' | 'interrupted';

/** Recording -> Uploading. Doing it twice is not an error. */
export async function finishRecording(meetingId: string, reason: FinishedReason): Promise<void> {
  const { error } = await getSupabase().rpc('finish_browser_recording', {
    p_meeting_id: meetingId,
    p_reason: reason,
  });
  if (error) throw new Error(MESSAGES.joinProblem);
}

/** A recording that got no sound at all. A failed note never counts toward the month. */
export async function failRecording(meetingId: string, message: string): Promise<void> {
  await getSupabase().rpc('fail_browser_recording', {
    p_meeting_id: meetingId,
    p_message: message,
  });
}

/**
 * Asks the server to join the pieces into one file and queue the note.
 *
 * This is the only step the app cannot do for itself: joining needs to read every piece back out
 * of a private bucket, which the app is not allowed to do with other people's rules in the way,
 * and queueing a note is a door the database gives to the server alone.
 */
export async function joinRecording(
  meetingId: string,
  onProgress?: (joined: number, total: number) => void,
): Promise<{ ok: boolean; message?: string }> {
  // A LONG RECORDING TAKES SEVERAL CALLS, and this is the loop that makes them.
  //
  // The server joins what it can inside the budget the platform gives it, writes that much down,
  // and says how far it got. Nothing has gone wrong when that happens -- there is simply more to
  // do -- so this asks again from where it left off. See the long note at the top of
  // `supabase/functions/join-recording/pipeline.ts` for why the work is split up at all.
  //
  // THE COUNT IS A STOP, NOT A SCHEDULE. Each call joins a block, so a four-hour recording needs
  // about ten. Twice that is room for a retry or two; past it something is wrong in a way that
  // asking again will not fix, and a loop that never gives up would hammer the server for ever.
  const MOST_CALLS = 24;
  for (let call = 0; call < MOST_CALLS; call++) {
    const { data, error } = (await getSupabase().functions.invoke('join-recording', {
      body: { meeting_id: meetingId },
    })) as {
      data: { ok?: boolean; done?: boolean; message?: string; joined_parts?: number; total_parts?: number } | null;
      error: unknown;
    };

    // `error` is the app not getting an answer at all; `!data.ok` is the server answering that it
    // could not. They are different things and they now say different things, because telling
    // them apart is what turns "it did not work" into something somebody can act on.
    if (error) return { ok: false, message: MESSAGES.cannotReachServer };
    if (!data?.ok) return { ok: false, message: data?.message ?? MESSAGES.joinProblem };

    if (data.done !== false) return { ok: true };

    onProgress?.(data.joined_parts ?? 0, data.total_parts ?? 0);
  }
  // Still not finished after all those calls. The pieces are untouched, so this is a "try again
  // later", never a lost recording.
  return { ok: false, message: MESSAGES.joinTakingTooLong };
}

/** Recordings on this account that nobody has finished -- usually a tab that was closed. */
export async function listUnfinished(accountId: string): Promise<Unfinished[]> {
  // A NOTE STUCK AT "UPLOADING" BELONGS HERE TOO, and leaving it out was a dead end.
  //
  // This used to ask only for recordings with no `finished_at` and a note still at 'recording' --
  // that is, a tab that closed mid-meeting. It missed the other way a recording gets stranded,
  // which is the one that actually happened to the founder on 2026-12-19: Stop was pressed, the
  // recording was finished properly, and then the JOIN failed. That note has `finished_at` set
  // and sits at 'uploading', so it matched neither test. Nothing anywhere offered to finish it,
  // while the server's own message was telling the founder to press a "Retry" button on the note
  // screen that does not exist for an uploading note. The recording was perfectly safe in the
  // bucket and completely unreachable.
  //
  // The status is filtered by the DATABASE rather than here, with an inner join, so the handful
  // of rows that come back are the stranded ones. Filtering afterwards would let a few finished
  // recordings use up the limit and hide an older one that still needs rescuing.
  const { data, error } = await getSupabase()
    .from('browser_recordings')
    .select('meeting_id, kind, mime_type, parts_uploaded, seconds_recorded, created_at, meetings!inner(title, status)')
    .eq('account_id', accountId)
    .in('meetings.status', ['recording', 'uploading'])
    .order('created_at', { ascending: false })
    .limit(10);
  if (error || !Array.isArray(data)) return [];
  return data
    .map((row) => {
      const r = row as Record<string, unknown>;
      const note = (Array.isArray(r.meetings) ? r.meetings[0] : r.meetings) as
        | Record<string, unknown>
        | undefined;
      return {
        meetingId: typeof r.meeting_id === 'string' ? r.meeting_id : '',
        title: typeof note?.title === 'string' && note.title.trim() !== '' ? note.title : 'Untitled note',
        partsUploaded: typeof r.parts_uploaded === 'number' ? r.parts_uploaded : 0,
        secondsRecorded: typeof r.seconds_recorded === 'number' ? r.seconds_recorded : 0,
        startedAt: typeof r.created_at === 'string' ? r.created_at : '',
        status: typeof note?.status === 'string' ? note.status : '',
        // A row written before prompt 17 has no kind, and a missing one means browser -- the
        // same default the column itself carries, so an old row reads the same either way.
        kind: (r.kind === 'phone' ? 'phone' : 'browser') as RecordingKind,
        // What it was actually recorded in. Missing reads as WebM, which every recording made
        // before prompt 17 was.
        mime: typeof r.mime_type === 'string' ? r.mime_type : '',
      };
    })
    // Only the ones with something worth joining, and only the ones still at Recording.
    //
    // "SOMETHING WORTH JOINING" MEANS DIFFERENT THINGS ON THE TWO MACHINES, and reading it the
    // browser's way on a phone was a real hole. For a BROWSER recording, no pieces uploaded
    // means the audio never left the tab, so offering to finish it would be offering somebody an
    // empty note. For a PHONE recording it means the opposite: the whole file is still sitting
    // on the device, untouched, because a phone does not upload until you press Stop. Somebody
    // who recorded an hour with no signal had nothing uploaded by definition -- and was the one
    // person who most needed this card.
    .filter(
      (row) =>
        row.meetingId !== '' &&
        (row.status === 'recording' || row.status === 'uploading') &&
        (row.partsUploaded > 0 || row.kind === 'phone'),
    )
    .map((row) => ({
      meetingId: row.meetingId,
      title: row.title,
      partsUploaded: row.partsUploaded,
      secondsRecorded: row.secondsRecorded,
      startedAt: row.startedAt,
      kind: row.kind,
      mime: row.mime,
    }));
}

