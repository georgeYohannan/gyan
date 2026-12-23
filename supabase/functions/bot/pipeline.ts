// Sending a bot, and taking in the recording it made.
//
// Pure and injectable, like every other pipeline here: no Deno, no createClient, no secrets, no
// network of its own. Everything it talks to arrives as an argument, so the whole flow can be run
// in a Jest test with a stand-in database and a stand-in bot service and no network at all.

import { isPathInsideAccount, WRONG_PLACE_MESSAGE } from '../_shared/paths.ts';
import {
  badLinkFor,
  BOT_FAILURES,
  BOT_MESSAGES,
  platformOffFor,
  ProviderError,
  type FailureCode,
  type MeetingBotProvider,
  type MeetingPlatform,
  type Platform,
} from '../_shared/meeting-bot/provider.ts';
import { readMeetingLink } from '../_shared/meeting-bot/platforms.ts';
import { botChatNotice, MAX_CHAT_NOTICE, RECORDING_FILE_NAME } from './settings.ts';

/**
 * The small part of the Supabase admin client this file uses.
 *
 * PromiseLike, not Promise, and that is not a detail. A Supabase call is a builder with a `then`
 * method and nothing else, so `.catch(...)` on one throws "catch is not a function" at runtime
 * while every test passes. Saying PromiseLike makes the type checker refuse it outright
 * (docs/decisions.md, 2026-11-20).
 */
export type Db = {
  rpc(name: string, args: Record<string, unknown>): PromiseLike<{ data: unknown; error: { message?: string } | null }>;
};

export type Files = {
  upload(path: string, body: Blob | ArrayBuffer | Uint8Array, contentType: string): PromiseLike<{ error: unknown }>;
};

/** What a refusal looks like coming out of here: a code for the server, words for the person. */
export type Refusal = { ok: false; code: string; message: string };
export type StartResult = Refusal | { ok: true; noteId: string; platform: Platform; botName: string };

export type StartOptions = {
  db: Db;
  provider: MeetingBotProvider;
  /** The id Gyan has chosen for the note. Made by the caller so a retry cannot make two. */
  noteId: string;
  accountId: string;
  userId: string;
  /** Exactly what the person pasted. */
  link: string;
  /**
   * The platform rows, read fresh by the caller. The server reads its OWN copy rather than
   * trusting anything the screen says about which platforms are on.
   */
  platforms: MeetingPlatform[];
  consentVersion: string;
  consentHash: string;
  /** The display name of the person sending the bot, for the notice in the chat. */
  askedBy: string | null;
  apiKey: string;
  retentionHours: number;
  fetcher?: typeof fetch;
};

/**
 * Plain words for every way the database can say no.
 *
 * The codes come from `private.assert_bot_allowed` and `start_bot_note`. Each one gets its own
 * sentence, because "no" without a reason is the thing people write support emails about.
 */
export function messageForCode(code: string, platforms: MeetingPlatform[] = []): string {
  if (code.includes('bot_not_enabled')) return BOT_MESSAGES.notEnabled;
  if (code.includes('bot_no_hours')) return BOT_MESSAGES.noHours;
  if (code.includes('bot_hours_used')) return BOT_MESSAGES.hoursUsed;
  if (code.includes('bot_day_cap_account')) return BOT_MESSAGES.dayCapAccount;
  if (code.includes('bot_day_cap_service')) return BOT_MESSAGES.dayCapService;
  if (code.includes('limit_reached')) {
    return 'You have used all your meetings for this month. They start again on the 1st.';
  }
  if (code.includes('bad_platform')) return badLinkFor(platforms);
  // A platform Gyan does know about, which the founder has switched off. Said as its own message
  // because it is temporary and not the person's fault.
  if (code.includes('platform_off')) return BOT_FAILURES.platform_off;
  if (code.includes('no_consent')) return BOT_MESSAGES.notEnabled;
  if (code.includes('not_allowed')) return 'You are not on this account.';
  return BOT_MESSAGES.couldNotStart;
}

