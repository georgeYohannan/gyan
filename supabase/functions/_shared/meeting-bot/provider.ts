// What a meeting-bot service has to be able to do, said once, with no vendor named.
//
// WHY THIS FILE EXISTS. Gyan starts on Recall.ai. It may not stay there: Vexa is a third cheaper
// and Apache-2.0, Attendee's API is nearly the same shape, and self-hosting becomes arguable once
// the bill passes about $50 a month (docs/decisions/bot-provider.md). Swapping should be writing
// ONE new file and changing ONE line, not rewriting a feature.
//
// So the rule is: nothing outside `recall.ts` knows a URL, a field name, a status code or a price.
// Every screen and every other server function works in the words below. A test
// (__tests__/one-file-names-recall-test.ts) reads the whole project and fails if the word "recall"
// appears anywhere it should not, so this is a promise rather than an intention.

import { platformList, type MeetingPlatform } from './platforms.ts';

/**
 * WHICH PLATFORM, as the one word that goes in meeting_bots.platform.
 *
 * It used to be a union of exactly three words. It is a plain string since prompt 15.5, because
 * the list of platforms is rows in public.meeting_platforms and not a decision in code -- see
 * ./platforms.ts. What a platform is CALLED, how long its waiting room may be and what to tell
 * somebody about getting the bot admitted are all columns on that row now, so the three lookup
 * tables that used to live here and in the vendor's file are gone.
 */
export type Platform = string;

/** The whole platform row. Defined in ./platforms.ts, re-exported so callers need one import. */
export type { MeetingPlatform };

/**
 * Where a bot has got to. These are the only seven words the rest of Gyan knows.
 *
 *   joining    -- asking to be let in
 *   waiting    -- in the waiting room, nobody has let it in yet
 *   joined     -- IN the call, not recording yet
 *   recording  -- in the call, recording
 *   processing -- the call has ended and the service is putting the recording together
 *   ready      -- the recording is in OUR storage. From here it is an ordinary note.
 *   failed     -- it never got in, or something went wrong. Always with a plain reason.
 *
 * 'joined' was added on 2026-12-09, after a bot sat in a real GoTo call while the note went on
 * saying "In waiting room" and asking the founder to let in a bot that was already there. The
 * difference between 'waiting' and 'joined' is the difference between somebody having something
 * to do and having nothing to do, so collapsing them was never harmless.
 *
 * They only ever go forwards. `record_bot_phase` in the database refuses anything else, because
 * status events really do arrive out of order. 'waiting' -> 'joined' is named there as the one
 * sideways move that is real.
 */
export const BOT_PHASES = ['joining', 'waiting', 'joined', 'recording', 'processing', 'ready', 'failed'] as const;
export type BotPhase = (typeof BOT_PHASES)[number];

/** What the app shows for each phase. One word per state, never a colour on its own. */
export const PHASE_LABEL: Record<BotPhase, string> = {
  joining: 'Joining',
  waiting: 'In waiting room',
  // Not "Joined": the word has to read as a state somebody is in, beside "Recording", not as a
  // thing that happened a moment ago.
  joined: 'In the call',
  recording: 'Recording',
  // Its own word since 2026-11-30. The call has ended and the service is handing the audio over,
  // which is not the same thing as still recording somebody.
  processing: 'Getting the recording',
  ready: 'Ready',
  failed: 'Failed',
};

/** Everything needed to send a bot to a call. */
export type StartBotRequest = {
  meetingUrl: string;
  platform: Platform;
  /** What the bot is called in the call. Built from the account owner, never from this file. */
  botName: string;
  /** Gyan's own note id. Handed to the service so its events can say which note they are about. */
  noteId: string;
  /** The longest the bot may record for, from the plans table. Null means the plan has no limit. */
  maxMinutes: number | null;
  /** The notice the bot says in the meeting chat when it joins. From src/content/bot-consent.ts. */
  consentMessage: string;
  /**
   * CAN THE NOTICE BE SAID AT ALL? From the platform's own row. False on GoTo Meeting, which does
   * not let a bot write in the chat, and the request then carries no chat settings whatsoever.
   * The person was asked to confirm different words in that case (QUIET_BOT_CONSENT_LINES).
   */
  chatNotice: boolean;
  /**
   * How long the bot may sit in a waiting room before it gives up, from the platform's row. Null
   * means the service's own default. This used to be a table of three numbers in the vendor's file.
   */
  waitingRoomSeconds: number | null;
  /** How long the service may keep its own copy of the recording. Gyan deletes it sooner. */
  retentionHours: number;
  apiKey: string;
  fetcher?: typeof fetch;
};

