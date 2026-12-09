/**
 * Sending a bot to a meeting, from the app's side.
 *
 * The app knows nothing about which service sends the bot. It pastes a link, confirms the consent,
 * and reads back a phase. Everything about the service -- its address, its field names, its prices,
 * its signature scheme -- lives in ONE file on the server
 * (`supabase/functions/_shared/meeting-bot/recall.ts`), and `__tests__/one-file-names-recall-test.ts`
 * fails if that ever stops being true.
 *
 * Nothing in here is a limit. The hours, the longest meeting and whether the feature is on at all
 * all come out of the database, which is what makes them changeable without a new release.
 */
import {
  BOT_CONSENT_VERSION,
  botConsentFingerprint,
  QUIET_BOT_CONSENT_VERSION,
  quietBotConsentFingerprint,
} from '@/content/bot-consent';
import { isFailureCode, type FailureCode } from '@/content/bot-failures';
import {
  platformList,
  readMeetingLink,
  readPlatforms,
  type MeetingPlatform,
} from '@/lib/meeting-links';
import { getSupabase } from '@/lib/supabase';

export type { LinkReading, MeetingPlatform } from '@/lib/meeting-links';
export {
  enabledPlatforms,
  knownPlatformFor,
  platformByKey,
  platformFor,
  platformList,
  readMeetingLink,
} from '@/lib/meeting-links';

/** Whether this account may send a bot, what the bot is called, and which calls it may join. */
export type BotSettings = {
  accountId: string;
  isOwner: boolean;
  /** Turned on by hand, per account, in the Supabase dashboard. Off for everybody by default. */
  enabled: boolean;
  /** What the owner has typed, or empty for the default. */
  botName: string;
  /** What the bot will actually be called, default included. */
  effectiveName: string;
  /**
   * WHICH PLATFORMS, out of public.meeting_platforms (prompt 15.5). Switched-off ones are here
   * too, because a link to one needs its own message rather than "that is not a meeting link".
   *
   * Fetched in the same breath as the switch, so the Meeting link screen still recognises a link
   * the instant somebody pastes it with no round trip of its own.
   */
  platforms: MeetingPlatform[];
};

export const MESSAGES = {
  loadProblem: 'Gyan could not check whether Meeting link is switched on. Please try again.',
  comingSoon: 'Meeting link is coming soon.',
  comingSoonWhy:
    'Gyan can send a bot to a video call and write the notes afterwards. It is switched off until the wording it shows everybody in the meeting has been checked by a lawyer.',
  notTicked: 'Tick the box to confirm, and Gyan will send the bot.',
  sendProblem: 'Gyan could not send a bot to that call just now. Please try again.',
  stopProblem: 'Gyan could not reach the bot to stop it. It will leave by itself when the call ends.',
  stopped: 'Gyan is leaving the call. The note will be ready in a few minutes.',
  alreadyFinished: 'That bot has already finished.',
  outOfHours:
    'You have used all your meeting bot hours this month. They start again on the 1st. Uploading a recording still works.',
  comingSoonHours:
    'Your plan does not include meeting bot hours, so Gyan cannot send a bot yet. Uploading a recording still works.',
  nameProblem: 'Gyan could not save that name. Please try again.',
  notOwner: 'Only the account owner can change what the bot is called.',
  noPlatforms:
    'Gyan cannot send a bot to any kind of call just now. This is a problem at our end, not with your link. Uploading a recording or pasting a transcript still works.',
  /**
   * The SHORT half, for the screen.
   *
   * badLinkMessage below says the whole thing in one sentence, because a server refusal arrives as
   * one message with nowhere to put a second line. On the screen there IS somewhere, so the red
   * line says what is wrong and a quiet line under it says what to do -- which stops the platforms
   * being named twice, once in red and once in grey, which is what the first draft of this did.
   */
  badLinkShort: 'Gyan could not read that as a meeting link.',
} as const;

/**
 * "Gyan could not read that as a meeting link. Paste the whole link to a Zoom, Google Meet,
 * Microsoft Teams, Webex or GoTo Meeting call."
 *
 * Built from the rows rather than written out. The sentence this replaces named three platforms
 * and went on naming three long after there were five, which is the whole reason the list moved
 * into the database.
 */
export function badLinkMessage(platforms: MeetingPlatform[]): string {
  // No platforms at all is not a thing about the link, and saying so would send somebody hunting
  // for a typo in a link that is perfectly good. It happened: a valid Zoom link, 2026-12-09.
  if (platforms.every((p) => !p.enabled)) return MESSAGES.noPlatforms;
  return `Gyan could not read that as a meeting link. Paste the whole link to a ${platformList(platforms)} call.`;
}

/** What to say about a link to a platform Gyan knows but the founder has switched off. */
export function platformOffMessage(
  platform: MeetingPlatform,
  platforms: MeetingPlatform[],
): string {
  const off = `Gyan has ${platform.label} switched off just now.`;
  return platforms.some((p) => p.enabled)
    ? `${off} It still joins a ${platformList(platforms)} call.`
    : off;
}