/**
 * The one short word that goes in `bot_attempts.reason_code` for a refusal.
 *
 * Gyan's own vocabulary, not the vendor's and not the database's raw error text: the table's
 * standing promise is that no words from any meeting ever reach it, and an error message is the
 * one place a title or a link can leak in. The column is 40 characters, so these are short.
 *
 * It mirrors `messageForCode` above deliberately. That one turns a code into a sentence somebody
 * reads; this one turns it into a word somebody counts.
 */
export function reasonCodeFor(code: string): string {
  if (code.includes('bot_not_enabled')) return 'not_enabled';
  if (code.includes('bot_no_hours')) return 'no_hours';
  if (code.includes('bot_hours_used')) return 'hours_used';
  if (code.includes('bot_day_cap_account')) return 'day_cap_account';
  if (code.includes('bot_day_cap_service')) return 'day_cap_service';
  if (code.includes('limit_reached')) return 'monthly_limit';
  if (code.includes('platform_off')) return 'platform_off';
  if (code.includes('bad_platform')) return 'bad_platform';
  if (code.includes('no_consent')) return 'no_consent';
  if (code.includes('not_allowed')) return 'not_allowed';
  return 'refused';
}

/** Which HTTP answer goes with a refusal, so the app can tell them apart. */
export function statusForCode(code: string): number {
  if (code.includes('bot_not_enabled') || code.includes('not_allowed')) return 403;
  if (
    code.includes('bot_no_hours') ||
    code.includes('bot_hours_used') ||
    code.includes('bot_day_cap') ||
    code.includes('limit_reached')
  ) {
    return 402;
  }
  if (
    code.includes('bad_platform') ||
    code.includes('platform_off') ||
    code.includes('bad_request') ||
    code.includes('no_consent')
  ) {
    return 400;
  }
  // The bot service said no. That is not Gyan failing, and a 500 in the log made it look like a
  // crash for a whole evening on 2026-11-30. 502 is what "the thing behind me refused" means, and
  // the reason itself is in the function log beside it.
  if (code.includes('provider_refused')) return 502;
  return 500;
}

/**
 * Send a bot to a call.
 *
 * The order matters and is the whole design:
 *
 *   1. Read the link ourselves. The screen already did, and the screen cannot be trusted.
 *   2. Ask the DATABASE whether this is allowed -- the switch, the monthly meetings, the bot
 *      hours, both daily caps -- and write the note and the bot row in that same one step. One
 *      step, so two fast taps cannot both pass a cap neither has spent against yet.
 *   3. Only then spend money by asking the service for a bot.
 *   4. Write down the service's id for it.
 *
 * If step 3 refuses, the note is marked Failed with the plain reason straight away. Leaving it on
 * "Joining" for ever would be the worst outcome: a note that looks like it is working and never
 * will be.
 */
