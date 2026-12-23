// THE ONLY FILE IN GYAN THAT KNOWS ANYTHING ABOUT RECALL.AI.
//
// Every URL, every field name, every status code, the signature scheme and the price live here and
// nowhere else. Swapping to Vexa, Attendee or MeetingBaaS later is: write one file like this one,
// and change the single line in index.ts. __tests__/one-file-names-recall-test.ts reads the whole
// project and fails if the word "recall" appears anywhere it should not, so that is a promise
// rather than a hope. docs/decisions/bot-provider.md has the comparison.
//
// Written from Recall.ai's own documentation, read on 2026-11-25. THREE THINGS THEIR PAGES DO NOT
// SAY, which this file is deliberately defensive about:
//
//   1. The key name for mixed audio inside `media_shortcuts`. Their download-schemas page lists
//      video_mixed, participant_events and transcript, and no audio shortcut at all. So findAudio
//      SCANS for any audio artifact carrying a download_url rather than trusting a name.
//   2. What container `audio_mixed_raw` produces. So Gyan asks for `audio_mixed_mp3`, which is
//      named, is small, and is something both Deepgram and our own bucket already accept.
//   3. How old a webhook may be. Their own sample does not check the timestamp at all, so the five
//      minutes below is GYAN'S choice, not their documented number.

import {
  BOT_FAILURES,
  BOT_MESSAGES,
  ProviderError,
  type AudioLookup,
  type BotPhase,
  type CalendarConnection,
  type CalendarEvent,
  type CalendarEventPage,
  type CalendarProvider,
  type CalendarStatus,
  type CalendarWebhookEvent,
  type ConnectCalendarRequest,
  type FailureCode,
  type FoundAudio,
  type MeetingBotProvider,
  type MeetingPlatform,
  type Platform,
  type ProviderEvent,
  type ScheduleBotRequest,
  type StartBotRequest,
} from './provider.ts';
import { platformFor } from './platforms.ts';

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------

/**
 * US WEST, because that is where the founder's account really is (2026-11-30).
 *
 * Recall runs four completely separate services -- us-west-2, us-east-1, eu-central-1 and
 * ap-northeast-1 -- and an account belongs to ONE of them for good. Their own pages say every
 * resource "must be accessed from the same region in which they were created", so a key from one
 * region is simply refused by another. There is no clever failure here: every single call comes
 * back 401 and nothing on screen would say why.
 *
 * The plan said US East on 2026-11-25. The account was made in US West, so this is the one line
 * that changes, which is the whole point of everything else in this file being here.
 */
const BASE = 'https://us-west-2.recall.ai';

/** What goes in ai_usage.provider. */
const NAME = 'recall';

/**
 * $0.50 an hour of recording, pay as you go, from recall.ai/pricing (checked 2026-11-25). Billed
 * by the second. This is a VENDOR cost, not a plan price, so it is not in the plans table -- the
 * same rule transcribe/settings.ts states for Deepgram.
 *
 * Not included here, because Gyan does not buy them: their own transcription ($0.15/hr -- Deepgram
 * does that job), four-core Zoom bots (+$0.10/hr) and GPU bots (+$1/hr). Worth asking them about
 * the startup rate of $0.25/hr for the first 10,000 hours.
 */
const USD_PER_HOUR = 0.5;

/**
 * HOW LONG A BOT MAY SIT IN A WAITING ROOM is no longer in this file.
 *
 * It was a table of three numbers here. Since prompt 15.5 it is a column on the platform's own row
 * (meeting_platforms.waiting_room_seconds), because it is a per-platform fact the founder may have
 * to change -- and because there are five platforms now, not three.
 *
 * The numbers that were here, and why, are kept as the seed values in
 * supabase/migrations/20261208120000_more_meeting_platforms.sql: Meet is 600 because Recall's own
 * pages disagree (one says never, one says ten minutes) and the bot-create schema refuses more
 * than 600 for Meet, so 600 is valid under every reading. Teams is 1800 because Teams itself caps
 * it there.
 *
 * A null means "say nothing and take the service's own default", which is the honest thing to send
 * when a row does not know.
 */

/** How long after everybody else has left before the bot gives up and goes. */
const EVERYONE_LEFT_SECONDS = 60;

/**
 * HOW LONG A BOT MAY SIT IN A CALL WITHOUT RECORDING before it gives up, in seconds.
 *
 * Their default is 3600 -- a full hour, charged by the second, for a bot achieving nothing. The
 * founder's GoTo bot was on its way to exactly that on 2026-12-09.
 *
 * Five minutes is Gyan's choice and is generous for every real case. The one platform where this
 * stretch means anything is Zoom, where the host is asked to allow recording and gets about sixty
 * seconds to answer; five times that is enough. What it buys is that somebody whose bot cannot
 * record finds out while they are still in the meeting and can do something about it, instead of
 * afterwards, having spent an hour of their allowance on silence.
 */
const NOT_RECORDING_SECONDS = 300;

/** How old a signed event may be. Gyan's choice; see the note at the top of this file. */
const SIGNATURE_TOLERANCE_SECONDS = 300;

// ---------------------------------------------------------------------------
// Sending a bot
// ---------------------------------------------------------------------------