/** The Tested or Beta word beside a platform's name, and what it means. */
export const MATURITY_LABEL: Record<MeetingPlatform['maturity'], string> = {
  tested: 'Tested',
  beta: 'Beta',
};

export const MATURITY_NOTE: Record<MeetingPlatform['maturity'], string> = {
  tested: 'Gyan has joined a real call on this one.',
  beta: 'Nobody has tested Gyan against a real call on this one yet. It may not work.',
};


/**
 * Is this account allowed to send a bot, what is the bot called, and which calls may it join?
 *
 * TWO ASKS, ONE WAIT. The switch and the platform rows come from different places -- one is a
 * per-account setting behind its own database function, the other is a list everybody can read --
 * so they are fetched side by side rather than one after the other. The screen was already
 * waiting for one of them, so this costs nothing it was not already paying.
 *
 * The platforms are ALL of them, switched off ones included. A link to a platform the founder has
 * turned off needs its own message, and the screen cannot write that message without the row.
 */
export async function getBotSettings(): Promise<BotSettings> {
  const db = getSupabase();
  const [settings, platforms] = await Promise.all([
    db.rpc('get_meeting_bot_settings').single(),
    // EVERY COLUMN. readPlatformRow refuses a row that does not say `enabled` and `chat_notice`
    // out loud, so asking for a few columns would quietly leave the screen with no platforms.
    db.from('meeting_platforms').select('*'),
  ]);
  if (settings.error) throw new Error(MESSAGES.loadProblem);
  const row = (settings.data && typeof settings.data === 'object' ? settings.data : {}) as Record<
    string,
    unknown
  >;
  return {
    accountId: typeof row.account_id === 'string' ? row.account_id : '',
    isOwner: row.is_owner === true,
    // Anything other than a definite true is off. Forgetting the setting keeps the feature shut,
    // which is the same way round src/lib/environment.ts reads the builders' switch.
    enabled: row.enabled === true,
    botName: typeof row.bot_name === 'string' ? row.bot_name : '',
    effectiveName: typeof row.effective_name === 'string' ? row.effective_name : 'gyan Notetaker',
    // A failure here is not a failure of the whole screen: no platforms means no link is
    // recognised and MESSAGES.noPlatforms says so, which is true and is not a crash.
    platforms: platforms.error ? [] : readPlatforms(platforms.data),
  };
}

/**
 * The platform rows on their own, for a screen that does not need the switch.
 *
 * The note page wants them only to say "your Webex call" and to give the right admitting advice.
 * It has no use for the switch, and asking for the switch would be a second round trip for an
 * answer nothing on that screen reads.
 *
 * A failure is an empty list, not a thrown error: a note page must still draw when this does not
 * answer, and the panel says the duller true thing instead of nothing at all.
 */
export async function listPlatforms(): Promise<MeetingPlatform[]> {
  const { data, error } = await getSupabase().from('meeting_platforms').select('*');
  if (error) return [];
  return readPlatforms(data);
}

/**
 * WHICH WORDS SOMEBODY IS CONFIRMING, for this platform.
 *
 * GoTo Meeting will not let a bot write in the meeting chat, so on GoTo the third of the ordinary
 * three lines -- "Gyan will also say so in the meeting chat when it joins" -- is simply false.
 * Asking anybody to confirm a sentence that is not true is worse than asking nothing, so that
 * platform gets its own, blunter set (src/content/bot-consent.ts).
 *
 * The server works the same thing out for itself from the same row and refuses a request whose
 * consent does not match, so this is the screen being honest rather than the screen being trusted.
 */
export function consentFor(platform: MeetingPlatform): { version: string; hash: string } {
  return platform.chatNotice
    ? { version: BOT_CONSENT_VERSION, hash: botConsentFingerprint() }
    : { version: QUIET_BOT_CONSENT_VERSION, hash: quietBotConsentFingerprint() };
}

/** Changes what the bot is called. Owner only; the database says no out loud if it is not them. */
export async function saveBotName(name: string): Promise<string> {
  const { error } = await getSupabase().rpc('save_meeting_bot_settings', {
    p_settings: { bot_name: name.trim() },
  });
  if (error) {
    throw new Error((error.message ?? '').includes('not_owner') ? MESSAGES.notOwner : MESSAGES.nameProblem);
  }
  return name.trim();
}

/** The longest one note may be, in minutes, or undefined when the plan does not limit it. */
export async function getMeetingMinutesAllowed(): Promise<number | undefined> {
  const { data, error } = await getSupabase().rpc('meeting_minutes_allowed');
  if (error) return undefined;
  return typeof data === 'number' && Number.isFinite(data) ? data : undefined;
}