export async function runStartBot(o: StartOptions): Promise<StartResult> {
  const read = readMeetingLink(o.link, o.platforms);
  // Three answers, not two. A platform Gyan has never supported and a platform the founder has
  // switched off this week are different things to be told (prompt 15.5).
  if (read.kind === 'unknown') {
    return { ok: false, code: 'bad_link', message: badLinkFor(o.platforms) };
  }
  if (read.kind === 'off') {
    return {
      ok: false,
      code: 'platform_off',
      message: platformOffFor(read.platform, o.platforms),
    };
  }
  const platform = read.platform;

  const started = await o.db.rpc('start_bot_note', {
    p_meeting_id: o.noteId,
    p_account_id: o.accountId,
    p_user_id: o.userId,
    p_provider: o.provider.name,
    p_platform: platform.key,
    p_meeting_url: read.url,
    p_consent_version: o.consentVersion,
    p_consent_hash: o.consentHash,
  });
  if (started.error) {
    const code = started.error.message ?? '';

    // THE REFUSAL IS COUNTED, at last. Added 2026-12-22 by the second audit.
    //
    // `bot_attempts` has had a `result` of 'refused' since prompt 15.5, and
    // `private.bot_success_by_platform` counts it -- but nothing had ever written one, so the
    // only place built to show a cap being hit read zero for ever. The caps are the whole reason
    // the bot cannot run up a bill, and nobody could see them working.
    //
    // IT HAS TO HAPPEN HERE AND NOT IN SQL, which is the part worth knowing. Every refusal comes
    // out of `private.assert_bot_allowed` RAISING, and a row written inside the transaction that
    // raised goes away with it. The only place left is out here, after the refusal has come back.
    //
    // It must never be the thing that breaks a booking, so the answer is ignored: this is a
    // counter, and `record_bot_attempt` already drops anything it does not recognise.
    await o.db
      .rpc('record_bot_attempt', {
        p_account_id: o.accountId,
        p_meeting_id: o.noteId,
        p_platform: platform.key,
        p_result: 'refused',
        // Gyan's OWN word for why, never the vendor's, and never a sentence somebody reads: the
        // table's promise is that no words from any meeting ever go in it.
        p_reason_code: reasonCodeFor(code),
      })
      .then(
        () => undefined,
        () => undefined,
      );

    return { ok: false, code, message: messageForCode(code, o.platforms) };
  }
  const row = firstRow(started.data) as { bot_name?: unknown; max_minutes?: unknown } | null;
  const botName = typeof row?.bot_name === 'string' && row.bot_name !== '' ? row.bot_name : 'gyan Notetaker';
  const maxMinutes = typeof row?.max_minutes === 'number' ? row.max_minutes : null;

  // The notice the bot says in the chat. Cut to what the strictest platform accepts, rather than
  // sent long and silently refused by Google Meet.
  const notice = botChatNotice(botName, o.askedBy).slice(0, MAX_CHAT_NOTICE);

  try {
    const { externalId } = await o.provider.startBot({
      meetingUrl: read.url,
      platform: platform.key,
      botName,
      noteId: o.noteId,
      maxMinutes,
      consentMessage: notice,
      // Both from the platform's own row, not from a table in the vendor's file.
      chatNotice: platform.chatNotice,
      waitingRoomSeconds: platform.waitingRoomSeconds,
      retentionHours: o.retentionHours,
      apiKey: o.apiKey,
      fetcher: o.fetcher,
    });
    await o.db.rpc('attach_bot', { p_meeting_id: o.noteId, p_external_id: externalId });
    return { ok: true, noteId: o.noteId, platform: platform.key, botName };
  } catch (e) {
    const message = e instanceof ProviderError ? e.message : BOT_MESSAGES.couldNotStart;
    // The note exists, so it has to be told the truth rather than left looking busy.
    await failNote(o.db, o.noteId, message, 'unknown');
    return { ok: false, code: 'provider_refused', message };
  }
}

/**
 * Mark a note failed, with a code as well as a sentence.
 *
 * One function so the code is never forgotten: a failure with no code still shows its sentence,
 * but the app can offer nothing to do next, which is the thing prompt 15.5 set out to fix.
 */
async function failNote(db: Db, noteId: string, reason: string, code: FailureCode): Promise<void> {
  await db.rpc('fail_bot', { p_meeting_id: noteId, p_reason: reason, p_failure_code: code });
}

// ---------------------------------------------------------------------------
// Taking in the recording
// ---------------------------------------------------------------------------

export type RecordingOptions = {
  db: Db;
  files: Files;
  provider: MeetingBotProvider;
  noteId: string;
  accountId: string;
  externalId: string;
  apiKey: string;
  /** How many seconds Gyan believes the recording is, when the service did not say. */
  fallbackSeconds?: number | null;
  fetcher?: typeof fetch;
  /** Hands the note to the ordinary transcript step, exactly as an upload would. */
  startTranscript: () => Promise<void>;
};