async function startBot(request: StartBotRequest): Promise<{ externalId: string }> {
  const go = request.fetcher ?? fetch;
  const body: Record<string, unknown> = {
    meeting_url: request.meetingUrl,
    // 1 to 100 characters. The name is built from the account owner in the database.
    bot_name: request.botName.slice(0, 100),
    // Handed back on EVERY status event, which is how an event that arrives before the bot's own
    // id has been written down can still be matched to its note. Values must be strings.
    metadata: { note_id: request.noteId, app: 'gyan' },
    recording_config: {
      /**
       * RECORD FROM THE MOMENT THE BOT IS IN THE CALL.
       *
       * Their schema, read live on 2026-12-09, defaults this to `participant_join`: "Bot will
       * start recording when the first participant joins the call. If a participant is already
       * present when the bot joins, the bot will automatically start recording."
       *
       * THAT DEFAULT COST THE FOUNDER A WHOLE MEETING. On a real GoTo Meeting call the bot was in
       * the room, listed in the participants beside the host, and never started recording: it sat
       * in `in_call_not_recording` until it timed out, and the note failed. GoTo is the newest
       * platform the service supports, and it evidently does not report the people in a GoTo call
       * the way the others do, so "the first participant joins" never happened as far as the
       * service was concerned.
       *
       * `call_join` asks for nothing to be detected: the bot is in the call, so it records. That
       * is also simply what Gyan wants everywhere -- a notetaker records the call it was sent to
       * -- and the consent was given before the bot was sent, so there is no moment at which
       * recording could be a surprise. The money is held down by the leave timeouts below and by
       * the caps in the database, not by starting late.
       */
      start_recording_on: 'call_join',
      // Audio only, as small as they offer by name.
      audio_mixed_mp3: {},
      // Video is on by default and Gyan has no use for it. Setting it to null to switch it off is
      // INFERRED from the field being nullable in their schema; their pages show no example of it.
      // If a recording ever comes back with a video artifact anyway, nothing breaks -- findAudio
      // below only ever takes audio.
      video_mixed_mp4: null,
      // NO `transcript` FIELD AT ALL, which is what the key being absent below means. Their
      // transcription is opt-in and costs $0.15 an hour; Deepgram already does that job and Gyan
      // already pays for it. Their schema defaults this to null, so leaving the key out is what
      // makes sure the recording never goes through a second speech service. It used to be sent
      // as an explicit null, which their schema allows but their pages never show (2026-11-30).
      // Their copy is deleted by Gyan within seconds of storing its own. This is the backstop if
      // that delete ever fails. The founder chose 24 hours on 2026-11-25. Omitting the field would
      // mean "keep it indefinitely", which is their default since June 2025.
      retention: { type: 'timed', hours: request.retentionHours },
    },
    automatic_leave: {
      everyone_left_timeout: { timeout: EVERYONE_LEFT_SECONDS },
      in_call_not_recording_timeout: NOT_RECORDING_SECONDS,
    },
  };

  if (request.waitingRoomSeconds && request.waitingRoomSeconds > 0) {
    (body.automatic_leave as Record<string, unknown>).waiting_room_timeout = request.waitingRoomSeconds;
  }

  // THE CONSENT NOTICE, said out loud in the meeting, to everybody. Gyan never records a meeting
  // without a notice for the people in it (CLAUDE.md hard rule 8).
  //
  // GoTo MEETING CANNOT CARRY IT. Their own page says sending chat messages is not supported
  // there, so these settings are left out entirely for a platform whose row says chat_notice is
  // false -- sending them would get the whole request refused and no bot would go at all. The
  // person was asked to confirm DIFFERENT words in that case, which say plainly that the bot's
  // name in the participant list is the only notice (src/content/bot-consent.ts).
  if (request.chatNotice) {
    body.chat = {
      on_bot_join: { send_to: 'everyone', message: request.consentMessage },
      // Recall warns that somebody who joins AFTER the first message never sees it. So it is said
      // again to each person who arrives.
      //
      // `exclude_host` is REQUIRED here, which their documentation does not say anywhere: it is
      // listed as an ordinary parameter beside `message`, and leaving it out gets the whole
      // request refused with 400 `{"chat":{"on_participant_join":{"exclude_host":["This field is
      // required."]}}}`. Found the hard way on 2026-11-30. False, because the host is a person in
      // the meeting like any other and is owed the same notice.
      on_participant_join: { message: request.consentMessage, exclude_host: false },
    };
  }

  // The longest the bot may record for, from the plans table. This is what makes
  // plans.max_meeting_minutes bite on a bot: the bot leaves by itself and stops costing money,
  // rather than Gyan finding out afterwards that it ran for four hours.
  if (request.maxMinutes && request.maxMinutes > 0) {
    (body.automatic_leave as Record<string, unknown>).in_call_recording_timeout =
      Math.round(request.maxMinutes * 60);
  }

  let res: Response;
  try {
    res = await go(`${BASE}/api/v1/bot/`, {
      method: 'POST',
      headers: { Authorization: `Token ${request.apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  } catch {
    throw new ProviderError(BOT_MESSAGES.couldNotStart, true);
  }

  if (!res.ok) {
    await logRefusal('sending a bot', res);
    // 507 means their pool of ready bots is empty just now, which is worth trying again for.
    throw new ProviderError(messageForStartStatus(res.status), res.status === 507 || res.status >= 500);
  }

  const answer = (await res.json().catch(() => null)) as { id?: unknown } | null;
  if (!answer || typeof answer.id !== 'string' || answer.id === '') {
    throw new ProviderError(BOT_MESSAGES.couldNotStart, true);
  }
  return { externalId: answer.id };
}

/**
 * THE SERVICE'S OWN WORDS, into the function log and nowhere else.
 *
 * Without this the only thing anybody ever sees is Gyan's polite sentence, so a refusal that
 * really means "your balance is empty" or "that field is not allowed" is indistinguishable from a
 * bad meeting link -- which is exactly how an hour was lost on 2026-11-30. The body goes to the
 * log and never to a screen: it is their wording, not Gyan's, and the person in the app cannot act
 * on it anyway. The key travels in the REQUEST, never in the reply, so there is nothing secret in
 * what is written down. Truncated, because an error page from whatever sits in front of their API
 * can be a whole page of HTML.
 */
async function logRefusal(what: string, res: Response): Promise<void> {
  let body = '(no body)';
  try {
    body = (await res.text()).slice(0, 400) || '(empty body)';
  } catch {
    // Nothing to add; the status is still worth having.
  }
  console.error(`bot service refused ${what}: HTTP ${res.status} ${body}`);
}

/** Plain words for a refusal, with no code in them for anybody to argue about. */
export function messageForStartStatus(status: number): string {
  if (status === 401 || status === 403) {
    // Our key, not the person's problem. They still get a message they can act on.
    return BOT_MESSAGES.couldNotStart;
  }
  if (status === 400 || status === 422) {
    return 'Gyan could not join that call. Check the link is the whole invitation link and that the meeting has not been cancelled.';
  }
  if (status === 402) {
    // Gyan's account at the bot service is out of credit. That is ours to fix and theirs to wait
    // for, so the message says nothing about billing -- the log line above names it exactly.
    return BOT_MESSAGES.couldNotStart;
  }
  if (status === 429) {
    return 'Gyan is sending a lot of bots just now. Please try again in a minute.';
  }
  return BOT_MESSAGES.couldNotStart;
}

// ---------------------------------------------------------------------------
// Making it leave
// ---------------------------------------------------------------------------

async function stopBot(o: { externalId: string; apiKey: string; fetcher?: typeof fetch }): Promise<void> {
  const go = o.fetcher ?? fetch;
  let res: Response;
  try {
    res = await go(`${BASE}/api/v1/bot/${encodeURIComponent(o.externalId)}/leave_call/`, {
      method: 'POST',
      headers: { Authorization: `Token ${o.apiKey}`, 'Content-Type': 'application/json' },
      body: '{}',
    });
  } catch {
    throw new ProviderError(BOT_MESSAGES.couldNotStop, true);
  }
  // 400 here usually means the bot has already gone, which is the outcome being asked for.
  if (!res.ok && res.status !== 400 && res.status !== 404) {
    await logRefusal('stopping a bot', res);
    throw new ProviderError(BOT_MESSAGES.couldNotStop, res.status >= 500);
  }
}

// ---------------------------------------------------------------------------
// Status events
// ---------------------------------------------------------------------------

/**
 * Their status codes, in Gyan's words. Everything not in here is IGNORED, never failed: their own
 * documentation says "You should not treat the data.code and data.sub_code as an enum", and a code
 * nobody has seen before must not turn somebody's meeting into a failed note.
 */
const PHASE_FOR_CODE: Record<string, BotPhase> = {
  joining_call: 'joining',
  in_waiting_room: 'waiting',
  // IN the call, not recording yet. This was read as 'joining' until 2026-12-09, which ranks
  // BELOW 'waiting', so the database threw it away as a step backwards and a bot sitting in a
  // real GoTo call was still being described as stuck in the waiting room. Their own page says
  // to "prefer in_call_not_recording or in_call_recording if you need a signal that the bot has
  // entered the meeting" -- it was ranked as if it meant the opposite of what it says.
  in_call_not_recording: 'joined',
  recording_permission_allowed: 'recording',
  in_call_recording: 'recording',
  recording_permission_denied: 'failed',
  call_ended: 'processing',
  fatal: 'failed',
};

/**
 * Why a bot never recorded: one of Gyan's eleven codes, and the sentence that goes with it.
 *
 * THE POINT OF TRANSLATING THEM is that `timeout_exceeded_waiting_room` tells a person nothing,
 * and "Nobody let Gyan into the meeting" tells them exactly what to do differently next time. The
 * code is what lets the app also offer the three ways on -- upload a recording, paste a
 * transcript, record with the phone -- so a failure is never a dead end (prompt 15.5).
 *
 * Written from their sub-codes page, read on 2026-12-08. Their own warning is that the list grows
 * without notice, so anything not named here lands on `unknown` rather than being shown raw.
 */
export function failureForSubCode(code: string, subCode: string | null): { code: FailureCode; reason: string } {
  const key = failureCodeForSubCode(code, subCode);
  // The code is COARSE on purpose -- eleven words, so the app can offer the right three things to
  // do next without a branch per platform. But a handful of situations deserve better words than
  // the code's own sentence, because naming the platform's own mechanism is the difference between
  // advice somebody can act on and a shrug. Those words are here, beside the codes they belong to.
  return { code: key, reason: SPECIFIC_REASONS[subCode ?? ''] ?? BOT_FAILURES[key] };
}

/**
 * The failures worth their own sentence.
 *
 * Each one names a real mechanism on one platform. "The host's settings block outside apps" is
 * true of all of these and useless for any of them; "somebody has to approve the request to
 * record" tells a Zoom host exactly what they missed.
 */
const SPECIFIC_REASONS: Record<string, string> = {
  // Zoom is the only platform where recording needs the host to say yes, and they get about 60
  // seconds to answer. Every zoom_local_recording_* code is a way for that to go wrong, so they
  // are listed one by one rather than matched by prefix: a new one should fall through to the
  // general sentence rather than claim something that may not be true of it.
  zoom_local_recording_disabled:
    'The Zoom host did not allow recording. In Zoom, somebody has to approve the request to record.',
  zoom_local_recording_request_disabled:
    'The Zoom host did not allow recording. In Zoom, somebody has to approve the request to record.',
  zoom_local_recording_request_disabled_by_host:
    'The Zoom host did not allow recording. In Zoom, somebody has to approve the request to record.',
  zoom_local_recording_request_denied_by_host:
    'The Zoom host did not allow recording. In Zoom, somebody has to approve the request to record.',
  zoom_host_not_present:
    'There was no host in the Zoom call to approve the recording, so Gyan could not record it.',
  zoom_web_disallowed: 'Zoom would not let Gyan into that call. The host\u2019s Zoom settings block outside apps.',
  zoom_bot_blocked: 'Zoom would not let Gyan into that call. The host\u2019s Zoom settings block outside apps.',
  zoom_account_blocked: 'Zoom would not let Gyan into that call. The host\u2019s Zoom settings block outside apps.',
  google_meet_knocking_disabled:
    'The host has turned off letting new people in, so Gyan could not even ask to join.',
  google_meet_organisation_restricted:
    'That call is only open to people in the host\u2019s own organisation, so Gyan could not join.',
  microsoft_teams_townhall_meeting_not_supported:
    'Gyan cannot record a Microsoft Teams town hall or live event.',
  // Webex, added in prompt 15.5. Their own page says a meeting that needs a PIN or a password
  // cannot be joined at all, which is worth saying as a fact rather than as "not yet".
  webex_pin_required: 'That Webex meeting needs a PIN, and Gyan cannot join a meeting that has one.',
  webex_password_required:
    'That Webex meeting needs a password, and Gyan cannot join a meeting that has one.',
  webex_user_has_excessive_device_registrations:
    'Too many notetakers are in Webex calls at once just now. This one is ours to put right, not yours. It is worth trying again.',

  // The ways a call can end, which all land on `ended_early` but are not the same story. These
  // sentences are the ones this file had before prompt 15.5, kept because each says something the
  // general one cannot.
  meeting_ended: 'The meeting had already ended.',
  meeting_not_started: 'The meeting never started, so there was nothing to record.',
  timeout_exceeded_noone_joined: 'Nobody else joined the call, so there was nothing to record.',
  timeout_exceeded_everyone_left: 'The call ended.',
  call_ended_by_host: 'The call ended.',
  bot_received_leave_call: 'The call ended.',
  timeout_exceeded_silence_detected:
    'Nobody said anything for a long time, so Gyan left the call.',
  bot_kicked_from_call: 'Gyan was removed from the call.',
  meeting_full: 'The meeting was full, so there was no room for Gyan.',
  meeting_locked: 'That meeting was locked, so Gyan could not join it.',
  meeting_password_incorrect: 'That meeting needs a password, which Gyan cannot use yet.',

  // The two "in the meeting but never recorded" codes, which are not the same story as each
  // other either: one is nothing happening, the other is a host who was asked and said no.
  timeout_exceeded_in_call_not_recording:
    'Gyan was in the meeting the whole time but never managed to start recording, so there was nothing to write up.',
  timeout_exceeded_recording_permission_denied:
    'Gyan was in the meeting but was never allowed to record it. On Zoom somebody has to approve the request to record, and they get about sixty seconds to answer.',
};

/** The old name, kept because the sentence alone is all some callers want. */
export function reasonForSubCode(code: string, subCode: string | null): string {
  return failureForSubCode(code, subCode).reason;
}

function failureCodeForSubCode(code: string, subCode: string | null): FailureCode {
  const sub = subCode ?? '';

  // ---------------------------------------------------------------------------
  // Ours to fix. A credentials or account problem at the bot service, on any platform. The person
  // in the app cannot do a thing about any of these, and a message that sent them off to
  // configure something they have no access to would be worse than no message.
  // ---------------------------------------------------------------------------
  if (
    sub.startsWith('zoom_sdk_') ||
    sub === 'zoom_invalid_signature' ||
    sub === 'zoom_invalid_join_token' ||
    sub === 'zoom_token_expired' ||
    sub === 'zoom_obf_or_zak_missing_or_invalid' ||
    // Webex: either the meeting was invalid or OUR Webex credentials are not set up. Their page
    // gives one code for both, and the second is the one worth saying out loud, because a bad link
    // already has its own message from the link reader before a bot is ever sent.
    sub === 'webex_join_meeting_error' ||
    sub === 'webex_service_app_unauthorized' ||
    // Cisco caps Gyan at 100 bots in calls at once, across every customer. That is ours to manage.
    sub === 'webex_user_has_excessive_device_registrations' ||
    sub === 'google_meet_login_not_available' ||
    sub === 'google_meet_sign_in_missing_login_credentials' ||
    sub === 'google_meet_sso_sign_in_missing_login_credentials' ||
    sub === 'google_meet_sign_in_missing_recovery_credentials' ||
    sub === 'google_meet_sso_sign_in_missing_totp_secret' ||
    sub === 'microsoft_teams_sign_in_credentials_missing' ||
    sub === 'microsoft_teams_2fa_required' ||
    sub === 'failed_to_launch_in_time' ||
    sub === 'sso_not_configured' ||
    sub === 'sso_login_account_disabled' ||
    sub === 'sso_login_invalid_recipient'
  ) {
    return 'ours_to_fix';
  }

  // ---------------------------------------------------------------------------
  // The meeting will not have a notetaker in it. A real setting, on the host's side.
  // ---------------------------------------------------------------------------
  if (
    sub === 'zoom_web_disallowed' ||
    sub === 'zoom_bot_blocked' ||
    sub === 'zoom_account_blocked' ||
    sub === 'zoom_anonymous_join_not_allowed' ||
    sub === 'zoom_authorized_participants_only' ||
    sub === 'google_meet_bot_blocked' ||
    sub === 'google_meet_organisation_restricted' ||
    sub === 'google_meet_knocking_disabled' ||
    sub === 'google_meet_permission_denied_breakout' ||
    sub === 'google_meet_watermark_kicked' ||
    sub === 'microsoft_teams_bot_not_invited' ||
    sub === 'microsoft_teams_captcha_error' ||
    sub === 'zoom_captcha_required' ||
    sub === 'meeting_not_accessible' ||
    sub === 'meeting_locked' ||
    // Zoom is the only platform where recording needs the host to say yes, and every one of these
    // is a way for that to fail. The host had 60 seconds, or never saw the request at all.
    sub.startsWith('zoom_local_recording') ||
    sub === 'zoom_host_not_present' ||
    sub === 'zoom_bot_in_waiting_room' ||
    code === 'recording_permission_denied'
  ) {
    return 'no_bots_allowed';
  }

  // ---------------------------------------------------------------------------
  // The platform cannot do this kind of meeting at all.
  // ---------------------------------------------------------------------------
  if (
    sub === 'zoom_events_not_supported' ||
    sub === 'zoom_voice_recording_not_supported' ||
    sub === 'microsoft_teams_townhall_meeting_not_supported' ||
    sub === 'microsoft_teams_breakout_room_unsupported' ||
    sub === 'breakout_room_not_open'
  ) {
    return 'unsupported';
  }

  switch (sub) {
    case 'meeting_link_invalid':
    case 'meeting_link_expired':
    case 'meeting_not_found':
    case 'zoom_meeting_not_accessible':
    case 'zoom_meeting_host_inactive':
    case 'zoom_invalid_webinar_invite':
      return 'bad_link';

    // Webex is the platform where this comes up most: their own page says a meeting that needs a
    // PIN or a password cannot be joined at all.
    case 'meeting_password_incorrect':
    case 'webex_pin_required':
    case 'webex_password_required':
      return 'needs_password';

    case 'meeting_requires_sign_in':
    case 'meeting_requires_registration':
    case 'zoom_registration_required':
    case 'zoom_email_required':
    case 'zoom_sso_login_required':
    case 'zoom_email_blocked_by_admin':
    case 'missing_webinar_license':
    case 'google_meet_sign_in_failed':
    case 'google_meet_sign_in_captcha_failed':
    case 'google_meet_sso_sign_in_failed':
    case 'microsoft_teams_sign_in_failed':
      return 'needs_sign_in';

    case 'meeting_full':
      return 'no_bots_allowed';

    case 'meeting_ended':
    case 'meeting_not_started':
    case 'timeout_exceeded_noone_joined':
    case 'timeout_exceeded_everyone_left':
    case 'timeout_exceeded_silence_detected':
    case 'timeout_exceeded_only_bots_detected_using_participant_names':
    case 'timeout_exceeded_only_bots_detected_using_participant_events':
    case 'call_ended_by_host':
    case 'call_ended_by_platform_idle':
    case 'bot_received_leave_call':
    case 'microsoft_teams_event_not_started_for_external':
      return 'ended_early';

    case 'bot_not_accepted':
    case 'bot_kicked_from_call':
    case 'bot_kicked_from_waiting_room':
    case 'timeout_exceeded_waiting_room':
    case 'call_ended_by_platform_waiting_room_timeout':
      return 'not_admitted';

    // IN THE MEETING, AND NEVER RECORDED. These two were lumped in with "nobody let Gyan in"
    // until 2026-12-09, when the founder watched a notetaker sit in their GoTo participant list
    // for a whole meeting and was then told nobody had admitted it. Their own page: this one
    // means the bot "left the call because it never started recording". The bot got in. Something
    // after that did not happen, and sending somebody off to check their waiting room is sending
    // them to fix a thing that was never broken.
    case 'timeout_exceeded_in_call_not_recording':
    case 'timeout_exceeded_recording_permission_denied':
      return 'never_recorded';

    case 'timeout_exceeded_in_call_recording':
    case 'call_ended_by_platform_max_length':
      return 'too_long';

    // The captions the host had switched off. Gyan never buys the service's transcription -- it
    // uses Deepgram -- so this only means the recording has no speaker names, not that it failed.
    case 'microsoft_teams_captions_failure':
      return 'unknown';

    default:
      break;
  }

  // A transient server fault at the platform. Trying again usually works, which is the one thing
  // worth saying, and the generic sentence is the honest one.
  if (
    sub === 'zoom_internal_error' ||
    sub === 'zoom_connection_failed' ||
    sub === 'zoom_join_timeout' ||
    sub === 'google_meet_internal_error' ||
    sub === 'google_meet_video_error' ||
    sub === 'google_meet_meeting_room_not_ready' ||
    sub === 'microsoft_teams_internal_error' ||
    sub === 'microsoft_teams_call_dropped' ||
    sub === 'bot_errored'
  ) {
    return 'unknown';
  }

  if (code === 'fatal') return 'unknown';
  return 'ended_early';
}

/**
 * Is this really from Recall, and what does it say?
 *
 * Recall delivers through Svix. WHICH HEADERS ARRIVE DEPENDS ON WHEN THE ACCOUNT WAS MADE: their
 * verification page says accounts created before 15 December 2025 sign with a per-endpoint Svix
 * secret and `svix-*` headers, and accounts created on or after that date use a workspace secret
 * and `webhook-*` headers. Gyan's account is new, so it will be the second -- but both spellings
 * are read, because getting this wrong would mean dropping every event and nothing saying why.
 *
 * Returns null for ANY failure, and the caller then does nothing whatsoever: no row read, no row
 * written, nothing logged but the word "rejected".
 */
async function verifyEvent(o: {
  headers: Headers;
  rawBody: string;
  secret: string;
  now?: Date;
}): Promise<ProviderEvent | null> {
  const id = o.headers.get('webhook-id') ?? o.headers.get('svix-id');
  const timestamp = o.headers.get('webhook-timestamp') ?? o.headers.get('svix-timestamp');
  const signature = o.headers.get('webhook-signature') ?? o.headers.get('svix-signature');
  if (!id || !timestamp || !signature) return null;
  if (!(await signatureMatches({ id, timestamp, signature, rawBody: o.rawBody, secret: o.secret, now: o.now }))) {
    return null;
  }
  const event = readEvent(o.rawBody);
  // The delivery's own id travels WITH the verified event, so the thing that acts on it can
  // refuse a second copy. It is attached here rather than inside readEvent because readEvent is
  // given a body and nothing else -- and because an id is only worth anything once the signature
  // over it has been checked, which is the line above. Added 2026-12-22.
  if (event.kind === 'ignore') return event;
  return { ...event, deliveryId: id };
}

/** The signature check on its own, so it can be tried for real in a test. */
export async function signatureMatches(o: {
  id: string;
  timestamp: string;
  signature: string;
  rawBody: string;
  secret: string;
  now?: Date;
}): Promise<boolean> {
  // An old message replayed is still a real message, so the age is checked. Their own sample does
  // not do this; see the note at the top of the file.
  const sent = Number(o.timestamp);
  if (!Number.isFinite(sent)) return false;
  const nowSeconds = Math.floor((o.now ?? new Date()).getTime() / 1000);
  if (Math.abs(nowSeconds - sent) > SIGNATURE_TOLERANCE_SECONDS) return false;

  const key = await signingKey(o.secret);
  if (!key) return false;

  // Signed over the raw bytes that arrived. Anything that parses the JSON and prints it again
  // changes those bytes and the signature stops matching, which is why the caller reads text.
  const signed = `${o.id}.${o.timestamp}.${o.rawBody}`;
  const digest = new Uint8Array(
    await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(signed)),
  );
  const expected = base64(digest);

  // The header is a space-separated list. More than one means the secret was rotated recently;
  // Recall keeps an old one valid for 24 hours. Any match is a match.
  for (const part of o.signature.split(' ')) {
    const [version, value] = part.split(',');
    if (version !== 'v1' || !value) continue;
    if (sameString(value, expected)) return true;
  }
  return false;
}

/** The secret is `whsec_` plus the key in base64. */
async function signingKey(secret: string): Promise<CryptoKey | null> {
  if (typeof secret !== 'string' || !secret.startsWith('whsec_')) return null;
  // An ArrayBuffer rather than a bare Uint8Array, because importKey wants one that is certainly
  // not shared, and TypeScript cannot tell that from Uint8Array alone.
  let bytes: ArrayBuffer;
  try {
    const raw = atob(secret.slice('whsec_'.length));
    const view = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) view[i] = raw.charCodeAt(i);
    bytes = view.buffer;
  } catch {
    return null;
  }
  if (bytes.byteLength === 0) return null;
  try {
    return await crypto.subtle.importKey('raw', bytes, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  } catch {
    return null;
  }
}

function base64(bytes: Uint8Array): string {
  let text = '';
  for (const byte of bytes) text += String.fromCharCode(byte);
  return btoa(text);
}

/**
 * Compares two strings without letting the time taken give the answer away.
 *
 * `===` stops at the first character that differs, so how long it takes leaks how much of a guess
 * was right. The same reasoning, and the same fix, as sameSecret in _shared/guard.ts.
 */
function sameString(given: string, real: string): boolean {
  if (given.length !== real.length) return false;
  let difference = 0;
  for (let i = 0; i < given.length; i++) difference |= given.charCodeAt(i) ^ real.charCodeAt(i);
  return difference === 0;
}

/** What a verified event actually says. Separated out so a test can feed it any body. */
export function readEvent(rawBody: string): ProviderEvent {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawBody);
  } catch {
    return { kind: 'ignore', why: 'not json' };
  }
  const envelope = parsed as {
    event?: unknown;
    data?: { data?: { code?: unknown; sub_code?: unknown }; bot?: { id?: unknown; metadata?: unknown } };
  };
  const bot = envelope.data?.bot;
  const externalId = typeof bot?.id === 'string' ? bot.id : '';
  if (externalId === '') return { kind: 'ignore', why: 'no bot id' };

  // The note id Gyan handed over when it sent the bot. This is only a hint: the database only
  // accepts it for a bot whose own id has not been written down yet.
  const metadata = bot?.metadata as { note_id?: unknown } | undefined;
  const noteId = typeof metadata?.note_id === 'string' ? metadata.note_id : null;

  const code = typeof envelope.data?.data?.code === 'string' ? envelope.data.data.code : '';
  const subCode = typeof envelope.data?.data?.sub_code === 'string' ? envelope.data.data.sub_code : null;
  // The event name is `bot.<code>`, and the code is also in the body. The body wins; the name is
  // the fallback for an event shaped differently from the one example in their docs.
  const name = typeof envelope.event === 'string' ? envelope.event : '';
  const effective = code !== '' ? code : name.replace(/^bot\./, '');

  // The one event that is not a phase: the recording is finished and can be fetched.
  if (effective === 'done' || name === 'bot.done') {
    return { kind: 'recording_ready', externalId, noteId };
  }

  const phase = PHASE_FOR_CODE[effective];
  if (!phase) return { kind: 'ignore', why: `unknown code ${effective.slice(0, 40)}` };

  const failure = phase === 'failed' ? failureForSubCode(effective, subCode) : null;
  return {
    kind: 'phase',
    externalId,
    noteId,
    phase,
    reason: failure?.reason ?? null,
    failureCode: failure?.code ?? null,
  };
}

// ---------------------------------------------------------------------------
// Getting the recording
// ---------------------------------------------------------------------------

/** What Gyan will accept as audio, and what to call it in our own storage. */
const AUDIO_TYPES: Record<string, string> = {
  mp3: 'audio/mpeg',
  mpeg: 'audio/mpeg',
  m4a: 'audio/mp4',
  wav: 'audio/wav',
  ogg: 'audio/ogg',
};

async function findAudio(o: {
  externalId: string;
  apiKey: string;
  fetcher?: typeof fetch;
}): Promise<AudioLookup> {
  const go = o.fetcher ?? fetch;
  // Nothing was learned, so nothing is claimed: everRecorded stays false only when the service
  // actually answered and said there was no recording.
  const unknown: AudioLookup = { audio: null, everRecorded: true };
  let res: Response;
  try {
    res = await go(`${BASE}/api/v1/bot/${encodeURIComponent(o.externalId)}/`, {
      headers: { Authorization: `Token ${o.apiKey}` },
    });
  } catch {
    return unknown;
  }
  if (!res.ok) {
    await logRefusal('handing over the recording', res);
    return unknown;
  }
  const answer = (await res.json().catch(() => null)) as { recordings?: unknown } | null;
  if (!answer) return unknown;
  return audioFromBot(answer);
}

/**
 * Picks the audio out of a bot's recordings.
 *
 * SCANS rather than reading a known key, because Recall's download-schemas page lists only
 * video_mixed, participant_events and transcript -- their audio shortcut is not documented. The
 * schema is called AudioMixedArtifactShortcut, so `audio_mixed` is the likely name, but a feature
 * must not break because a key was guessed. So: look at every shortcut, take the first that has a
 * download link and a format Gyan can hand to Deepgram.
 *
 * It deliberately does NOT fall back to video. Gyan switched video off; if one turned up anyway it
 * could be hundreds of megabytes, which would not fit our bucket and would not finish inside the
 * time a server function gets. Failing with a plain message is the better outcome.
 */
export function audioFromBot(bot: { recordings?: unknown }): AudioLookup {
  const recordings = Array.isArray(bot.recordings) ? bot.recordings : [];
  // NO RECORDINGS AT ALL is the shape of a bot that sat in the waiting room until the call ended
  // around it. Seen for real on 2026-11-30: status_changes went joining_call, in_waiting_room,
  // call_ended, done, and `recordings` was an empty list.
  const everRecorded = recordings.length > 0;
  for (const recording of recordings) {
    const row = recording as {
      media_shortcuts?: Record<string, unknown>;
      started_at?: unknown;
      completed_at?: unknown;
    };
    const shortcuts = row.media_shortcuts;
    if (!shortcuts || typeof shortcuts !== 'object') continue;

    // Anything whose name mentions audio first, then anything else that looks like audio.
    const names = Object.keys(shortcuts);
    const ordered = [...names.filter((n) => n.includes('audio')), ...names.filter((n) => !n.includes('audio'))];

    for (const name of ordered) {
      const shortcut = shortcuts[name] as { data?: { download_url?: unknown }; format?: unknown } | undefined;
      const url = shortcut?.data?.download_url;
      if (typeof url !== 'string' || url === '') continue;
      const format = typeof shortcut?.format === 'string' ? shortcut.format.toLowerCase() : '';
      const contentType = AUDIO_TYPES[format];
      // A shortcut with no format we know is skipped rather than guessed at. `raw` lands here on
      // purpose: their pages never say what container it is, and Gyan never asks for it.
      if (!contentType) continue;
      return { audio: { url, contentType, seconds: lengthOf(row) }, everRecorded };
    }
  }
  return { audio: null, everRecorded };
}

/** How long the recording is, when the two timestamps are both there. */
function lengthOf(recording: { started_at?: unknown; completed_at?: unknown }): number | null {
  const started = typeof recording.started_at === 'string' ? Date.parse(recording.started_at) : NaN;
  const finished = typeof recording.completed_at === 'string' ? Date.parse(recording.completed_at) : NaN;
  if (!Number.isFinite(started) || !Number.isFinite(finished) || finished < started) return null;
  return Math.round((finished - started) / 1000);
}

// ---------------------------------------------------------------------------
// Deleting their copy
// ---------------------------------------------------------------------------

/**
 * "Deletes bot media stored by Recall. This is irreversible." Called the moment Gyan has its own
 * copy in its own bucket, so a customer's meeting is not sitting on somebody else's servers for
 * any longer than it has to be. If this fails, the 24 hour retention set at create time is what
 * eventually clears it.
 */
async function deleteRecording(o: {
  externalId: string;
  apiKey: string;
  fetcher?: typeof fetch;
}): Promise<void> {
  const go = o.fetcher ?? fetch;
  const res = await go(`${BASE}/api/v1/bot/${encodeURIComponent(o.externalId)}/delete_media/`, {
    method: 'POST',
    headers: { Authorization: `Token ${o.apiKey}`, 'Content-Type': 'application/json' },
    body: '{}',
  });
  // 409 means there was nothing left to delete, which is the outcome being asked for.
  if (!res.ok && res.status !== 404 && res.status !== 409) {
    await logRefusal('deleting its copy of the recording', res);
    throw new ProviderError('Gyan could not delete its copy of the recording at the bot service.');
  }
}

// ---------------------------------------------------------------------------
// Calendars
// ---------------------------------------------------------------------------
//
// Written from Recall.ai's Calendar V2 pages, read on 2026-12-03.
//
// NOTE THE VERSION JUMP. Bots are on /api/v1/. Calendars are on /api/v2/, which is a different
// version of the same API on the same host with the same key -- not a different product. Getting
// this wrong gives a 404, not a helpful message, so the two constants below are kept apart.
//
// V2 RATHER THAN V1, on purpose. Their overview page says "We generally recommend the Calendar V2
// integration". V1 is "Recall-Managed Bot Scheduling" -- the service decides which meetings get a
// bot from the person's own preferences held at the service. V2 is "App-Managed": Gyan decides.
// Gyan has to decide, because the whole feature is about which meetings a person chose, and
// because the consent and the plan caps are Gyan's to enforce and cannot be delegated.
//
// FOUR THINGS THEIR PAGES DO NOT SAY, which this part is defensive about:
//
//   1. Where the title and the attendees live. Their event schema has no field for either; both
//      are inside `raw`, which is the calendar provider's own object -- Google's `summary` or
//      Microsoft's `subject`. So `readEventFields` below reads BOTH spellings of everything and
//      falls back rather than trusting one.
//   2. How far ahead events are synced. Their scheduling guide says 28 days of future events, so
//      the Upcoming screen says so too rather than looking empty for no reason.
//   3. Whether deleting a calendar deletes the events they hold. Their retention page says
//      calendar events are kept "up to 88 days for Calendar V1 and V2" and is silent about
//      delete. So docs/security/vendors.md says 88 days and does not claim better.
//   4. Any page size for the events list. So the cursor is simply followed until it stops. The
//      following itself lives in supabase/functions/calendar/pipeline.ts, which is the only place
//      that walks pages -- and which stops after twenty of them, so a service that always hands
//      one back cannot hang a function.

/** The calendar half of the API. A different version of the same thing; see the note above. */
const CALENDAR_BASE = `${BASE}/api/v2`;

/** Their words for the two services. Gyan's words are 'google' and 'microsoft'. */
const CALENDAR_PLATFORM: Record<CalendarProvider, string> = {
  google: 'google_calendar',
  microsoft: 'microsoft_outlook',
};

async function connectCalendar(request: ConnectCalendarRequest): Promise<CalendarConnection> {
  const go = request.fetcher ?? fetch;
  let res: Response;
  try {
    res = await go(`${CALENDAR_BASE}/calendars/`, {
      method: 'POST',
      headers: { Authorization: `Token ${request.apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        platform: CALENDAR_PLATFORM[request.provider],
        oauth_client_id: request.oauthClientId,
        oauth_client_secret: request.oauthClientSecret,
        // Straight through, and gone. See ConnectCalendarRequest.
        oauth_refresh_token: request.oauthRefreshToken,
        oauth_email: request.email,
      }),
    });
  } catch {
    throw new ProviderError(BOT_MESSAGES.calendarCouldNotConnect, true);
  }
  if (!res.ok) {
    await logRefusal('connecting a calendar', res);
    throw new ProviderError(BOT_MESSAGES.calendarCouldNotConnect, res.status >= 500);
  }
  const answer = (await res.json().catch(() => null)) as Record<string, unknown> | null;
  if (!answer || typeof answer.id !== 'string' || answer.id === '') {
    throw new ProviderError(BOT_MESSAGES.calendarCouldNotConnect, true);
  }
  return {
    externalId: answer.id,
    status: readStatus(answer.status),
    email: typeof answer.platform_email === 'string' ? answer.platform_email : null,
  };
}