/**
 * One thing a meeting-bot service told us, translated into Gyan's own words.
 *
 * `ignore` is deliberately a first-class answer rather than an error. Recall.ai's own
 * documentation says "You should not treat the data.code and data.sub_code as an enum", so a code
 * nobody has seen before must be dropped quietly, not turned into a failed note.
 */
export type ProviderEvent =
  | {
      kind: 'phase';
      externalId: string;
      noteId: string | null;
      phase: BotPhase;
      /** The words somebody reads. Null unless the phase is 'failed'. */
      reason: string | null;
      /** The code the app turns into a way forward. Null unless the phase is 'failed'. */
      failureCode: FailureCode | null;
      /** This delivery's own id. See the note on the recording_ready variant below. */
      deliveryId?: string | null;
    }
  | {
      kind: 'recording_ready';
      externalId: string;
      noteId: string | null;
      /**
       * THIS DELIVERY'S OWN ID, so the same one cannot be acted on twice.
       *
       * The service signs every delivery with an id, a timestamp and an HMAC, and Gyan has always
       * checked all three -- but it never REMEMBERED the id, so inside the five-minute freshness
       * window the same event could be sent again and again and each time be believed. The id was
       * already in hand and already inside the signed string; there was simply nowhere to put it.
       * Added 2026-12-22 by the second audit.
       *
       * It is read by `bot-webhook` for this event and DELIBERATELY NOT for a phase event: see
       * the long note there, because getting that the wrong way round would leave a note stuck
       * on "Joining" for ever.
       */
      deliveryId?: string | null;
    }
  | { kind: 'ignore'; why: string };

/** Where the finished recording can be fetched from, and how long it is. */
export type FoundAudio = {
  /** A link that needs no key of ours. It is fetched once and then forgotten. */
  url: string;
  /** What to tell our own storage the file is. */
  contentType: string;
  /** How long the recording is, when the service says. Null when it does not. */
  seconds: number | null;
};

/**
 * The answer to "where is the recording?".
 *
 * There are TWO ways to have no audio and they are not the same thing to the person waiting:
 * the bot recorded and Gyan could not fetch it, or the bot never recorded at all because nobody
 * admitted it. Saying "could not get the recording" for the second is a lie that sends somebody
 * looking for a bug in Gyan. Found out the hard way on 2026-11-30.
 */
export type AudioLookup = {
  audio: FoundAudio | null;
  /** False when the bot sat in the waiting room and the call ended around it. */
  everRecorded: boolean;
};

/**
 * WHICH CALENDAR SERVICE, in Gyan's own words. Not the provider's platform strings -- those live
 * in the vendor file like everything else.
 */
export const CALENDAR_PROVIDERS = ['google', 'microsoft'] as const;
export type CalendarProvider = (typeof CALENDAR_PROVIDERS)[number];

export const CALENDAR_PROVIDER_LABEL: Record<CalendarProvider, string> = {
  google: 'Google Calendar',
  microsoft: 'Outlook',
};

/** Where a connected calendar stands. The same three words the database stores. */
export const CALENDAR_STATUSES = ['connecting', 'connected', 'disconnected'] as const;
export type CalendarStatus = (typeof CALENDAR_STATUSES)[number];

/**
 * One meeting out of somebody's calendar, reduced to what Gyan actually uses.
 *
 * NONE OF THIS IS EVER WRITTEN DOWN. The founder's choice on 2026-12-03 was to store no calendar
 * content at all, so these objects live for the length of one screen draw or one sync and are then
 * forgotten. The only thing that reaches the database is the on/off choice, keyed by `id`.
 */
export type CalendarEvent = {
  /** The service's own id for this event. The key for an on/off choice. */
  id: string;
  /** The stable id of a recurring series, when there is one. */
  icalUid: string | null;
  title: string;
  startsAt: string;
  endsAt: string | null;
  /** Null when the meeting has no video link, which is most of a calendar. */
  meetingUrl: string | null;
  /** Null when the link is to something Gyan cannot send a bot to. */
  platform: Platform | null;
  /** Everybody invited. Names are often missing; the address is the reliable part. */
  attendees: { email: string; name: string | null }[];
  organizerEmail: string | null;
  /** True when the meeting has been cancelled or removed from the calendar. */
  isDeleted: boolean;
  /** The bots the service already has scheduled for this meeting, if any. */
  bots: { externalId: string; deduplicationKey: string | null; startsAt: string | null }[];
};