/** One note waiting on a shared recording. */
export type SharedNote = {
  noteId: string;
  accountId: string;
  /** How many seconds Gyan believes the recording is, when the service did not say. */
  fallbackSeconds?: number | null;
  /** Hands THIS note to the ordinary transcript step. */
  startTranscript: () => Promise<void>;
};

export type SharedRecordingOptions = {
  db: Db;
  files: Files;
  provider: MeetingBotProvider;
  externalId: string;
  apiKey: string;
  notes: SharedNote[];
  fetcher?: typeof fetch;
};

export type RecordingResult =
  | { ok: true; seconds: number; deletedAtProvider: boolean }
  | { ok: false; message: string };

/**
 * The call has ended and the service has the recording. Move it to our own storage and hand the
 * note to the pipeline every other note goes through.
 *
 * ONE NOTE. The shared case below is the general one and this delegates to it, so there is only
 * ever one description of what "take in a recording" means.
 */
export async function runBotRecording(o: RecordingOptions): Promise<RecordingResult> {
  const results = await runSharedBotRecording({
    db: o.db,
    files: o.files,
    provider: o.provider,
    externalId: o.externalId,
    apiKey: o.apiKey,
    fetcher: o.fetcher,
    notes: [
      {
        noteId: o.noteId,
        accountId: o.accountId,
        fallbackSeconds: o.fallbackSeconds,
        startTranscript: o.startTranscript,
      },
    ],
  });
  return results[0] ?? { ok: false, message: BOT_MESSAGES.noAudio };
}

/**
 * ONE BOT, SEVERAL NOTES.
 *
 * Since 2026-12-03 a single bot can be shared by more than one note. Two people on the same Gyan
 * account who both turn on the same calendar meeting get one bot and one note, which is what team
 * seats already mean; two DIFFERENT Gyan accounts in the same call also share one bot, because the
 * founder chose one notetaker per meeting across the whole of Gyan, and then each account gets its
 * own note. One bot hour is billed; the recording is fetched once.
 *
 * WHY EACH NOTE GETS ITS OWN COPY OF THE FILE rather than one shared file. Every storage path in
 * Gyan starts with the account id, and the rules that decide who may read a file are built on
 * that. A shared file would have to live under one account, and the other account could not read
 * it -- so the second note would exist and be permanently empty. Copying is a few hundred
 * kilobytes of audio per account and keeps a rule that is worth more than the bytes.
 *
 * WHAT MATTERS HERE, in order:
 *
 *   1. The audio is found and downloaded ONCE, however many notes are waiting on it.
 *   2. Our own copy first. Nothing is deleted anywhere until the audio is really in our buckets.
 *   3. Each path is checked before the service key goes anywhere near it. Three server functions
 *      read meetings.file_path with that key, which skips every storage rule, so a path that
 *      could climb out of an account folder is the one bug that would matter (prompt 11).
 *   4. The cost row is written by the database in the same step as each status change, so a shared
 *      bot costs each account its own minutes against its own caps. That is deliberate: the caps
 *      exist to stop one account spending Gyan's money, and an account that recorded a meeting
 *      has recorded a meeting whoever else was also recording it.
 *   5. THEN the service's copy is deleted, once, and only if at least one note is safe. A failure
 *      there is written down and swallowed: the notes are already safe, and the 24 hour retention
 *      clears the copy anyway.
 */