async function retrieveCalendar(o: {
  externalId: string;
  apiKey: string;
  fetcher?: typeof fetch;
}): Promise<CalendarConnection> {
  const go = o.fetcher ?? fetch;
  let res: Response;
  try {
    res = await go(`${CALENDAR_BASE}/calendars/${encodeURIComponent(o.externalId)}/`, {
      headers: { Authorization: `Token ${o.apiKey}` },
    });
  } catch {
    throw new ProviderError(BOT_MESSAGES.calendarCouldNotRead, true);
  }
  // Gone at their end is the same thing as disconnected at ours, and is not worth an error.
  if (res.status === 404) {
    return { externalId: o.externalId, status: 'disconnected', email: null };
  }
  if (!res.ok) {
    await logRefusal('reading a calendar', res);
    throw new ProviderError(BOT_MESSAGES.calendarCouldNotRead, res.status >= 500);
  }
  const answer = (await res.json().catch(() => null)) as Record<string, unknown> | null;
  return {
    externalId: o.externalId,
    status: readStatus(answer?.status),
    email: typeof answer?.platform_email === 'string' ? answer.platform_email : null,
  };
}

/**
 * "Deletes a calendar. This will disconnect the calendar."
 *
 * Their scheduling guide says this "will immediately clean up bots scheduled to their calendar",
 * so nothing has to be unscheduled first. A bot shared with another calendar keeps running for
 * that one, which is the point of sharing it.
 */