export type SendResult =
  | { ok: true; meetingId: string; platform: string }
  | { ok: false; message: string };

/**
 * Sends a bot to a call.
 *
 * The note's id is made HERE and passed to the server, so pressing Send twice cannot make two
 * bots: the second one hits the same primary key and comes back as "already sent". The same
 * reasoning `create_note` uses for an upload.
 *
 * The consent travels with the request, as the version and a fingerprint of the exact words that
 * were on the screen. The server refuses anything that is not the current pair, so an old copy of
 * the app cannot send a bot on a confirmation nobody gave.
 */
export async function startBot(link: string, platforms: MeetingPlatform[]): Promise<SendResult> {
  const read = readMeetingLink(link, platforms);
  if (read.kind === 'unknown') return { ok: false, message: badLinkMessage(platforms) };
  if (read.kind === 'off') {
    return { ok: false, message: platformOffMessage(read.platform, platforms) };
  }

  const meetingId = newId();
  const { data, error, response } = (await getSupabase().functions.invoke('bot', {
    body: {
      meeting_id: meetingId,
      meeting_url: read.url,
      // The words for THIS platform. See consentFor above.
      consent: consentFor(read.platform),
    },
  })) as {
    data: { ok?: boolean; message?: string } | null;
    error: { message?: string } | null;
    response?: Response;
  };

  if (!error && data?.ok !== false) return { ok: true, meetingId, platform: read.platform.key };

  // The server's own words, when it sent any. They say WHICH limit was reached, which is the
  // difference between a message somebody can act on and a shrug.
  const said = await messageFrom(response);
  return { ok: false, message: said ?? data?.message ?? MESSAGES.sendProblem };
}

/** Makes the bot leave the call now. Anybody on the account may do it. */
export async function stopBot(meetingId: string): Promise<{ ok: boolean; message: string }> {
  const { error, response } = (await getSupabase().functions.invoke('bot', {
    body: { action: 'stop', meeting_id: meetingId },
  })) as { error: { message?: string } | null; response?: Response };

  if (!error) return { ok: true, message: MESSAGES.stopped };
  if (response?.status === 409) return { ok: false, message: MESSAGES.alreadyFinished };
  const said = await messageFrom(response);
  return { ok: false, message: said ?? MESSAGES.stopProblem };
}

/** What a bot note is doing, for the note page. */
export type BotState = {
  phase: 'joining' | 'waiting' | 'joined' | 'recording' | 'processing' | 'ready' | 'failed';
  platform: string;
  botName: string;
  /** The words the server wrote. What somebody reads. */
  failureReason: string | null;
  /**
   * WHY, as one of eleven words (prompt 15.5). Null on a note that failed before the column
   * existed, and on anything that has not failed.
   *
   * The sentence above says what happened; this is what lets the note offer something to do about
   * it. Both are stored, because an old copy of the app knows nothing about codes and must still
   * show the sentence.
   */
  failureCode: FailureCode | null;
  /** True while the bot is still in the call, so Stop recording is worth offering. */
  canStop: boolean;
};

/** Reads the bot behind one note, or undefined when the note did not come from one. */
export async function getBotState(meetingId: string): Promise<BotState | undefined> {
  const { data, error } = await getSupabase()
    .from('meeting_bots')
    .select('phase, platform, bot_name, failure_reason, failure_code, external_id')
    .eq('meeting_id', meetingId)
    .maybeSingle();
  if (error || !data) return undefined;
  const row = data as Record<string, unknown>;
  const phase = row.phase as BotState['phase'];
  return {
    phase,
    platform: typeof row.platform === 'string' ? row.platform : '',
    botName: typeof row.bot_name === 'string' ? row.bot_name : 'gyan Notetaker',
    failureReason: typeof row.failure_reason === 'string' ? row.failure_reason : null,
    failureCode: isFailureCode(row.failure_code) ? row.failure_code : null,
    // Only once the service has given the bot an id is there anything to reach.
    canStop:
      (phase === 'joining' || phase === 'waiting' || phase === 'joined' || phase === 'recording') &&
      typeof row.external_id === 'string' &&
      row.external_id !== '',
  };
}

/**
 * A server function answers a refusal with a plain message in the body, and supabase-js turns any
 * non-2xx into an error without handing the body over. So the body is read off the response.
 */
async function messageFrom(response: Response | undefined): Promise<string | undefined> {
  if (!response) return undefined;
  try {
    const body = (await response.clone().json()) as { message?: unknown };
    return typeof body.message === 'string' && body.message !== '' ? body.message : undefined;
  } catch {
    return undefined;
  }
}

/** A new note id. The same shape the database makes, so nothing has to be told the difference. */
function newId(): string {
  const c = globalThis.crypto;
  if (c && typeof c.randomUUID === 'function') return c.randomUUID();
  // Older web views have getRandomValues but not randomUUID.
  const bytes = new Uint8Array(16);
  c.getRandomValues(bytes);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