/** One page of events, with whatever the service wants handed back to get the next one. */
export type CalendarEventPage = {
  events: CalendarEvent[];
  /** An opaque cursor. Handed back unchanged; nothing may be read out of it or added to it. */
  next: string | null;
};

/** What the service says about a connected calendar. */
export type CalendarConnection = {
  externalId: string;
  status: CalendarStatus;
  /** The mailbox the service says it connected, which may differ from the one we asked for. */
  email: string | null;
};

/** Everything the service needs to connect a calendar. */
export type ConnectCalendarRequest = {
  provider: CalendarProvider;
  oauthClientId: string;
  oauthClientSecret: string;
  /**
   * The one secret in this whole feature, and it passes STRAIGHT THROUGH. It is handed to the
   * service and then dropped: it is never written to Gyan's database, never logged, and there is
   * no column for it (supabase/migrations/20261203100000_calendar.sql).
   */
  oauthRefreshToken: string;
  email: string;
  apiKey: string;
  fetcher?: typeof fetch;
};

/** Everything needed to put a bot on one calendar meeting. */
export type ScheduleBotRequest = {
  eventId: string;
  /**
   * WHAT STOPS TWO BOTS TURNING UP IN ONE CALL. Two calendars whose events carry the same key get
   * one bot between them. The service does not work this out for itself -- the key is ours to
   * build, and `deduplicationKeyFor` below is the one place it is built.
   */
  deduplicationKey: string;
  botName: string;
  /** When the bot should join. The meeting's own start time. */
  joinAt: string;
  maxMinutes: number | null;
  consentMessage: string;
  /** The same two facts a pasted-link bot carries, so a booking behaves identically. */
  chatNotice: boolean;
  waitingRoomSeconds: number | null;
  retentionHours: number;
  platform: Platform;
  apiKey: string;
  fetcher?: typeof fetch;
};

/**
 * ONE BOT PER MEETING, ACROSS THE WHOLE OF GYAN. The founder's choice on 2026-12-03, and the
 * service's own recommended default: there is never more than one notetaker in any call anywhere.
 *
 * The key deliberately contains the START TIME, which has a consequence worth knowing: a meeting
 * that moves gets a NEW key, so the bot booked against the old one has to be removed by hand or it
 * sits waiting for a meeting nobody is coming to. That is why meeting_bots.deduplication_key is
 * stored.
 *
 * It is here rather than in the vendor file because it is a product decision about how Gyan
 * behaves, not a fact about any one service.
 */
export function deduplicationKeyFor(meetingUrl: string, startsAt: string): string {
  // Second precision. Calendars do not schedule to the millisecond, and two spellings of the same
  // instant must not become two keys.
  const at = Number.isFinite(Date.parse(startsAt))
    ? new Date(Date.parse(startsAt)).toISOString().replace(/\.\d{3}Z$/, 'Z')
    : startsAt;
  return `${meetingUrl.trim()}-${at}`.slice(0, 2000);
}

/**
 * Should a bot go to this meeting?
 *
 * Every brake in the feature is in this one function, so there is one place to read and one place
 * to test. It knows nothing about any service. The order matters: a person's own choice beats a
 * rule, and the brakes beat both.
 */
export function wantsBot(
  event: CalendarEvent,
  rules: {
    rule: 'chosen' | 'organizer' | 'any_link';
    skipWords: string[];
    skipWithoutOutsideGuests: boolean;
    connectedEmail: string;
  },
  choice: 'on' | 'off' | null,
): { wanted: boolean; why: string } {
  if (event.isDeleted) return { wanted: false, why: 'the meeting was cancelled' };
  if (!event.meetingUrl || !event.platform) return { wanted: false, why: 'there is no video link' };

  // An explicit choice always wins, in both directions. Turning one meeting off under a broad rule
  // has to stick, or the next sync would put the bot straight back.
  if (choice === 'off') return { wanted: false, why: 'you turned this meeting off' };
  if (choice === 'on') return { wanted: true, why: 'you turned this meeting on' };

  if (rules.rule === 'chosen') return { wanted: false, why: 'you have not turned this meeting on' };

  if (rules.rule === 'organizer') {
    const mine =
      !!event.organizerEmail &&
      event.organizerEmail.trim().toLowerCase() === rules.connectedEmail.trim().toLowerCase();
    if (!mine) return { wanted: false, why: 'somebody else organised it' };
  }

  // THE BRAKES. Both only ever reduce what is recorded, which is why they are checked after the
  // rule has said yes and never before.
  const title = event.title.toLowerCase();
  const hit = rules.skipWords.find((w) => w.trim() !== '' && title.includes(w.trim().toLowerCase()));
  if (hit) return { wanted: false, why: `the title contains \u201c${hit}\u201d` };

  if (rules.skipWithoutOutsideGuests && !hasOutsideGuest(event, rules.connectedEmail)) {
    return { wanted: false, why: 'nobody outside your own organisation is invited' };
  }

  return { wanted: true, why: 'your auto-join rule covers it' };
}