async function deleteCalendar(o: {
  externalId: string;
  apiKey: string;
  fetcher?: typeof fetch;
}): Promise<void> {
  const go = o.fetcher ?? fetch;
  let res: Response;
  try {
    res = await go(`${CALENDAR_BASE}/calendars/${encodeURIComponent(o.externalId)}/`, {
      method: 'DELETE',
      headers: { Authorization: `Token ${o.apiKey}` },
    });
  } catch {
    throw new ProviderError(BOT_MESSAGES.calendarCouldNotDisconnect, true);
  }
  // Already gone is the outcome being asked for.
  if (!res.ok && res.status !== 404) {
    await logRefusal('disconnecting a calendar', res);
    throw new ProviderError(BOT_MESSAGES.calendarCouldNotDisconnect, res.status >= 500);
  }
}

async function listCalendarEvents(o: {
  externalId: string;
  apiKey: string;
  /** The platform rows, so a link can be recognised. Read fresh by the caller for each sync. */
  platforms: MeetingPlatform[];
  from?: string;
  changedSince?: string;
  next?: string | null;
  fetcher?: typeof fetch;
}): Promise<CalendarEventPage> {
  const go = o.fetcher ?? fetch;

  // THE CURSOR IS FOLLOWED EXACTLY AS GIVEN. Their webhooks page says to request the `next` URL
  // without changing its query parameters, so nothing is added to it and nothing read out of it.
  let url: string;
  if (o.next) {
    url = o.next;
  } else {
    const params = new URLSearchParams({ calendar_id: o.externalId });
    // Their own sample skips deleted events in the screen; asking for them to be left out is
    // cheaper than fetching and dropping them. A cancelled meeting still arrives through the sync
    // path, which asks by `updated_at__gte` and does not filter.
    if (!o.changedSince) params.set('is_deleted', 'false');
    if (o.from) params.set('start_time__gte', o.from);
    if (o.changedSince) params.set('updated_at__gte', o.changedSince);
    url = `${CALENDAR_BASE}/calendar-events/?${params.toString()}`;
  }

  let res: Response;
  try {
    res = await go(url, { headers: { Authorization: `Token ${o.apiKey}` } });
  } catch {
    throw new ProviderError(BOT_MESSAGES.calendarCouldNotRead, true);
  }
  if (!res.ok) {
    await logRefusal('reading calendar events', res);
    throw new ProviderError(BOT_MESSAGES.calendarCouldNotRead, res.status === 429 || res.status >= 500);
  }
  const answer = (await res.json().catch(() => null)) as
    | { results?: unknown; next?: unknown }
    | null;
  const rows = Array.isArray(answer?.results) ? answer.results : [];
  return {
    events: rows
      .map((row) => readCalendarEvent(row, o.platforms))
      .filter((e): e is CalendarEvent => e !== null),
    next: typeof answer?.next === 'string' && answer.next !== '' ? answer.next : null,
  };
}