export async function runSharedBotRecording(o: SharedRecordingOptions): Promise<RecordingResult[]> {
  if (o.notes.length === 0) return [];

  const found = await o.provider.findAudio({
    externalId: o.externalId,
    apiKey: o.apiKey,
    fetcher: o.fetcher,
  });
  if (!found.audio) {
    // Two different failures, and the person is owed the right one. A bot that never recorded was
    // never let in; saying "could not get the recording" sends somebody hunting for a bug in Gyan
    // when all that happened is that nobody pressed Admit.
    const code: FailureCode = found.everRecorded ? 'no_recording' : 'not_admitted';
    const reason = BOT_FAILURES[code];
    for (const note of o.notes) {
      await failNote(o.db, note.noteId, reason, code);
    }
    return o.notes.map(() => ({ ok: false, message: reason }));
  }
  const audio = found.audio;

  const go = o.fetcher ?? fetch;
  let bytes: ArrayBuffer;
  try {
    // The link is pre-signed by the service and must be fetched WITHOUT our key on it. Once, for
    // all of the notes.
    const res = await go(audio.url);
    if (!res.ok) throw new Error('download_failed');
    bytes = await res.arrayBuffer();
  } catch {
    for (const note of o.notes) {
      await failNote(o.db, note.noteId, BOT_MESSAGES.noAudio, 'no_recording');
    }
    return o.notes.map(() => ({ ok: false, message: BOT_MESSAGES.noAudio }));
  }

  const results: RecordingResult[] = [];
  let anySafe = false;

  for (const note of o.notes) {
    const path = `${note.accountId}/${note.noteId}/${RECORDING_FILE_NAME}`;
    // Built from two ids, so it cannot be wrong -- and checked anyway, because the check costs
    // nothing and the thing it stops is somebody's recording landing in another account's folder.
    if (!isPathInsideAccount(path, note.accountId)) {
      await failNote(o.db, note.noteId, WRONG_PLACE_MESSAGE, 'ours_to_fix');
      results.push({ ok: false, message: WRONG_PLACE_MESSAGE });
      continue;
    }

    const uploaded = await o.files.upload(path, bytes, audio.contentType);
    if (uploaded.error) {
      // The commonest reason is the bucket's 50 MB limit, which a very long call can pass.
      const message =
        'Gyan could not save that recording. It may be longer than Gyan can store in one note.';
      await failNote(o.db, note.noteId, message, 'no_recording');
      results.push({ ok: false, message });
      continue;
    }

    const seconds = audio.seconds ?? note.fallbackSeconds ?? 0;
    const ready = await o.db.rpc('bot_recording_ready', {
      p_meeting_id: note.noteId,
      p_file_path: path,
      p_recording_seconds: Math.max(0, Math.round(seconds)),
      p_cost: costFor(seconds, o.provider.usdPerHour),
      p_provider: o.provider.name,
    });
    if (ready.error) {
      results.push({ ok: false, message: BOT_MESSAGES.noAudio });
      continue;
    }

    anySafe = true;
    results.push({ ok: true, seconds: Math.max(0, Math.round(seconds)), deletedAtProvider: false });
  }

  // Every copy that is going to be made has been made. Now the service's copy can go -- once, not
  // once per note, because there is only one of it.
  let deletedAtProvider = false;
  if (anySafe) {
    try {
      await o.provider.deleteRecording({
        externalId: o.externalId,
        apiKey: o.apiKey,
        fetcher: o.fetcher,
      });
      for (const note of o.notes) {
        await o.db.rpc('mark_bot_media_deleted', { p_meeting_id: note.noteId });
      }
      deletedAtProvider = true;
    } catch {
      // Written down, not raised. The notes are already fine, and the retention set when the bot
      // was sent clears the copy by itself within a day.
      console.error('could not delete the recording at the bot service for', o.externalId);
    }
  }

  // From here each one is an ordinary note: transcript, summary, everything.
  for (let i = 0; i < o.notes.length; i++) {
    const result = results[i];
    if (!result || !result.ok) continue;
    result.deletedAtProvider = deletedAtProvider;
    try {
      await o.notes[i].startTranscript();
    } catch {
      console.error('could not start the transcript for', o.notes[i].noteId);
    }
  }

  return results;
}

/** What the bot cost. Billed by the second, so this is not rounded up to an hour. */
export function costFor(seconds: number, usdPerHour: number): number {
  const hours = Math.max(0, seconds) / 3600;
  return Number((hours * usdPerHour).toFixed(6));
}

/** A function that returns a table hands back an array; one that returns a row hands back a row. */
function firstRow(data: unknown): unknown {
  if (Array.isArray(data)) return data[0] ?? null;
  return data ?? null;
}