/**
 * Is anybody from outside invited?
 *
 * Worked out from the domain of each address, against the domain of the connected mailbox. Read
 * live off the event and never stored -- these are the addresses of people who have never heard of
 * Gyan, and docs/security/vendors.md is written to keep it that way.
 */
export function hasOutsideGuest(event: CalendarEvent, connectedEmail: string): boolean {
  const mine = domainOf(connectedEmail);
  if (!mine) return true; // Cannot tell, so do not use this as a reason to skip.
  return event.attendees.some((a) => {
    const theirs = domainOf(a.email);
    return !!theirs && theirs !== mine;
  });
}

function domainOf(email: string | null | undefined): string | null {
  if (!email) return null;
  const at = email.lastIndexOf('@');
  if (at < 1 || at === email.length - 1) return null;
  return email.slice(at + 1).trim().toLowerCase();
}

/**
 * One thing a calendar service told us, in Gyan's words.
 *
 * `ignore` is a first-class answer for the same reason it is on ProviderEvent: an event name
 * nobody has seen before must be dropped quietly rather than turned into a failure.
 */
export type CalendarWebhookEvent =
  /**
   * The events on this calendar have changed. Re-read everything changed since `since`.
   *
   * `deliveryId` is this delivery's own id, so the same one cannot start a second full sync --
   * which would mean another page of events from the service and another booking call for every
   * meeting that moved. Added 2026-12-22. See the note in `calendar-webhook` for why a `calendar`
   * event deliberately does not carry one.
   */
  | { kind: 'sync'; externalId: string; since: string | null; deliveryId?: string | null }
  /** Something about the calendar itself changed -- usually that it has disconnected. */
  | { kind: 'calendar'; externalId: string; deliveryId?: string | null }
  | { kind: 'ignore'; why: string };

export type MeetingBotProvider = {
  /** Goes in ai_usage.provider, so the admin page can see who was paid. */
  readonly name: string;
  /** What an hour of bot costs, for the cost row. A VENDOR price, so never in the plans table. */
  readonly usdPerHour: number;
  /** Send a bot to a call. Throws ProviderError with a plain message if it will not go. */
  startBot(request: StartBotRequest): Promise<{ externalId: string }>;
  /** Make the bot leave the call now. */
  stopBot(o: { externalId: string; apiKey: string; fetcher?: typeof fetch }): Promise<void>;
  /**
   * Is this really from the service, and what does it say?
   *
   * Takes the body as the RAW TEXT it arrived as, because a signature is over bytes and anything
   * that parses and re-prints JSON changes those bytes. Returns null when the signature does not
   * check out, and the caller then does nothing at all.
   */
  verifyEvent(o: { headers: Headers; rawBody: string; secret: string; now?: Date }): Promise<ProviderEvent | null>;
  /** Where to fetch the finished audio, and whether there was ever a recording at all. */
  findAudio(o: { externalId: string; apiKey: string; fetcher?: typeof fetch }): Promise<AudioLookup>;
  /** Delete the service's own copy of the recording, now that Gyan has its own. */
  deleteRecording(o: { externalId: string; apiKey: string; fetcher?: typeof fetch }): Promise<void>;

  // --- Calendars (prompt 15) -------------------------------------------------

  /** Hand the service a calendar to watch. Returns its own id for it. */
  connectCalendar(request: ConnectCalendarRequest): Promise<CalendarConnection>;
  /** What does the service say about this calendar now? Used after a change event. */
  retrieveCalendar(o: {
    externalId: string;
    apiKey: string;
    fetcher?: typeof fetch;
  }): Promise<CalendarConnection>;
  /** Stop watching, and take any bots it had booked with it. */
  deleteCalendar(o: { externalId: string; apiKey: string; fetcher?: typeof fetch }): Promise<void>;
  /**
   * One page of meetings. `next` is the cursor from the previous page, handed back unchanged.
   * `changedSince` asks for only what has moved, which is what a sync event gives us.
   */
  listCalendarEvents(o: {
    externalId: string;
    apiKey: string;
    /** The platform rows, so a meeting's link can be recognised as one Gyan may join. */
    platforms: MeetingPlatform[];
    from?: string;
    changedSince?: string;
    next?: string | null;
    fetcher?: typeof fetch;
  }): Promise<CalendarEventPage>;
  /** Put a bot on one meeting, or move the one that is already there. */
  scheduleBotForEvent(request: ScheduleBotRequest): Promise<{ externalId: string | null }>;
  /** Take the bot off one meeting. */
  unscheduleBotForEvent(o: {
    eventId: string;
    apiKey: string;
    fetcher?: typeof fetch;
  }): Promise<void>;
  /**
   * Is this calendar webhook really from the service, and what does it say?
   *
   * Same signature scheme and the same raw-bytes rule as verifyEvent; only the body is shaped
   * differently. Returns null when it does not check out, and the caller then does nothing.
   */
  verifyCalendarEvent(o: {
    headers: Headers;
    rawBody: string;
    secret: string;
    now?: Date;
  }): Promise<CalendarWebhookEvent | null>;
};