async function scheduleBotForEvent(request: ScheduleBotRequest): Promise<{ externalId: string | null }> {
  const go = request.fetcher ?? fetch;

  // THE WHOLE CONFIG, EVERY TIME. Their scheduling guide: this endpoint "does not support partial
  // updates", so a second call that left something out would quietly drop it. It is therefore
  // built from the same pieces startBot uses rather than from a remembered copy.
  const botConfig: Record<string, unknown> = {
    bot_name: request.botName.slice(0, 100),
    join_at: request.joinAt,
    recording_config: {
      // The same two as startBot above, and for the same reasons. A booking that behaved
      // differently from a pasted link would be a second set of bugs to find.
      start_recording_on: 'call_join',
      audio_mixed_mp3: {},
      video_mixed_mp4: null,
      retention: { type: 'timed', hours: request.retentionHours },
    },
    automatic_leave: {
      everyone_left_timeout: { timeout: EVERYONE_LEFT_SECONDS },
      in_call_not_recording_timeout: NOT_RECORDING_SECONDS,
    },
  };
  if (request.waitingRoomSeconds && request.waitingRoomSeconds > 0) {
    (botConfig.automatic_leave as Record<string, unknown>).waiting_room_timeout =
      request.waitingRoomSeconds;
  }
  // Left out entirely when the platform cannot carry it. See startBot above.
  if (request.chatNotice) {
    botConfig.chat = {
      on_bot_join: { send_to: 'everyone', message: request.consentMessage },
      on_participant_join: { message: request.consentMessage, exclude_host: false },
    };
  }
  if (request.maxMinutes && request.maxMinutes > 0) {
    (botConfig.automatic_leave as Record<string, unknown>).in_call_recording_timeout =
      Math.round(request.maxMinutes * 60);
  }

  let res: Response;
  try {
    res = await go(`${CALENDAR_BASE}/calendar-events/${encodeURIComponent(request.eventId)}/bot/`, {
      method: 'POST',
      headers: { Authorization: `Token ${request.apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        deduplication_key: request.deduplicationKey.slice(0, 2000),
        bot_config: botConfig,
      }),
    });
  } catch {
    throw new ProviderError(BOT_MESSAGES.scheduleFailed, true);
  }

  if (!res.ok) {
    const text = await res.text().catch(() => '');
    console.error(
      `bot service refused scheduling a calendar bot: HTTP ${res.status} ${text.slice(0, 400) || '(no body)'}`,
    );
    throw new ProviderError(messageForScheduleStatus(res.status, text), retryableSchedule(res.status));
  }

  // The answer is the updated event. Its newest bot is the one just booked. Their schema gives no
  // promise about the order, so it is matched on the key that was sent rather than taken as last.
  const answer = (await res.json().catch(() => null)) as Record<string, unknown> | null;
  const bots = Array.isArray(answer?.bots) ? answer.bots : [];
  for (const bot of bots) {
    const row = bot as Record<string, unknown>;
    if (row.deduplication_key === request.deduplicationKey && typeof row.bot_id === 'string') {
      return { externalId: row.bot_id };
    }
  }
  // Booked, but the id was not in the answer. Not a failure: the first status event carries the
  // note id in its metadata, which is exactly the window bot_note_for_event's second lookup is
  // there for.
  return { externalId: null };
}

/**
 * Plain words for a refusal to schedule.
 *
 * Their guide lists the messages by text rather than by code, so the text is what is matched. A
 * message nobody has seen before falls through to Gyan's own sentence instead of being shown raw:
 * their wording is theirs, and a person in the app cannot act on it.
 */
export function messageForScheduleStatus(status: number, body: string): string {
  const text = (body ?? '').toLowerCase();
  if (text.includes('does not have valid meeting url')) return BOT_MESSAGES.scheduleNoLink;
  if (text.includes('has ended')) return BOT_MESSAGES.scheduleEnded;
  if (text.includes('is cancelled')) return BOT_MESSAGES.scheduleCancelled;
  if (text.includes('calendar is not connected')) return BOT_MESSAGES.calendarDisconnected;
  if (status === 429) return 'Gyan is booking a lot of notetakers just now. Please try again in a minute.';
  return BOT_MESSAGES.scheduleFailed;
}

/**
 * Which refusals are worth another go.
 *
 *   507 -- the event was moved to start within about five minutes; their guide says retry.
 *   409 -- two requests touched the same deduplication key at once; their guide says retry with
 *          backoff. This is a real case here, because one meeting can be turned on by two people.
 *   429 -- rate limited.
 */
function retryableSchedule(status: number): boolean {
  return status === 507 || status === 409 || status === 429 || status >= 500;
}

async function unscheduleBotForEvent(o: {
  eventId: string;
  apiKey: string;
  fetcher?: typeof fetch;
}): Promise<void> {
  const go = o.fetcher ?? fetch;
  let res: Response;
  try {
    res = await go(`${CALENDAR_BASE}/calendar-events/${encodeURIComponent(o.eventId)}/bot/`, {
      method: 'DELETE',
      headers: { Authorization: `Token ${o.apiKey}` },
    });
  } catch {
    throw new ProviderError(BOT_MESSAGES.cancelFailed, true);
  }
  // Nothing booked, or the event is gone: both are the outcome being asked for.
  if (!res.ok && res.status !== 404 && res.status !== 400) {
    await logRefusal('cancelling a calendar bot', res);
    throw new ProviderError(BOT_MESSAGES.cancelFailed, res.status >= 500);
  }
}

/**
 * A calendar webhook, checked and translated.
 *
 * The SAME signature scheme as a bot status event -- same headers, same secret, same raw-bytes
 * rule -- so signatureMatches is reused unchanged and there is one place where that is got right.
 * Only the body is shaped differently.
 */
async function verifyCalendarEvent(o: {
  headers: Headers;
  rawBody: string;
  secret: string;
  now?: Date;
}): Promise<CalendarWebhookEvent | null> {
  const id = o.headers.get('webhook-id') ?? o.headers.get('svix-id');
  const timestamp = o.headers.get('webhook-timestamp') ?? o.headers.get('svix-timestamp');
  const signature = o.headers.get('webhook-signature') ?? o.headers.get('svix-signature');
  if (!id || !timestamp || !signature) return null;
  if (!(await signatureMatches({ id, timestamp, signature, rawBody: o.rawBody, secret: o.secret, now: o.now }))) {
    return null;
  }
  const event = readCalendarWebhook(o.rawBody);
  // The delivery's own id, attached only once the signature over it has been checked. Same
  // reasoning as verifyEvent above. Added 2026-12-22.
  if (event.kind === 'ignore') return event;
  return { ...event, deliveryId: id };
}

/** Their two calendar event names, and nothing else. Anything unknown is dropped quietly. */
export function readCalendarWebhook(rawBody: string): CalendarWebhookEvent {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawBody);
  } catch {
    return { kind: 'ignore', why: 'not json' };
  }
  const body = parsed as { event?: unknown; data?: Record<string, unknown> } | null;
  if (!body || typeof body.event !== 'string') return { kind: 'ignore', why: 'no event name' };
  const data = body.data ?? {};
  const externalId = typeof data.calendar_id === 'string' ? data.calendar_id : null;
  if (!externalId) return { kind: 'ignore', why: 'no calendar id' };

  if (body.event === 'calendar.sync_events') {
    return {
      kind: 'sync',
      externalId,
      // Their page calls it the moment everything before it is already known about. Re-reading
      // from it rather than from the whole window is what keeps a sync cheap.
      since: typeof data.last_updated_ts === 'string' ? data.last_updated_ts : null,
    };
  }
  if (body.event === 'calendar.update') {
    return { kind: 'calendar', externalId };
  }
  return { kind: 'ignore', why: `event ${body.event}` };
}

function readStatus(value: unknown): CalendarStatus {
  if (value === 'connected' || value === 'connecting' || value === 'disconnected') return value;
  // Anything else is treated as not working, which is the safe way round: a calendar Gyan is
  // unsure about schedules nothing.
  return 'disconnected';
}

/** One row of their events list, reduced to Gyan's own shape. Null when it is unusable. */
export function readCalendarEvent(row: unknown, platforms: MeetingPlatform[]): CalendarEvent | null {
  const e = row as Record<string, unknown> | null;
  if (!e || typeof e.id !== 'string' || e.id === '') return null;
  if (typeof e.start_time !== 'string' || e.start_time === '') return null;

  const meetingUrl = typeof e.meeting_url === 'string' && e.meeting_url !== '' ? e.meeting_url : null;
  const fields = readEventFields(e.raw);

  return {
    id: e.id,
    icalUid: typeof e.ical_uid === 'string' && e.ical_uid !== '' ? e.ical_uid : null,
    // A meeting with no title is normal; "Untitled meeting" is better on a screen than a blank.
    title: fields.title || 'Untitled meeting',
    startsAt: e.start_time,
    endsAt: typeof e.end_time === 'string' && e.end_time !== '' ? e.end_time : null,
    meetingUrl,
    // Worked out from the link with Gyan's own reader, NOT from their `meeting_platform` field.
    // Their enum includes platforms Gyan cannot send a bot to, and which ones Gyan can is decided
    // by public.meeting_platforms, not by a vendor. A platform the founder has switched off reads
    // as null here, so nothing is ever booked for it.
    platform: meetingUrl ? (platformFor(meetingUrl, platforms)?.key ?? null) : null,
    attendees: fields.attendees,
    organizerEmail: fields.organizerEmail,
    isDeleted: e.is_deleted === true || fields.cancelled,
    bots: (Array.isArray(e.bots) ? e.bots : [])
      .map((b) => {
        const bot = b as Record<string, unknown>;
        if (typeof bot.bot_id !== 'string') return null;
        return {
          externalId: bot.bot_id,
          deduplicationKey:
            typeof bot.deduplication_key === 'string' ? bot.deduplication_key : null,
          startsAt: typeof bot.start_time === 'string' ? bot.start_time : null,
        };
      })
      .filter((b): b is { externalId: string; deduplicationKey: string | null; startsAt: string | null } => b !== null),
  };
}

/**
 * The title, the attendees and the organiser, out of the calendar provider's OWN object.
 *
 * Their event schema has no field for any of the three; all of it is inside `raw`, which is
 * Google's Event resource or Microsoft Graph's event resource depending on which was connected.
 * The two name everything differently, so BOTH spellings are read:
 *
 *   title      Google `summary`           Microsoft `subject`
 *   attendees  Google `attendees[].email` Microsoft `attendees[].emailAddress.address`
 *   organiser  Google `organizer.email`   Microsoft `organizer.emailAddress.address`
 *   cancelled  Google `status: cancelled` Microsoft `isCancelled: true`
 *
 * Google's own documentation warns that an attendee's `displayName` is not guaranteed, which is
 * why the address is what everything is decided on and the name is only ever shown.
 */
export function readEventFields(raw: unknown): {
  title: string;
  attendees: { email: string; name: string | null }[];
  organizerEmail: string | null;
  cancelled: boolean;
} {
  const r = (raw ?? {}) as Record<string, unknown>;
  const title =
    (typeof r.summary === 'string' && r.summary) || (typeof r.subject === 'string' && r.subject) || '';

  const attendees: { email: string; name: string | null }[] = [];
  for (const one of Array.isArray(r.attendees) ? r.attendees : []) {
    const a = one as Record<string, unknown>;
    const google = typeof a.email === 'string' ? a.email : null;
    const microsoft =
      a.emailAddress && typeof (a.emailAddress as Record<string, unknown>).address === 'string'
        ? ((a.emailAddress as Record<string, unknown>).address as string)
        : null;
    const email = (google ?? microsoft ?? '').trim().toLowerCase();
    if (email === '') continue;
    const name =
      (typeof a.displayName === 'string' && a.displayName) ||
      (a.emailAddress && typeof (a.emailAddress as Record<string, unknown>).name === 'string'
        ? ((a.emailAddress as Record<string, unknown>).name as string)
        : '') ||
      '';
    attendees.push({ email, name: name === '' ? null : name });
  }

  const org = (r.organizer ?? {}) as Record<string, unknown>;
  const organizerEmail =
    (typeof org.email === 'string' ? org.email : null) ??
    (org.emailAddress && typeof (org.emailAddress as Record<string, unknown>).address === 'string'
      ? ((org.emailAddress as Record<string, unknown>).address as string)
      : null);

  return {
    title: title.trim(),
    attendees,
    organizerEmail: organizerEmail ? organizerEmail.trim().toLowerCase() : null,
    cancelled: r.status === 'cancelled' || r.isCancelled === true,
  };
}

export const provider: MeetingBotProvider = {
  name: NAME,
  usdPerHour: USD_PER_HOUR,
  startBot,
  stopBot,
  verifyEvent,
  findAudio,
  deleteRecording,
  connectCalendar,
  retrieveCalendar,
  deleteCalendar,
  listCalendarEvents,
  scheduleBotForEvent,
  unscheduleBotForEvent,
  verifyCalendarEvent,
};