/** Something the service refused, with words that can go straight on a screen. */
export class ProviderError extends Error {
  constructor(
    message: string,
    /** True when trying again later might work. */
    readonly retryable = false,
  ) {
    super(message);
    this.name = 'ProviderError';
  }
}

/**
 * WHY A BOT DID NOT RECORD, as a small fixed set of words Gyan owns.
 *
 * The service has about seventy codes of its own and warns that the list will grow. Those are no
 * use to a person: `timeout_exceeded_waiting_room` tells somebody nothing. So every one of them is
 * translated into exactly one of the eleven below, and the vendor's file is the only place that
 * knows the translation (failureForSubCode).
 *
 * THE CODE IS STORED AS WELL AS THE SENTENCE (meeting_bots.failure_code, prompt 15.5). The
 * sentence is what somebody reads; the code is what lets the app offer the right way forward --
 * upload a recording, paste a transcript, or record with the phone -- instead of a dead end. The
 * app's half of that is src/content/bot-failures.ts, and a test checks the two lists match.
 */
export const FAILURE_CODES = [
  'not_admitted',
  'no_bots_allowed',
  'bad_link',
  'needs_password',
  'needs_sign_in',
  'ended_early',
  'no_recording',
  'never_recorded',
  'too_long',
  'platform_off',
  'unsupported',
  'ours_to_fix',
  'unknown',
] as const;
export type FailureCode = (typeof FAILURE_CODES)[number];

export const BOT_FAILURES: Record<FailureCode, string> = {
  not_admitted:
    'Nobody let Gyan into the meeting, so there was nothing to record. Somebody already in the call has to admit it from the waiting room.',
  no_bots_allowed:
    'That meeting does not allow a notetaker. The host\u2019s settings block outside apps, or block recording.',
  bad_link:
    'That link did not work. Check you pasted the whole invitation link, and that the meeting has not been cancelled.',
  needs_password: 'That meeting needs a password or a PIN, which Gyan cannot use yet.',
  needs_sign_in: 'That meeting only lets signed-in people in, so Gyan could not join.',
  ended_early: 'The meeting ended before Gyan could record anything.',
  no_recording: 'The call finished but Gyan could not get the recording.',
  // NOT the same as not_admitted, and telling them apart matters. This is a bot that WAS in the
  // meeting -- people could see it there -- and never managed to start recording. Saying "nobody
  // let Gyan in" to somebody who watched it sit in their participant list is not a small slip:
  // it sends them to fix a thing that was never broken. It happened on 2026-12-09.
  never_recorded:
    'Gyan got into the meeting but was never able to start recording, so there was nothing to write up.',
  too_long: 'That call was longer than your plan allows for one note.',
  platform_off: 'Gyan has that kind of call switched off just now.',
  unsupported: 'Gyan does not send a notetaker to that kind of call.',
  // Our key, our account, our credentials. The person cannot do anything about it, and a message
  // that sent them off to configure something they have no access to would be worse than useless.
  ours_to_fix: 'Gyan could not join that call. This one is ours to put right, not yours.',
  unknown: 'Gyan could not record that call.',
};

/** Is this one of the eleven words a failure may be? Used where a value comes out of the database. */
export function isFailureCode(value: unknown): value is FailureCode {
  return typeof value === 'string' && (FAILURE_CODES as readonly string[]).includes(value);
}

/**
 * The plain messages. They are here rather than in the vendor's file because they are Gyan's
 * words, not the vendor's, and they must not change when the vendor does.
 */
export const BOT_MESSAGES = {
  notEnabled: 'Meeting link is not switched on for this account yet.',
  noHours: 'Your plan does not include meeting bot hours. A bigger plan does.',
  hoursUsed: 'You have used all your meeting bot hours this month. They start again on the 1st.',
  dayCapAccount: 'This account has used its meeting bot time for today. Please try again tomorrow.',
  dayCapService:
    'Gyan has reached its meeting bot limit for today. This is a safety limit, not a problem with your account. Please try again tomorrow.',
  // A fallback only. Anywhere the platforms are to hand, badLinkFor below says which ones they
  // are, because "paste a Zoom, Google Meet or Microsoft Teams link" was still being said long
  // after there were five of them.
  badLink: 'Gyan could not read that as a meeting link. Paste the whole link to the call.',
  /**
   * NO PLATFORMS AT ALL, which is not a thing about the link.
   *
   * The only way to get here is the `meeting_platforms` table being missing or empty -- a
   * database that has not had `supabase db push` run on it. Saying "Gyan could not read that as a
   * meeting link" would blame a link that is perfectly good and send somebody hunting for a typo
   * in it, which is exactly what happened to the founder on 2026-12-09 with a valid Zoom link.
   */
  noPlatformsSetUp:
    'Gyan cannot send a bot to any kind of call just now. This is a problem at our end, not with your link. Uploading a recording or pasting a transcript still works.',
  couldNotStart: 'Gyan could not send a bot to that call just now. Please try again.',
  couldNotStop: 'Gyan could not reach the bot to stop it. It will leave by itself when the call ends.',
  // The same sentence as the failure of the same name, said once. These three names are kept
  // because tests and older code reach for them.
  noAudio: BOT_FAILURES.no_recording,
  neverAdmitted: BOT_FAILURES.not_admitted,
  tooLong: BOT_FAILURES.too_long,
  notFound: 'Gyan could not find that bot.',
  alreadyFinished: 'That bot has already finished.',

  // --- Calendars (prompt 15) -------------------------------------------------
  calendarNotEnabled: 'Meeting bot is not switched on for this account yet, so a calendar cannot schedule anything.',
  calendarCouldNotConnect: 'Gyan could not connect that calendar. Please try again.',
  calendarCouldNotRead: 'Gyan could not read your calendar just now. Please try again.',
  calendarDisconnected:
    'Your calendar has disconnected. Connect it again to keep meetings joining by themselves.',
  calendarNone: 'No calendar is connected yet.',
  calendarCouldNotDisconnect:
    'Gyan could not finish disconnecting that calendar. Nothing new will be scheduled. Please try again.',
  calendarNoConsent: 'Confirm the auto-join notice before Gyan can schedule a meeting for you.',
  scheduleFailed: 'Gyan could not book a notetaker for that meeting. Please try again.',
  scheduleNoLink: 'That meeting has no video link, so there is nothing for Gyan to join.',
  scheduleEnded: 'That meeting has already finished.',
  scheduleCancelled: 'That meeting has been cancelled.',
  cancelFailed: 'Gyan could not cancel that notetaker. Please try again.',
} as const;

/**
 * "Paste the whole link to a Zoom, Google Meet, Microsoft Teams, Webex or GoTo Meeting call."
 *
 * Built from the table rather than written out, so a message can never name three platforms when
 * the founder has five switched on -- which is exactly what happened to the sentence above.
 */
export function badLinkFor(platforms: MeetingPlatform[]): string {
  // No platforms is not the same thing as an unrecognised link, and must not be said as if it
  // were. See BOT_MESSAGES.noPlatformsSetUp.
  if (platforms.every((p) => !p.enabled)) return BOT_MESSAGES.noPlatformsSetUp;
  return `Gyan could not read that as a meeting link. Paste the whole link to a ${platformList(platforms)} call.`;
}

/** What to say when a platform Gyan does know about has been switched off. */
export function platformOffFor(platform: { label: string }, platforms: MeetingPlatform[]): string {
  const off = `Gyan has ${platform.label} switched off just now.`;
  // Only name the others when there ARE others. "It still joins a a video call call" is what
  // the first version of this said with an empty table.
  return platforms.some((p) => p.enabled)
    ? `${off} It still joins a ${platformList(platforms)} call.`
    : off;
}
