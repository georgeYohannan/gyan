/**
 * The one place that pretends to be the server for the browser scripts.
 *
 * Nothing here touches the real Supabase project, and no paid service (Deepgram, Claude, email) is
 * ever called. Every answer below is made up, with fake names only. That keeps these scripts free
 * to run, safe, and the same every time.
 *
 * The real end to end check, with the real AI, is the hand checklist in docs/testing/prompt-6.md.
 */
import type { Page, Route } from '@playwright/test';

/**
 * The five platform rows, borrowed rather than copied a third time.
 *
 * These scripts cannot import app code, because it needs React Native to load -- but
 * `__mocks__/platform-rows.ts` imports nothing at all, and `__tests__/meeting-links-test.ts`
 * already checks it against the seeds in the migration. So this is the one description of the
 * platforms, used by the unit tests and by the browser scripts alike.
 */
import { PLATFORM_ROWS } from '../../__mocks__/platform-rows';

export const FAKE_PLATFORMS = PLATFORM_ROWS;

/**
 * The version of the translating rules, copied from
 * supabase/functions/translate/translate.ts. These scripts cannot import app code, because it
 * needs React Native to load. __tests__/translate-claude-test.ts reads this line and fails if it
 * ever drifts from the real one.
 */
export const PROMPT_VERSION = 3;

/**
 * The two characters the database wraps a matched search word in, copied from
 * supabase/migrations/20261121150000_search_and_paging.sql and src/lib/notes-search.ts.
 * They are private-use characters, never html. __tests__/notes-search-test.ts reads all three
 * places and fails if they drift apart.
 */
export const MARK_START = '\uE000';
export const MARK_END = '\uE001';

export const FAKE_USER = { id: '11111111-1111-4111-8111-111111111111', email: 'test.a@example.com' };
export const ACCOUNT_ID = '22222222-2222-4222-8222-222222222222';
export const NOTE_ID = '33333333-3333-4333-8333-333333333333';
export const FAILED_NOTE_ID = '44444444-4444-4444-8444-444444444444';
export const TEXT_NOTE_ID = '55555555-5555-4555-8555-555555555555';
/** The made up authenticator app, so the two-factor screens have something to show. */
export const FAKE_FACTOR_ID = 'ffffffff-0000-4000-8000-00000000f1f1';

/** The one reset code these fakes accept. Every other code is refused, like the real server. */
export const FAKE_RESET_CODE = '483921';
/** A made up teammate, so the Send recap dialog has more than one person in it. */
export const TEAMMATE = { id: '66666666-6666-4666-8666-666666666666', email: 'test.b@example.com' };

type Row = Record<string, unknown>;

export type FakeData = {
  /** Rows for the notes list and the note page. */
  notes: Row[];
  segments: Row[];
  /** null means "this note has no summary yet". */
  summary: Row | null;
  actionItems: Row[];
  /** The templates this account can write with. The six built-in ones by default. */
  templates: Row[];
  /** The names somebody has given the speakers on this note. */
  speakerNames: Row[];
  /** The person's own default template. null means they have not chosen one. */
  defaultTemplateId: string | null;
  /** The follow-up draft already saved for this note, or null when there is none. */
  followUpDraft: Row | null;
  /** What Claude answers with when asked for a follow-up. */
  followUpReply: { subject: string; body: string };
  /** What the summary-template function answers with. */
  templateSections: { name: string; sections: { key: string; heading: string; guidance: string }[] };
  /** Set to make one of the new functions fail, so the screen's own error path is exercised. */
  followUpProblem?: string;
  templateProblem?: string;
  speakerProblem?: string;
  /** The people invited to the note's own meeting, read live and never stored. */
  calendarAttendees: string[];
  /**
   * The mind map already saved for this note, or null when nobody has drawn one.
   * null is the DEFAULT, because that is the state every note starts in: a map is drawn when
   * somebody asks for it, so the empty state with its button is the common case, not the rare one.
   */
  mindMap: Row | null;
  /**
   * What appears a moment after somebody presses Draw the map. The real function answers 202
   * and the tab watches the row, so this is what the row then holds.
   */
  mindMapWhenDrawn?: Row;
  /**
   * What searching by MEANING finds, whatever words are typed.
   *
   * Deliberately not worked out from the words, unlike the keyword fakes above: the whole point
   * of searching by meaning is that it finds passages holding NONE of the words you typed, so a
   * fake that matched on words would be testing the opposite of the feature. A script sets the
   * answer it expects and then checks the screen shows it.
   */
  meaningHits: Row[];
  /** Make searching by meaning answer with a problem, for example 429 or 500. */
  meaningStatus?: number;
  usage: { used: number; limit: number };
  /** Make a server function answer with a problem, for example { summarize: 402 }. */
  functionStatus?: Record<string, number>;
  /** Make the login fail, to check the error message. */
  loginFails?: boolean;
  /** Make "send me a reset code" fail, to check the too-many-tries message. */
  resetEmailFails?: boolean;
  /** Make setting the new password fail AFTER the code was accepted, to check the gate holds. */
  resetPasswordFails?: boolean;
  /** The chat about this note that is already saved. Empty means nobody has asked anything. */
  chatMessages: Row[];
  /** What the chat server function answers. One per question asked, then the last one repeats. */
  chatAnswers: ChatAnswer[];
  /** true makes the chat function say the day's questions are used up. */
  chatLimitReached?: boolean;
  /**
   * The ALL-NOTES conversation that is already saved (the Ask destination).
   *
   * It is a separate list from chatMessages because it is a separate thread in the database:
   * the one with no note on it. Empty means nobody has asked anything across their notes.
   */
  askMessages: Row[];
  /** What the chat function answers a `scope: 'all'` question. The last one repeats. */
  askAnswers: ChatAnswer[];
  /** The words inside a pasted-text note, as the private bucket would hand them back. */
  textWords: string;

  // --- prompt 22: channels, the action item hub and reminders ---
  /** What `get_channel_settings` answers: one row per kind, connected or not. */
  channels: Row[];
  /** True when this person owns the account, which is who may connect or disconnect one. */
  channelsIsOwner: boolean;
  /** Make connecting, saving or posting fail, with the server's own sentence. */
  channelError?: string;
  /** What a preview comes back with. Set `heldBack` to see the privacy version. */
  channelPreview: Row;
  /** Every to-do across every note, for the hub. */
  hubItems: Row[];
  /** The three numbers on the card at the top of Home. */
  hubCounts: Row;
  /** This person's own reminder settings. */
  reminders: Row;
  /** What the no-login unsubscribe door answers. */
  unsubscribeOk: boolean;

  // --- prompt 20: the player, highlights and share links ---
  /** The highlights already on the open note. */
  highlights: Row[];
  /** Make saving a highlight fail, with the database's own word for it. */
  highlightError?: string;
  /** The share links already made for the open note. */
  shareLinks: Row[];
  /** Whether this account allows link sharing at all, and whether this person is the owner. */
  sharingAllowed: boolean;
  sharingIsOwner: boolean;
  /** Make making a link fail, with the database's own word for it, e.g. 'sharing_off'. */
  shareError?: string;
  /**
   * What the `share-view` function answers.
   *
   * Set to a refusal to test an expired or turned-off link. The default is a live link that
   * carries the transcript, because that is the one a test usually wants to read.
   */
  shareView?: Record<string, unknown>;
  /**
   * Whether the private bucket will sign a playing address for the recording.
   *
   * False stands in for a note whose file is not there, which is what the player's "Gyan could
   * not play this recording" is for.
   */
  canSignAudio: boolean;
  /** How long the stand-in recording is, in seconds. The player reads it from the file itself. */
  audioSeconds: number;
  /** The person's preferred language, as the profiles table would hand it back. */
  preferredLanguage: string;
  /**
   * Translations that are ALREADY saved, keyed "kind:language" (for example "summary:es").
   * A translation in here appears at once and must never make the app call the server.
   */
  savedTranslations: Record<string, unknown>;
  /** What the translate server function answers, keyed "kind:language". */
  translations: Record<string, unknown>;
  /** A plain message the translate function answers with instead of a translation. */
  translateProblem?: string;

  /** Who the Send recap dialog lists. Everybody here is "on the account". */
  recapPeople: Row[];
  /** The account's saved recap settings, as get_recap_settings would hand them back. */
  recapSettings: { to_owner: boolean; to_members: boolean; auto_send: boolean };
  /** True when the fake person already has an authenticator app set up. */
  twoFactorOn: boolean;
  /** Make asking for a copy of everything fail, to check the message. */
  exportFails?: boolean;
  /** Make one recording too big to fit, so it is linked instead. */
  exportLinksFiles?: boolean;
  /** The account's privacy and security settings, as get_account_privacy hands them back. */
  privacy: { retention_days: number | null; email_summaries: boolean; inactivity_minutes: number };
  /** What has happened on the account, as list_audit_log hands it back. Fake people only. */
  auditLog: Row[];
  /** false makes this person a team member rather than the owner, so the settings lock. */
  isOwner: boolean;
  /** A plain message the recap function answers with instead of sending. */
  recapProblem?: string;
  /** The person's own name, as the profiles table would hand it back. */
  displayName: string;
  /** The plan and usage answer, exactly as get_plan_and_usage hands it back. */
  planAndUsage: Row;
  /** The plans the test-only switch may offer. */
  switchablePlans: Row[];

  // --- access codes, grants and the waitlist (prompt 22.5) ---
  /** True closes sign up: the code box appears and a code is needed to finish. */
  inviteRequired: boolean;
  /**
   * The codes the fake server accepts, and what each one does.
   *
   * A code NOT in here is refused, and so is one marked used, expired or revoked -- all with
   * the same answer, because that is the rule the real one keeps: never say which.
   */
  accessCodes: Record<string, { kind: 'access' | 'access_grant' | 'grant'; state?: 'used' | 'expired' | 'revoked'; planName?: string; months?: number }>;
  /** True makes this person a Gyan admin, so the admin screen opens. */
  isGyanAdmin: boolean;
  /** The codes the admin screen lists. */
  adminCodes: Row[];
  /** The people on the waitlist, as admin_list_waitlist hands them back. */
  adminWaitlist: Row[];
  /** The live grants the admin screen lists. */
  adminGrants: Row[];
  /**
   * The accounts waiting for a code: signed in, but born locked.
   *
   * These can exist at all because of 20270102100000_born_locked.sql. Signing up with Google
   * while the gate is on always works now; an account with no code is simply let in and locked.
   */
  adminLocked: Row[];
  /**
   * False means THIS person's account is one of those: locked, and shown the code screen in
   * front of the whole app.
   */
  amAdmitted: boolean;
  /**
   * Admin reads that answer with a server error instead of rows.
   *
   * This exists because of a real morning: `admin_list_grants` was broken, the screen used
   * `Promise.all`, and one failed read blanked all five panels -- so the founder was told there
   * were no codes and nobody waiting when there were both, and the plan buttons never drew.
   * Naming a read here makes exactly that happen on purpose.
   */
  brokenAdminReads: string[];
  /** The team, exactly as list_team hands it back. */
  team: Row;
  /** A plain message the team server function answers with instead of inviting. */
  inviteProblem?: string;
  /** What can_delete_account answers. */
  deleteCheck: Row;
  /** A plain message the account server function answers with instead of deleting. */
  deleteProblem?: string;
  /** Make the test-only plan switch be refused, to check the message. */
  switchPlanError?: string;
  /** Make removing or promoting somebody be refused. */
  teamActionError?: string;
  /** Make joining a team be refused, to check each plain reason. */
  acceptInviteError?: string;
  /** Make deleting one note be refused. */
  deleteNoteError?: string;

  /** Make one address fail, to check that one person failing does not stop the others. */
  recapFailsFor?: string[];
  /** An error message save_recap_settings answers with, for example 'not_owner'. */
  saveSettingsError?: string;

  // --- the meeting bot (prompt 14) -----------------------------------------------------------
  /**
   * Whether the Meeting link switch is on for this account.
   *
   * OFF BY DEFAULT, exactly like the real thing, so every script written before this feature
   * carries on seeing the dimmed "Coming soon" card it has always seen.
   */
  botEnabled: boolean;
  /**
   * Is signing in with Google switched on for this Supabase project?
   *
   * OFF by default, like every real project until somebody pastes a client id into the
   * dashboard -- so this is the state the app actually ships in, and the one most worth
   * having a script for.
   */
  googleOn: boolean;
  /** What the bot is called, as get_meeting_bot_settings hands it back. */
  botName: string;
  /** A plain message the bot server function answers with instead of sending a bot. */
  botProblem?: string;
  /** Which HTTP answer that refusal comes back as, so the app's own branches can be driven. */
  botProblemStatus?: number;
  /**
   * THE FAKE BOT SERVICE. The phases a bot walks through, one per time the screen asks.
   *
   * No real bot is ever sent and no real service is ever reached -- these scripts run against a
   * made-up Supabase address with every call intercepted. This is what lets a script watch a note
   * go Joining -> In waiting room -> Recording -> Ready, or fail, as a person really would.
   */
  botPhases: {
    phase: 'joining' | 'waiting' | 'joined' | 'recording' | 'processing' | 'ready' | 'failed';
    status: string;
    reason?: string;
    /** One of the eleven failure codes, for a phase of 'failed'. */
    failureCode?: string;
  }[];
  /** A plain message stop_bot answers with instead of stopping. */
  botStopProblem?: string;

  // --- more platforms (prompt 15.5) ----------------------------------------------------------
  /**
   * THE PLATFORM ROWS, exactly as public.meeting_platforms hands them over.
   *
   * Which platforms Gyan can send a bot to is a table now, not three words in code, so a script
   * can turn one off and watch the screen refuse it -- which is the promise the founder asked
   * for. These are the real seed rows out of the migration; `platformsOff` switches one off.
   */
  platforms: Row[];
  /** Keys to switch off in the table, for the "the founder turned it off" scripts. */
  platformsOff: string[];
  /** Which platform a bot note is for, so a script can land on a Webex or GoTo note. */
  botPlatform: string;

  // --- connecting a calendar (prompt 15) -----------------------------------------------------
  /**
   * The connected calendar, or null for "nothing connected yet".
   *
   * NULL BY DEFAULT, exactly like a real account, so every script written before this feature
   * sees the Integrations page as somebody who has connected nothing.
   */
  calendar: FakeCalendar | null;
  /**
   * THE FAKE CALENDAR. The meetings the Upcoming screen lists.
   *
   * NO REAL BOT IS EVER SENT AND NO REAL CALENDAR IS EVER READ -- these scripts run against a
   * made-up Supabase address with every call intercepted, and the `calendar` server function
   * never runs. This is what lets a script turn a meeting on and watch a notetaker be booked, as
   * a person really would.
   *
   * Times are written as hours from now, not as dates, so the list never goes stale.
   */
  calendarMeetings: FakeMeeting[];
  /** A plain message the calendar function answers with instead of doing the thing. */
  calendarProblem?: string;
  /** Which HTTP answer that refusal comes back as, so the app's own branches can be driven. */
  calendarProblemStatus?: number;
  /**
   * What the real server would have KEPT in the database despite refusing.
   *
   * The real `choose` writes the choice before it tries to book, so a refusal from the booking
   * itself -- being out of bot hours, say -- leaves the meeting turned on and the next sync
   * books it. A refusal from one of the checks before that writes nothing. The app shows the
   * switch differently for the two, so the fake has to be able to be either.
   *
   * Left out means nothing was kept, which is what every refusal here did before 2026-12-04.
   */
  calendarProblemChosen?: 'on' | 'off' | null;
  /** True to make reading the meeting list fail, for the error state. */
  calendarReadFails?: boolean;

  // --- recording a meeting from the browser (prompt 14.6) -------------------------------------
  /**
   * The longest one note may be, in minutes, as start_browser_recording hands it back.
   *
   * 60 is the Free plan's real number. A script that wants to watch the limit bite sets it to
   * something small rather than waiting an hour.
   */
  recordMaxMinutes?: number;
  /** A plain message start_browser_recording refuses with, such as the monthly limit. */
  recordStartError?: string;
  /** The answer record_recording_part gives: a number means "you have passed the limit". */
  recordOverLimit?: number;
  /** Makes join-recording answer "there was nothing to write up". */
  recordNoParts?: boolean;
  /** A plain message join-recording refuses with. */
  recordJoinProblem?: string;
  /**
   * How many of the first piece uploads fail before one works.
   *
   * This is what an interrupted upload looks like from the app's side: the piece is kept on the
   * computer and tried again, and the recording carries on regardless.
   */
  recordUploadFailures?: number;
  /**
   * Recordings left behind by a tab that closed, as browser_recordings hands them back. Drives
   * the "Finish it" offer on Home.
   */
  unfinishedRecordings?: {
    meeting_id: string;
    parts_uploaded: number;
    seconds_recorded: number;
    title: string;
    /** 'browser' (the default) or 'phone'. Decides which words the Finish it card uses. */
    kind?: 'browser' | 'phone';
  }[];
  /**
   * Whether this person has already confirmed the phone-recording wording (prompt 17).
   *
   * Drives whether the Record screen shows the four-line confirmation or the one-line reminder.
   * Defaults to FALSE, which is what somebody's first ever recording looks like -- the state the
   * rule "nothing records before the confirmation" is about, and so the one worth being the
   * default in tests.
   */
  phoneConsentGiven?: boolean;
  /** Makes record_consent fail, so the test can prove nothing records without a confirmation. */
  consentSaveError?: boolean;

  /**
   * The words INSIDE a note, keyed by note id, for searching (prompt 12). A note that is not in
   * here is still searchable by its title, which is why every script written before prompt 12
   * keeps working without being touched.
   */
  searchText?: Record<string, { summary?: string; transcript?: string; startMs?: number }>;
  /** Note ids that have at least one to-do still open, for the "open to-dos" filter. */
  openActions?: string[];
  /** Note ids made by SOMEBODY ELSE, so Select mode cannot tick them and delete refuses them. */
  notMine?: string[];
  /** Make searching the Home list fail, to check the message and the Retry. */
  findNotesError?: string;
};

/** One made up answer from the chat function. `ok: false` is a problem with a Retry. */
export type ChatAnswer =
  | { ok: true; answer: string; sources: Row[]; remaining: number }
  | { ok: false; message: string };

export const noteRow = (over: Row = {}): Row => ({
  id: NOTE_ID,
  title: 'Weekly team call',
  source: 'upload',
  status: 'ready',
  error_message: null,
  created_at: '2026-11-17T10:00:00Z',
  spoken_language: 'en',
  duration_seconds: 184,
  file_path: `${ACCOUNT_ID}/${NOTE_ID}/call.mp3`,
  // Read by the note page since prompt 21, for anything that asks about the ACCOUNT rather than
  // the note -- the names this workspace has given speakers before, for one.
  account_id: ACCOUNT_ID,
  ...over,
});

/** A note somebody pasted or uploaded as text. It has no transcript, only paragraphs. */
export const textNoteRow = (over: Row = {}): Row => ({
  id: TEXT_NOTE_ID,
  title: 'gyan development',
  source: 'text',
  status: 'ready',
  error_message: null,
  created_at: '2026-11-18T09:00:00Z',
  spoken_language: null,
  duration_seconds: null,
  file_path: `${ACCOUNT_ID}/${TEXT_NOTE_ID}/notes.txt`,
  account_id: ACCOUNT_ID,
  ...over,
});

/** The words inside that pasted-text note. 3 paragraphs, so passage 2 is the middle one. */
export const TEXT_NOTE_WORDS = [
  'The module ingests financial documents for a family-law matter and keeps a chain of custody.',
  'Audience: forensic accountants, family-law attorneys, paralegals and firm admins.',
  'Frontend stack: React 18, TypeScript, Vite and Tailwind.',
].join('\n\n');

export const SEGMENTS: Row[] = [
  { id: 's1', speaker_label: 'Speaker 1', start_ms: 500, end_ms: 4200, text: 'Thanks for joining. Let us start with the sign up screen.' },
  { id: 's2', speaker_label: 'Speaker 2', start_ms: 4200, end_ms: 9000, text: 'It still feels slow on my phone when I tap Sign up.' },
  { id: 's3', speaker_label: 'Speaker 1', start_ms: 65000, end_ms: 71000, text: 'Priya will send the test plan on Friday, then we ship.' },
];

/**
 * A note's mind map, drawn by the fake Claude.
 *
 * Its moments line up with SEGMENTS above on purpose: "Slow on phones" starts at 4200, which
 * is the second transcript line, so the script that taps a topic and then jumps to the
 * transcript is exercising the real arithmetic rather than a coincidence.
 */
export const MIND_MAP_TREE = {
  label: 'Weekly team call',
  start_ms: 0,
  children: [
    {
      label: 'Sign up screen',
      start_ms: 500,
      children: [
        { label: 'Slow on phones', start_ms: 4200, children: [] },
        { label: 'Ship on Friday', start_ms: 65000, children: [] },
      ],
    },
    { label: 'Testing this week', start_ms: 65000, children: [] },
  ],
};

/**
 * What a search by meaning finds for the fake note.
 *
 * The passage holds NONE of the words a script searches for ("what did we agree about cost"),
 * which is the entire point: a keyword search would return nothing here, and this is how a
 * browser script proves the two modes really are different.
 */
export const MEANING_HITS: Row[] = [
  {
    chunk_id: 'c1',
    meeting_id: NOTE_ID,
    note_title: 'Weekly team call',
    note_created_at: '2026-11-18T09:00:00.000Z',
    start_ms: 4200,
    end_ms: 9000,
    speaker_label: 'Speaker 2',
    first_segment_id: 's2',
    snippet: 'Speaker 2: It still feels slow on my phone when I tap Sign up.',
    total_count: 1,
    note_count: 1,
  },
];

/**
 * The six built-in templates, as the database really holds them. The keys and the headings are
 * copied from 20261218100000_meeting_templates.sql on purpose: a fake whose headings disagreed
 * with the real rows would let a screen pass a test and then draw the wrong words.
 */
export const TEMPLATE_GENERAL = '77777777-7777-4777-8777-777777777771';
export const TEMPLATE_SALES = '77777777-7777-4777-8777-777777777772';
export const TEMPLATE_CUSTOM = '77777777-7777-4777-8777-777777777779';

export const TEMPLATES: Row[] = [
  {
    id: TEMPLATE_GENERAL,
    key: 'general',
    name: 'General meeting',
    description: 'The everyday write-up. Use this when nothing else fits.',
    sections: [
      { key: 'key_points', heading: 'Key points', guidance: 'The things somebody who missed this would need to know.' },
      { key: 'decisions', heading: 'Decisions', guidance: 'Only what was actually settled.' },
      { key: 'open_questions', heading: 'Open questions', guidance: 'Anything left hanging.' },
    ],
    is_built_in: true,
    is_active: true,
    sort_order: 10,
  },
  {
    id: TEMPLATE_SALES,
    key: 'sales_call',
    name: 'Sales call',
    description: 'A call with a customer or a prospect.',
    sections: [
      { key: 'what_they_want', heading: 'What the customer wants', guidance: 'Their problem, in their words.' },
      { key: 'objections', heading: 'Objections and concerns', guidance: 'Every worry raised.' },
      { key: 'decisions', heading: 'Decisions', guidance: 'Anything agreed.' },
      { key: 'next_steps', heading: 'Next steps', guidance: 'Who does what, by when.' },
    ],
    is_built_in: true,
    is_active: true,
    sort_order: 20,
  },
  {
    id: '77777777-7777-4777-8777-777777777773',
    key: 'interview',
    name: 'Interview',
    description: 'A job interview.',
    sections: [
      { key: 'what_was_asked', heading: 'What was asked', guidance: 'The questions put to the candidate.' },
      { key: 'how_they_answered', heading: 'How they answered', guidance: 'The substance of each answer.' },
      { key: 'strengths', heading: 'Strengths', guidance: 'Only what the answers show.' },
      { key: 'concerns', heading: 'Concerns', guidance: 'Gaps and hesitations.' },
      { key: 'next_steps', heading: 'Next steps', guidance: 'What was promised.' },
    ],
    is_built_in: true,
    is_active: true,
    sort_order: 30,
  },
  {
    id: '77777777-7777-4777-8777-777777777774',
    key: 'standup',
    name: 'Daily standup',
    description: 'A short team check-in.',
    sections: [
      { key: 'done', heading: 'What was finished', guidance: 'Named by the person who finished it.' },
      { key: 'doing', heading: 'What is being worked on', guidance: 'Named by the person doing it.' },
      { key: 'blockers', heading: 'What is in the way', guidance: 'Anything blocking anybody.' },
    ],
    is_built_in: true,
    is_active: true,
    sort_order: 40,
  },
  {
    id: '77777777-7777-4777-8777-777777777775',
    key: 'one_on_one',
    name: 'One-on-one',
    description: 'A private catch-up between two people.',
    sections: [
      { key: 'how_things_are', heading: 'How things are going', guidance: 'Workload and progress.' },
      { key: 'concerns', heading: 'Worries and blockers', guidance: 'Anything raised as a problem.' },
      { key: 'decisions', heading: 'Decisions', guidance: 'Anything agreed between them.' },
      { key: 'next_steps', heading: 'Next steps', guidance: 'Before the next one.' },
    ],
    is_built_in: true,
    is_active: true,
    sort_order: 50,
  },
  {
    id: '77777777-7777-4777-8777-777777777776',
    key: 'kickoff',
    name: 'Project kickoff',
    description: 'The first meeting about a new piece of work.',
    sections: [
      { key: 'goal', heading: 'What we are building', guidance: 'The outcome.' },
      { key: 'scope', heading: 'In and out of scope', guidance: 'What was ruled out as well.' },
      { key: 'decisions', heading: 'Decisions', guidance: 'Anything settled.' },
      { key: 'risks', heading: 'Risks', guidance: 'Anything that could go wrong.' },
      { key: 'next_steps', heading: 'Next steps', guidance: 'Who owns what.' },
    ],
    is_built_in: true,
    is_active: true,
    sort_order: 60,
  },
];

/** The general-template summary. Its sections carry the three keys the old columns use. */
export const SUMMARY: Row = {
  language: 'en',
  template_id: TEMPLATE_GENERAL,
  summary_templates: { name: 'General meeting' },
  sections: [
    {
      key: 'key_points',
      heading: 'Key points',
      items: ['Sign up is slow on phones', 'Two people tested it this week', 'The design itself was not changed'],
    },
    { key: 'decisions', heading: 'Decisions', items: ['Ship the sign up screen on Friday', 'Keep the old screen until then'] },
    { key: 'open_questions', heading: 'Open questions', items: ['Who writes the release note?'] },
  ],
  overview:
    'The team looked at the new sign up screen. It is still slow on phones, so one more round of testing was agreed before it goes out.',
  key_points: ['Sign up is slow on phones', 'Two people tested it this week', 'The design itself was not changed'],
  decisions: ['Ship the sign up screen on Friday', 'Keep the old screen until then'],
  open_questions: ['Who writes the release note?'],
};

/**
 * THE SAME NOTE, WRITTEN UP AS A SALES CALL. Different headings and different words, which is
 * the one thing "a sales call gives a different summary from the general template" means.
 */
export const SUMMARY_SALES: Row = {
  language: 'en',
  template_id: TEMPLATE_SALES,
  summary_templates: { name: 'Sales call' },
  sections: [
    {
      key: 'what_they_want',
      heading: 'What the customer wants',
      items: ['Sign up that works on an old phone', 'A way to invite their own team'],
    },
    {
      key: 'objections',
      heading: 'Objections and concerns',
      items: ['It is too slow on a phone right now', 'They were not sure who signs off the budget'],
    },
    { key: 'decisions', heading: 'Decisions', items: ['Ship the sign up screen on Friday'] },
    { key: 'next_steps', heading: 'Next steps', items: ['Priya sends the test plan before Friday'] },
  ],
  overview:
    'The customer wants sign up to work on an older phone and asked how they would invite their own team. Speed on a phone was the main objection.',
  // Only the section carrying the `decisions` key fills an old column. The others have none,
  // which is exactly what finish_summary does.
  key_points: [],
  decisions: ['Ship the sign up screen on Friday'],
  open_questions: [],
};

/** The names somebody has given the speakers on the note. Empty unless a test sets them. */
export const SPEAKER_NAMES: Row[] = [];

/** One draft per note per person, so it has an id of its own. */
export const FOLLOW_UP_DRAFT_ID = '88888888-8888-4888-8888-888888888881';

export const ACTION_ITEMS: Row[] = [
  { id: 'a1', text: 'Send the test plan', owner_name: 'Priya', due_text: 'Friday', start_ms: 65000, done: false },
  { id: 'a2', text: 'Check sign up on an old phone', owner_name: null, due_text: null, start_ms: 4200, done: false },
  { id: 'a3', text: 'Book the review call', owner_name: 'Sam', due_text: 'next week', start_ms: 9000, done: true },
];

/**
 * Made up translations of the summary and the transcript above.
 * Real words in each of the 5 test languages, so the scripts and the screenshots show whether
 * every script draws properly and whether Arabic reads right to left.
 */
export const SUMMARY_TRANSLATIONS: Record<string, Row> = {
  es: {
    overview:
      'El equipo revisó la nueva pantalla de registro. Sigue siendo lenta en los teléfonos, así que se acordó otra ronda de pruebas antes de publicarla.',
    key_points: ['El registro es lento en los teléfonos', 'Dos personas lo probaron esta semana', 'El diseño no cambió'],
    decisions: ['Publicar la pantalla de registro el viernes', 'Mantener la pantalla antigua hasta entonces'],
    open_questions: ['¿Quién escribe la nota de lanzamiento?'],
    headings: ['Puntos clave', 'Decisiones', 'Preguntas abiertas'],
    sections: [['El registro es lento en los teléfonos', 'Dos personas lo probaron esta semana', 'El diseño no cambió'], ['Publicar la pantalla de registro el viernes', 'Mantener la pantalla antigua hasta entonces'], ['¿Quién escribe la nota de lanzamiento?']],
    action_items: [
      { text: 'Enviar el plan de pruebas', due: 'viernes' },
      { text: 'Probar el registro en un teléfono antiguo', due: null },
      { text: 'Reservar la llamada de revisión', due: 'la próxima semana' },
    ],
  },
  fr: {
    overview:
      "L'équipe a examiné le nouvel écran d'inscription. Il est encore lent sur les téléphones, donc un dernier test a été décidé avant la mise en ligne.",
    key_points: ["L'inscription est lente sur les téléphones", "Deux personnes l'ont testée cette semaine", "Le design n'a pas changé"],
    decisions: ["Publier l'écran d'inscription vendredi", "Garder l'ancien écran jusque-là"],
    open_questions: ['Qui rédige la note de version ?'],
    headings: ['Points clés', 'Décisions', 'Questions ouvertes'],
    sections: [["L'inscription est lente sur les téléphones", "Deux personnes l'ont testée cette semaine", "Le design n'a pas changé"], ["Publier l'écran d'inscription vendredi", "Garder l'ancien écran jusque-là"], ['Qui rédige la note de version ?']],
    action_items: [
      { text: 'Envoyer le plan de test', due: 'vendredi' },
      { text: "Tester l'inscription sur un vieux téléphone", due: null },
      { text: "Réserver l'appel de revue", due: 'la semaine prochaine' },
    ],
  },
  hi: {
    overview:
      'टीम ने नई साइन अप स्क्रीन देखी। यह फ़ोन पर अभी भी धीमी है, इसलिए इसे जारी करने से पहले एक और दौर की जाँच तय हुई।',
    key_points: ['फ़ोन पर साइन अप धीमा है', 'इस हफ़्ते दो लोगों ने इसे जाँचा', 'डिज़ाइन में कोई बदलाव नहीं हुआ'],
    decisions: ['साइन अप स्क्रीन शुक्रवार को जारी करें', 'तब तक पुरानी स्क्रीन रखें'],
    open_questions: ['रिलीज़ नोट कौन लिखेगा?'],
    headings: ['मुख्य बातें', 'निर्णय', 'खुले प्रश्न'],
    sections: [['फ़ोन पर साइन अप धीमा है', 'इस हफ़्ते दो लोगों ने इसे जाँचा', 'डिज़ाइन में कोई बदलाव नहीं हुआ'], ['साइन अप स्क्रीन शुक्रवार को जारी करें', 'तब तक पुरानी स्क्रीन रखें'], ['रिलीज़ नोट कौन लिखेगा?']],
    action_items: [
      { text: 'जाँच की योजना भेजें', due: 'शुक्रवार' },
      { text: 'पुराने फ़ोन पर साइन अप जाँचें', due: null },
      { text: 'समीक्षा कॉल तय करें', due: 'अगले हफ़्ते' },
    ],
  },
  ar: {
    overview:
      'راجع الفريق شاشة التسجيل الجديدة. لا تزال بطيئة على الهواتف، لذلك تم الاتفاق على جولة اختبار أخرى قبل نشرها.',
    key_points: ['التسجيل بطيء على الهواتف', 'اختبرها شخصان هذا الأسبوع', 'لم يتغير التصميم نفسه'],
    decisions: ['نشر شاشة التسجيل يوم الجمعة', 'الإبقاء على الشاشة القديمة حتى ذلك الحين'],
    open_questions: ['من يكتب ملاحظة الإصدار؟'],
    headings: ['النقاط الرئيسية', 'القرارات', 'الأسئلة المفتوحة'],
    sections: [['التسجيل بطيء على الهواتف', 'اختبرها شخصان هذا الأسبوع', 'لم يتغير التصميم نفسه'], ['نشر شاشة التسجيل يوم الجمعة', 'الإبقاء على الشاشة القديمة حتى ذلك الحين'], ['من يكتب ملاحظة الإصدار؟']],
    action_items: [
      { text: 'إرسال خطة الاختبار', due: 'الجمعة' },
      { text: 'اختبار التسجيل على هاتف قديم', due: null },
      { text: 'تحديد موعد مكالمة المراجعة', due: 'الأسبوع القادم' },
    ],
  },
  ja: {
    overview:
      'チームは新しいサインアップ画面を確認しました。スマートフォンではまだ遅いため、公開前にもう一度テストを行うことで合意しました。',
    key_points: ['スマートフォンでのサインアップが遅い', '今週2人がテストした', 'デザイン自体は変更していない'],
    decisions: ['金曜日にサインアップ画面を公開する', 'それまでは古い画面を残す'],
    open_questions: ['リリースノートは誰が書きますか?'],
    headings: ['要点', '決定事項', '未解決の質問'],
    sections: [['スマートフォンでのサインアップが遅い', '今週2人がテストした', 'デザイン自体は変更していない'], ['金曜日にサインアップ画面を公開する', 'それまでは古い画面を残す'], ['リリースノートは誰が書きますか?']],
    action_items: [
      { text: 'テスト計画を送る', due: '金曜日' },
      { text: '古いスマートフォンでサインアップを確認する', due: null },
      { text: 'レビュー通話を予約する', due: '来週' },
    ],
  },
};

export const TRANSCRIPT_TRANSLATIONS: Record<string, Row> = {
  es: {
    lines: [
      'Gracias por venir. Empecemos con la pantalla de registro.',
      'Todavía me parece lenta en el teléfono cuando toco Registrarse.',
      'Priya enviará el plan de pruebas el viernes, y luego publicamos.',
    ],
  },
  ar: {
    lines: [
      'شكرا لانضمامكم. لنبدأ بشاشة التسجيل.',
      'لا تزال تبدو بطيئة على هاتفي عندما أضغط على التسجيل.',
      'سترسل بريا خطة الاختبار يوم الجمعة، ثم ننشر.',
    ],
  },
  ja: {
    lines: [
      'ご参加ありがとうございます。サインアップ画面から始めましょう。',
      'サインアップを押すと、私の端末ではまだ遅く感じます。',
      'プリヤが金曜日にテスト計画を送り、それから公開します。',
    ],
  },
  hi: {
    lines: [
      'आने के लिए धन्यवाद। साइन अप स्क्रीन से शुरू करें।',
      'जब मैं साइन अप दबाता हूँ तो मेरे फ़ोन पर यह अभी भी धीमा लगता है।',
      'प्रिया शुक्रवार को जाँच की योजना भेजेंगी, फिर हम जारी करेंगे।',
    ],
  },
  fr: {
    lines: [
      "Merci d'être venus. Commençons par l'écran d'inscription.",
      "Je le trouve encore lent sur mon téléphone quand j'appuie sur S'inscrire.",
      'Priya enverra le plan de test vendredi, puis nous publions.',
    ],
  },
};

/** Both kinds together, keyed the way the fake server looks them up. */
/** A follow-up email draft, translated. Made-up Spanish, not real. */
export const FOLLOW_UP_TRANSLATIONS: Record<string, Row> = {
  es: {
    subject: 'Pantalla de registro: dónde quedamos',
    body: 'Hola a todos,\n\nGracias por la llamada. Esto es lo que acordamos.',
  },
};

export const ALL_TRANSLATIONS: Record<string, unknown> = {
  ...Object.fromEntries(Object.entries(SUMMARY_TRANSLATIONS).map(([code, row]) => [`summary:${code}`, row])),
  ...Object.fromEntries(Object.entries(TRANSCRIPT_TRANSLATIONS).map(([code, row]) => [`transcript:${code}`, row])),
  ...Object.fromEntries(Object.entries(FOLLOW_UP_TRANSLATIONS).map(([code, row]) => [`follow_up:${code}`, row])),
};

/** The passage numbers point at the SEGMENTS above: [3] is the third line, at 1:05. */
export const CHAT_SOURCES: Row[] = [{ n: 3, segment_id: 's3', start_ms: 65000, speaker_label: 'Speaker 1' }];

export const CHAT_ANSWER = 'You agreed to ship the sign up screen on Friday, and Priya will send the test plan first [3].';

export const CHAT_NOT_FOUND =
  'I could not find that in your notes. Try asking what was decided about the sign up screen.';

/**
 * An ASK answer: one that read more than one note, so each passage number says WHICH note.
 * [2] is the third line of the note being viewed; [5] is a line of a second, older note.
 */
export const ASK_SOURCES: Row[] = [
  { n: 2, segment_id: 's3', start_ms: 65000, speaker_label: 'Speaker 1', meeting_id: NOTE_ID, note_title: 'Weekly team call' },
  { n: 5, segment_id: 's1', start_ms: 500, speaker_label: 'Speaker 1', meeting_id: 'note-older', note_title: 'Pricing chat' },
];

export const ASK_ANSWER =
  'In Weekly team call you promised to ship the sign up screen on Friday [2]. In Pricing chat you agreed to send the new numbers [5].';

/** A chat that is already saved, used to check it is still there after a refresh. */
export const CHAT_MESSAGES: Row[] = [
  { id: 'cm1', role: 'user', content: 'What were the decisions?', sources: [], created_at: '2026-11-18T10:00:00Z' },
  { id: 'cm2', role: 'assistant', content: CHAT_ANSWER, sources: CHAT_SOURCES, created_at: '2026-11-18T10:00:06Z' },
];

/** An all-notes conversation that is already saved. */
export const ASK_MESSAGES: Row[] = [
  { id: 'am1', role: 'user', content: 'What did I promise to do?', sources: [], created_at: '2026-11-20T09:00:00Z' },
  { id: 'am2', role: 'assistant', content: ASK_ANSWER, sources: ASK_SOURCES, created_at: '2026-11-20T09:00:07Z' },
];

/** Everybody on the fake account. The owner is the person who logs in. */
export const RECAP_PEOPLE: Row[] = [
  {
    user_id: FAKE_USER.id,
    email: FAKE_USER.email,
    name: 'Test Person A',
    role: 'owner',
    language: 'en',
    default_on: true,
    is_you: true,
  },
  {
    user_id: TEAMMATE.id,
    email: TEAMMATE.email,
    name: 'Test Person B',
    role: 'member',
    language: 'hi',
    default_on: false,
    is_you: false,
  },
];

/**
 * A Free plan the way get_plan_and_usage hands it back. Every number is in the answer, so the
 * scripts prove the screen reads them rather than writing its own.
 */
/** The note a bot makes, in the scripts that send one. */
export const BOT_NOTE_ID = '77777777-7777-4777-8777-777777777777';

export const PLAN_FREE: Row = {
  account_id: ACCOUNT_ID,
  is_owner: true,
  plan_name: 'Free',
  plan_description: 'For one person getting started.',
  plan_features: [
    '{meetings_per_month} meetings a month',
    '{chat_messages_per_day} chat questions a day',
    'Transcripts with speakers, summaries and action items',
    '{seats_included} seat',
  ],
  is_test_plan: false,
  meetings_per_month: 5,
  chat_messages_per_day: 20,
  seats_included: 1,
  // 60, because that is what the DATABASE says. `20261125120000_meeting_bot.sql` sets the Free
  // plan to 60 minutes, and this fixture said null -- which quietly meant "no limit" in every
  // browser script and in every help picture. It went unnoticed until prompt 17 put the plan's
  // own number on the Record screen and the picture came back without it. A fake that is more
  // generous than the real thing is a fake that hides a message somebody will really see.
  max_meeting_minutes: 60,
  meetings_used: 2,
  chat_messages_used: 4,
  chat_messages_left: 16,
  seats_used: 1,
  members_count: 1,
  invites_pending: 0,
  // Free gets no bot hours. That is what stops a bot on the free plan, with no code change.
  bot_hours_per_month: 0,
  bot_hours_used: 0,
};

/**
 * The SAME Free plan, but with a live Pro grant on it (prompt 22.5).
 *
 * Note what this proves and what it does not. Every plan number here is Pro's, because the real
 * get_plan_and_usage answers with the plan that is IN FORCE -- the better of the account's own
 * plan and a live grant -- rather than with the account's row and a note beside it. A fixture
 * that answered Free's numbers with a Pro grant attached would be testing a screen the database
 * can never produce.
 */
export const PLAN_GRANTED: Row = {
  ...PLAN_FREE,
  plan_name: 'Pro',
  plan_description: 'Stand-in numbers, for trying out the Plan screen.',
  meetings_per_month: 50,
  chat_messages_per_day: 200,
  seats_included: 5,
  max_meeting_minutes: 180,
  bot_hours_per_month: 10,
  grant_plan_name: 'Pro',
  grant_ends_at: '2027-03-31T00:00:00Z',
  grant_days_left: 90,
};

/** The same again, inside the last week, which is the state that takes the attention colour. */
export const PLAN_GRANT_ENDING: Row = {
  ...PLAN_GRANTED,
  grant_ends_at: '2027-01-03T00:00:00Z',
  grant_days_left: 3,
};

/** Codes for the admin screen. Invented, and none of them works anywhere. */
export const ADMIN_CODES: Row[] = [
  {
    id: 'c0000000-0000-4000-8000-000000000001',
    code: 'GYAN-7QX4M2KP9D',
    kind: 'access',
    plan_name: null,
    grant_months: null,
    max_uses: 10,
    uses_used: 3,
    expires_at: '2027-06-30T00:00:00Z',
    revoked_at: null,
    created_at: '2026-12-20T10:00:00Z',
    note: 'February testers',
    used_by: [{ email: 'ada@example.com', at: '2026-12-21T10:00:00Z' }],
  },
  {
    id: 'c0000000-0000-4000-8000-000000000002',
    code: 'GYAN-4HRT8LW2VB',
    kind: 'access_grant',
    plan_name: 'Pro',
    grant_months: 3,
    max_uses: 1,
    uses_used: 0,
    expires_at: null,
    revoked_at: null,
    created_at: '2026-12-22T10:00:00Z',
    note: 'App Store review',
    used_by: [],
  },
  {
    id: 'c0000000-0000-4000-8000-000000000003',
    code: 'GYAN-2KDP6SNW7E',
    kind: 'access',
    plan_name: null,
    grant_months: null,
    max_uses: 5,
    uses_used: 0,
    expires_at: '2026-12-01T00:00:00Z',
    revoked_at: '2026-12-02T09:00:00Z',
    created_at: '2026-11-25T10:00:00Z',
    note: null,
    used_by: [],
  },
];

export const ADMIN_WAITLIST: Row[] = [
  {
    id: 'w0000000-0000-4000-8000-000000000001',
    email: 'ada@example.com',
    reason: 'I run a weekly sync with eight people and never write it up.',
    created_at: '2026-12-27T10:00:00Z',
    invited_at: null,
    invited_code: null,
  },
  {
    id: 'w0000000-0000-4000-8000-000000000002',
    email: 'grace@example.com',
    reason: 'Client discovery calls, I want the action items.',
    created_at: '2026-12-29T10:00:00Z',
    invited_at: null,
    invited_code: null,
  },
];

/**
 * Accounts that exist and cannot be used: signed in with Google while Gyan was invite-only, and
 * no code spent on them. See 20270102100000_born_locked.sql.
 */
export const ADMIN_LOCKED: Row[] = [
  {
    account_id: 'l0000000-0000-4000-8000-000000000001',
    owner_email: 'ada.okafor@example.com',
    display_name: 'Ada Okafor',
    created_at: '2026-12-28T09:00:00Z',
  },
  {
    // No name: Google does not always hand one back.
    account_id: 'l0000000-0000-4000-8000-000000000002',
    owner_email: 'tomas.reyes.consulting@example.com',
    display_name: null,
    // Deliberately not today's date: "Waiting" is counted against the real clock, and a fixture
    // timed a few hours into the future reads as a negative age and renders nothing at all.
    created_at: '2026-12-31T06:00:00Z',
  },
];

export const ADMIN_GRANTS: Row[] = [
  {
    id: 'g0000000-0000-4000-8000-000000000001',
    account_id: '11111111-1111-4111-8111-111111111111',
    owner_email: 'grace@example.com',
    plan_name: 'Pro',
    starts_at: '2026-12-01T00:00:00Z',
    ends_at: '2027-01-03T00:00:00Z',
    days_left: 3,
    from_code: 'GYAN-4HRT8LW2VB',
  },
  {
    id: 'g0000000-0000-4000-8000-000000000002',
    account_id: '22222222-2222-4222-8222-222222222222',
    owner_email: 'alan@example.com',
    plan_name: 'Pro',
    starts_at: '2026-12-15T00:00:00Z',
    ends_at: '2027-03-15T00:00:00Z',
    days_left: 74,
    from_code: null,
  },
];

/** The stand-in Pro plan, with the bigger numbers the switch is there to show off. */
export const PLAN_PRO: Row = {
  ...PLAN_FREE,
  plan_name: 'Pro',
  plan_description: 'STAND-IN NUMBERS, for trying out the Plan screen. Not a real plan and not for sale.',
  is_test_plan: true,
  meetings_per_month: 50,
  chat_messages_per_day: 200,
  seats_included: 5,
  max_meeting_minutes: 180,
  plan_features: [
    '{meetings_per_month} meetings a month',
    '{chat_messages_per_day} chat questions a day',
    'Up to {seats_included} people on the account',
    'Notes up to {max_meeting_minutes} minutes long',
    '{bot_hours_per_month} hours of meeting bot a month',
  ],
  bot_hours_per_month: 10,
  bot_hours_used: 3.2,
};

/** A team of three, all made up. */
export const TEAM: Row = {
  account_id: ACCOUNT_ID,
  is_owner: true,
  seats_included: 5,
  seats_used: 3,
  members: [
    { user_id: FAKE_USER.id, email: FAKE_USER.email, name: 'Sam Carter', role: 'owner', is_you: true },
    { user_id: TEAMMATE.id, email: TEAMMATE.email, name: 'Ada Blake', role: 'member', is_you: false },
  ],
  pending_invites: [
    { id: 'invite-1', email: 'test.c@example.com', created_at: '2026-11-18T09:00:00.000Z' },
  ],
};

export const DELETE_CHECK: Row = {
  account_id: ACCOUNT_ID,
  is_owner: true,
  can_delete: true,
  reason: null,
  what_goes:
    'Everything you made goes: your login, your name, all 1 of your notes, their transcripts, summaries, to-dos, chats, and the files you uploaded. This cannot be undone.',
  note_count: 1,
  other_member_count: 0,
  pending_invite_count: 0,
};

/** A connected calendar, in the shape get_my_calendar and the calendar function hand back. */
export type FakeCalendar = {
  id: string;
  provider: 'google' | 'microsoft';
  connected_email: string;
  status: 'connecting' | 'connected' | 'disconnected';
  rule: 'chosen' | 'organizer' | 'any_link';
  skip_words: string[];
  skip_without_outside_guests: boolean;
  has_consent: boolean;
};

/** One meeting the fake calendar knows about. `inHours` keeps the list from going stale. */
export type FakeMeeting = {
  id: string;
  title: string;
  /** How many hours from now it starts. Turned into a real time when the list is asked for. */
  inHours: number;
  platform: 'meet' | 'teams' | 'zoom';
  attendees: { email: string; name: string | null }[];
  mine: boolean;
  scheduled?: boolean;
  noteId?: string | null;
  phase?: string | null;
  chosen?: 'on' | 'off' | null;
};

export const CALENDAR_ID = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';

export const FAKE_CALENDAR: FakeCalendar = {
  id: CALENDAR_ID,
  provider: 'google',
  connected_email: 'sam.carter@example.com',
  status: 'connected',
  rule: 'chosen',
  skip_words: [],
  skip_without_outside_guests: false,
  has_consent: false,
};

/**
 * Three meetings, chosen to cover the three things a row can say.
 *
 * All fake, all made up, and that is a rule rather than a convenience: the screenshots in
 * docs/help/images are taken from these scripts and go into the help panel, where a real
 * customer's meeting title would be a real leak.
 */
export const FAKE_MEETINGS: FakeMeeting[] = [
  {
    id: 'event-standup',
    title: 'Monday stand-up',
    inHours: 2,
    platform: 'meet',
    attendees: [
      { email: 'sam.carter@example.com', name: 'Sam Carter' },
      { email: 'dev@example.com', name: 'Dev Patel' },
    ],
    mine: true,
  },
  {
    id: 'event-acme',
    title: 'Acme kick-off',
    inHours: 26,
    platform: 'teams',
    attendees: [
      { email: 'sam.carter@example.com', name: 'Sam Carter' },
      { email: 'jo@acme.test', name: 'Jo Rivera' },
      { email: 'lee@acme.test', name: null },
    ],
    mine: false,
  },
  {
    id: 'event-review',
    title: 'Quarter review',
    inHours: 74,
    platform: 'zoom',
    attendees: [
      { email: 'sam.carter@example.com', name: 'Sam Carter' },
      { email: 'finance@example.com', name: 'Ada Okoro' },
    ],
    mine: true,
  },
];

/**
 * Why one meeting will or will not be recorded, in the same plain words the real server works
 * out with `wantsBot`. Mirrored here rather than imported, because the real one lives in a Deno
 * file the browser scripts never load -- the same reason this file mirrors the bot's phases.
 */
function whyFor(m: FakeMeeting, calendar: FakeCalendar): string {
  if (m.chosen === 'off') return 'you turned this meeting off';
  if (m.chosen === 'on' || m.scheduled) return 'you turned this meeting on';
  const title = m.title.toLowerCase();
  const hit = calendar.skip_words.find((w) => w.trim() !== '' && title.includes(w.trim().toLowerCase()));
  if (calendar.rule === 'chosen') return 'you have not turned this meeting on';
  if (calendar.rule === 'organizer' && !m.mine) return 'somebody else organised it';
  if (hit) return `the title contains \u201c${hit}\u201d`;
  const domain = calendar.connected_email.split('@')[1];
  const outside = m.attendees.some((a) => a.email.split('@')[1] !== domain);
  if (calendar.skip_without_outside_guests && !outside) {
    return 'nobody outside your own organisation is invited';
  }
  return 'your auto-join rule covers it';
}

/**
 * A made-up share code of the shape `create_share_link` really makes: 64 hex characters.
 *
 * CALLED A CODE AND NOT A TOKEN ON PURPOSE. `scripts/scan-secrets.js` reads any name ending in
 * TOKEN with a long random-looking value as a key about to be committed, and it stopped this
 * very commit. The founder chose renaming over switching the scanner off for this file
 * (2026-12-16): the check stays exactly as strict everywhere, and "code" is what this is --
 * the code in a share link's address.
 */
export const SHARE_CODE = 'ab12cd34'.repeat(8);
export const SHARE_LINK_ID = '77777777-0000-4000-8000-00000000s101'.replace('s1', 'a1');

/**
 * A REAL, PLAYABLE RECORDING, built here rather than kept as a file in the repo.
 *
 * The player has to load something a browser will really decode, or every test of it proves
 * only that a button can be pressed. Silence at 4 kHz, 8-bit, mono: Chromium decodes it, it
 * reports a true duration, and two minutes of it is under half a megabyte, built in a
 * millisecond and never committed.
 */
export function silentWav(seconds: number): Buffer {
  const rate = 4000;
  const samples = rate * seconds;
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + samples, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16); // the size of this block
  header.writeUInt16LE(1, 20); // plain PCM
  header.writeUInt16LE(1, 22); // one channel
  header.writeUInt32LE(rate, 24);
  header.writeUInt32LE(rate, 28); // bytes a second
  header.writeUInt16LE(1, 32); // bytes per sample
  header.writeUInt16LE(8, 34); // bits per sample
  header.write('data', 36);
  header.writeUInt32LE(samples, 40);
  // 128 is the middle of an 8-bit sample, which is silence rather than a click.
  return Buffer.concat([header, Buffer.alloc(samples, 128)]);
}

// ---------------------------------------------------------------------------
// Prompt 22: Slack and Teams, the action item hub, reminders.
//
// THERE IS NO FAKE SLACK SERVER AND NO FAKE MICROSOFT SERVER, and there does not need to be.
// Gyan's own server is the only thing that ever talks to either, so what these scripts drive is
// Gyan's server function -- faked here like every other one. Nothing in a browser script can
// reach hooks.slack.com or logic.azure.com, which is the honest reason no real channel can be
// posted to by accident.
// ---------------------------------------------------------------------------

/** Neither connected. The state a new account is in. */
export const CHANNELS_NONE: Row[] = [
  { is_owner: true, kind: 'slack', connected: false, posting_to: null, auto_post: false, connected_at: null },
  { is_owner: true, kind: 'teams', connected: false, posting_to: null, auto_post: false, connected_at: null },
];

/** Slack connected to #general, Teams not. */
export const CHANNELS_SLACK: Row[] = [
  { is_owner: true, kind: 'slack', connected: true, posting_to: '#general', auto_post: false, connected_at: '2026-12-20T10:00:00Z' },
  { is_owner: true, kind: 'teams', connected: false, posting_to: null, auto_post: false, connected_at: null },
];

/** Both connected, so the post sheet has a real choice to offer. */
export const CHANNELS_BOTH: Row[] = [
  { is_owner: true, kind: 'slack', connected: true, posting_to: '#general', auto_post: false, connected_at: '2026-12-20T10:00:00Z' },
  { is_owner: true, kind: 'teams', connected: true, posting_to: 'Sales channel', auto_post: false, connected_at: '2026-12-20T10:00:00Z' },
];

/** What a preview comes back with when the workspace allows summaries in posts. */
export const CHANNEL_PREVIEW: Row = {
  title: 'Weekly team check-in',
  when: 'Sun 15 Nov',
  howLong: '48 min',
  overview:
    'The team went through the new sign up screen. It is still slow on phones, so another round of testing was agreed before it ships.',
  actionItems: [
    { text: 'Send the test plan', owner: 'Priya Shah', due: 'Friday' },
    { text: 'Check sign up on an old phone' },
  ],
  noteUrl: 'https://gyan.expo.app/note/11111111-1111-4111-8111-111111111111',
  heldBack: false,
};

/** The same note with the privacy setting on: a title, a date and a link, and nothing said. */
export const CHANNEL_PREVIEW_HELD: Row = {
  title: 'Weekly team check-in',
  when: 'Sun 15 Nov',
  howLong: '48 min',
  noteUrl: 'https://gyan.expo.app/note/11111111-1111-4111-8111-111111111111',
  heldBack: true,
};

/**
 * To-dos from three different notes, which is the whole point of the hub.
 *
 * One overdue, one due later, one with nobody picked and no date, one already done -- so every
 * pill has something to show and every row state is drawn at least once.
 */
export const HUB_ITEMS: Row[] = [
  {
    id: 'h1', meeting_id: NOTE_ID, note_title: 'Weekly team check-in',
    item_text: 'Send the test plan', owner_user_id: FAKE_USER.id, owner_display_name: 'Sam Carter',
    owner_name: 'Priya', due_date: '2026-12-18', due_text: 'Friday', start_ms: 65000,
    done: false, edited: true, total: 4,
  },
  {
    id: 'h2', meeting_id: TEXT_NOTE_ID, note_title: 'Customer call: Northwind',
    item_text: 'Confirm the data clause', owner_user_id: FAKE_USER.id, owner_display_name: 'Sam Carter',
    owner_name: null, due_date: '2027-01-08', due_text: null, start_ms: 4200,
    done: false, edited: false, total: 4,
  },
  {
    id: 'h3', meeting_id: NOTE_ID, note_title: 'Weekly team check-in',
    item_text: 'Ask finance about the annual terms', owner_user_id: null, owner_display_name: null,
    owner_name: null, due_date: null, due_text: null, start_ms: 9000,
    done: false, edited: false, total: 4,
  },
  {
    id: 'h4', meeting_id: TEXT_NOTE_ID, note_title: 'Customer call: Northwind',
    item_text: 'Book the review call', owner_user_id: FAKE_USER.id, owner_display_name: 'Sam Carter',
    owner_name: 'Sam', due_date: '2026-12-10', due_text: 'next week', start_ms: 12000,
    done: true, edited: false, total: 4,
  },
];

/** Both reminders off, which is how every account starts. */
export const REMINDERS_OFF: Row = {
  reminder_due_soon: false,
  reminder_weekly: false,
  reminder_hour: 8,
  reminder_zone: 'UTC',
};

export const DEFAULTS: FakeData = {
  notes: [noteRow()],
  segments: SEGMENTS,
  summary: SUMMARY,
  actionItems: ACTION_ITEMS,
  templates: TEMPLATES,
  speakerNames: SPEAKER_NAMES,
  defaultTemplateId: null,
  calendarAttendees: [],
  followUpDraft: null,
  followUpReply: {
    subject: 'Sign up screen: where we got to',
    body:
      'Hi all,\n\nThanks for the call. Here is what we agreed.\n\n' +
      '- We are shipping the sign up screen on Friday.\n' +
      '- The old screen stays available until then.\n\n' +
      'To do:\n- Priya: send the test plan (Friday)\n- Check sign up on an old phone\n\n' +
      'Tell me if I have any of that wrong.',
  },
  templateSections: {
    name: 'Client check-in',
    sections: [
      { key: 's1', heading: 'What the client asked for', guidance: 'In their own words.' },
      { key: 's2', heading: 'What we promised', guidance: 'Only what was actually said.' },
      { key: 's3', heading: 'Could not answer', guidance: 'Anything we had to take away.' },
    ],
  },
  mindMap: null,
  meaningHits: MEANING_HITS,
  usage: { used: 2, limit: 5 },
  chatMessages: [],
  chatAnswers: [{ ok: true, answer: CHAT_ANSWER, sources: CHAT_SOURCES, remaining: 19 }],
  askMessages: [],
  askAnswers: [{ ok: true, answer: ASK_ANSWER, sources: ASK_SOURCES, remaining: 18 }],
  textWords: TEXT_NOTE_WORDS,
  highlights: [],
  shareLinks: [],
  channels: CHANNELS_NONE,
  channelsIsOwner: true,
  channelPreview: CHANNEL_PREVIEW,
  hubItems: HUB_ITEMS,
  hubCounts: { open_count: 3, overdue_count: 1, mine_count: 2 },
  reminders: REMINDERS_OFF,
  unsubscribeOk: true,
  sharingAllowed: true,
  sharingIsOwner: true,
  canSignAudio: true,
  audioSeconds: 120,
  preferredLanguage: 'en',
  savedTranslations: {},
  translations: ALL_TRANSLATIONS,
  recapPeople: RECAP_PEOPLE,
  recapSettings: { to_owner: true, to_members: false, auto_send: false },
  twoFactorOn: false,
  // The meeting bot is OFF, like every real account until somebody turns it on by hand.
  botEnabled: false,
  // And so is Google, for the same reason.
  googleOn: false,
  botName: 'gyan Notetaker (Sam Carter)',
  // All five platforms on, as the migration seeds them. A script turns one off by name.
  platforms: FAKE_PLATFORMS,
  platformsOff: [],
  botPlatform: 'meet',
  // Nothing connected, like every real account until somebody connects something.
  calendar: null,
  calendarMeetings: FAKE_MEETINGS,
  // One phase per time the screen asks, so a script can watch a bot go through a whole call.
  botPhases: [
    { phase: 'joining', status: 'joining' },
    { phase: 'waiting', status: 'waiting' },
    // IN the call, not recording yet. In the default walk since 2026-12-09, because it is in the
    // real one: a bot is let in, and then there is a moment before recording starts. Leaving it
    // out of the default is how a whole phase went untested while a real bot sat in a real call.
    { phase: 'joined', status: 'joined' },
    { phase: 'recording', status: 'recording' },
    // The call has ended and the service is handing the audio over. Its own status since
    // 2026-11-30; it used to be shown as Recording, on a call that had already finished.
    { phase: 'processing', status: 'processing' },
    { phase: 'ready', status: 'ready' },
  ],
  // Recording from the browser: the Free plan's real length limit, nothing left unfinished, and
  // every upload working. A script turns each of those around one at a time.
  recordMaxMinutes: 60,
  unfinishedRecordings: [],
  phoneConsentGiven: false,
  // Keep notes for ever, summaries allowed in email, and the 30 minutes the founder chose.
  privacy: { retention_days: null, email_summaries: true, inactivity_minutes: 30 },
  // A believable few days of activity, all made up. Newest first, as the database returns it.
  auditLog: [
    {
      id: 7,
      action: 'sign_in',
      actor_user_id: FAKE_USER.id,
      actor_name: 'Sam Carter',
      target_type: null,
      meeting_id: null,
      meeting_title: null,
      detail: {},
      created_at: '2026-11-20T09:05:00Z',
    },
    {
      id: 6,
      action: 'note_share',
      actor_user_id: FAKE_USER.id,
      actor_name: 'Sam Carter',
      target_type: 'meeting',
      meeting_id: NOTE_ID,
      meeting_title: 'Weekly team call',
      detail: {},
      created_at: '2026-11-20T08:40:00Z',
    },
    {
      id: 5,
      action: 'settings_change',
      actor_user_id: FAKE_USER.id,
      actor_name: 'Sam Carter',
      target_type: 'account_privacy',
      meeting_id: null,
      meeting_title: null,
      detail: { setting: 'retention_days', from: null, to: 365 },
      created_at: '2026-11-19T16:20:00Z',
    },
    {
      id: 4,
      action: 'note_delete',
      actor_user_id: TEAMMATE.id,
      actor_name: 'Priya Raman',
      target_type: 'meeting',
      meeting_id: null,
      meeting_title: 'Pricing workshop',
      detail: {},
      created_at: '2026-11-18T11:02:00Z',
    },
    {
      id: 3,
      action: 'two_factor_on',
      actor_user_id: TEAMMATE.id,
      actor_name: 'Priya Raman',
      target_type: null,
      meeting_id: null,
      meeting_title: null,
      detail: {},
      created_at: '2026-11-17T14:30:00Z',
    },
  ],
  isOwner: true,
  displayName: 'Sam Carter',
  planAndUsage: PLAN_FREE,
  // `id` and `rank` arrived with prompt 22.5. The admin screen needs the id to say which plan a
  // grant is for, and `rank` is how private.entitlement decides which of two plans is better.
  // A fixture missing a column the real table has is a fake that hides a screen from its test.
  switchablePlans: [
    { id: 'plan-free', name: 'Free', is_test: false, is_active: true, meetings_per_month: 5, rank: 0 },
    { id: 'plan-pro', name: 'Pro', is_test: true, is_active: true, meetings_per_month: 50, rank: 10 },
    { id: 'plan-team', name: 'Team', is_test: true, is_active: true, meetings_per_month: 200, rank: 20 },
  ],
  team: TEAM,
  deleteCheck: DELETE_CHECK,

  // Sign up is OPEN by default, which is how the switch ships. Every script that wants the
  // closed door asks for it, so the other four hundred keep testing the ordinary front door.
  inviteRequired: false,
  accessCodes: {
    'GYAN-GOODCODE11': { kind: 'access' },
    'GYAN-PROGRANT22': { kind: 'access_grant', planName: 'Pro', months: 3 },
    'GYAN-USEDCODE33': { kind: 'access', state: 'used' },
    'GYAN-GONECODE44': { kind: 'access', state: 'expired' },
    'GYAN-DEADCODE55': { kind: 'access', state: 'revoked' },
    'GYAN-UPGRADE666': { kind: 'grant', planName: 'Pro', months: 3 },
  },
  isGyanAdmin: false,
  adminCodes: ADMIN_CODES,
  adminWaitlist: ADMIN_WAITLIST,
  adminGrants: ADMIN_GRANTS,
  adminLocked: ADMIN_LOCKED,
  // Admitted by default, because almost every script in the suite is about something else and
  // a gate in front of the whole app would stop all of them.
  amAdmitted: true,
  brokenAdminReads: [],
};

/** Everything the scripts can ask about after the fact: which calls the app made. */
export type Recorder = {
  functionCalls: { name: string; body: unknown }[];
  updates: { table: string; body: unknown }[];
  uploads: string[];
  /** Files the app asked storage to remove. One entry per call, each holding its paths. */
  storageRemovals: string[][];
  /** Emails the app asked Supabase to send a reset code to. One entry per ask. */
  resetCodesAsked: string[];
  /**
   * Questions the app ASKED, as against changes it made: searching and paging the note list.
   * Kept apart from `updates` on purpose. They are reads, and a script checking that ticking a
   * to-do saves nothing but the tick should not have to step over them to find out.
   */
  searches: { name: string; body: unknown }[];
  /** Every playing address the app asked the private bucket to sign (prompt 20). */
  signedLinks: string[];
};

const session = () => ({
  access_token: 'fake-access-token',
  token_type: 'bearer',
  expires_in: 3600,
  expires_at: Math.floor(Date.now() / 1000) + 3600,
  refresh_token: 'fake-refresh-token',
  user: {
    id: FAKE_USER.id,
    aud: 'authenticated',
    role: 'authenticated',
    email: FAKE_USER.email,
    email_confirmed_at: '2026-11-01T10:00:00Z',
    created_at: '2026-11-01T10:00:00Z',
    updated_at: '2026-11-01T10:00:00Z',
    app_metadata: {},
    user_metadata: {},
    identities: [{ id: FAKE_USER.id, user_id: FAKE_USER.id, provider: 'email', identity_data: {} }],
  },
});

const json = (route: Route, body: unknown, status = 200) =>
  route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });

/**
 * Answers every Supabase call with the fake data above.
 * Returns a recorder, so a script can check what the app asked the server to do.
 */
export async function installFakes(page: Page, overrides: Partial<FakeData> = {}): Promise<Recorder> {
  /**
   * EVERY LIST THE FAKE SERVER CHANGES GETS A COPY OF ITS OWN.
   *
   * `{ ...DEFAULTS }` copies the fields, not the arrays inside them -- so a handler that pushes
   * a row onto `data.highlights` was pushing it onto the module-level DEFAULTS array, and the
   * next script in the file started with the last one's leftovers. The highlight scripts found
   * it the hard way: starring a line turned the star OFF, because the fakes said it was already
   * on. `docs/security/audit-1.md` records the same shape of bug from 2026-11-21 ("a test
   * fixture leaked settings between browser scripts"), which is why this is a named step with a
   * reason rather than a spread.
   */
  const data: FakeData = {
    ...DEFAULTS,
    highlights: [...(overrides?.highlights ?? DEFAULTS.highlights)],
    shareLinks: [...(overrides?.shareLinks ?? DEFAULTS.shareLinks)],
    ...overrides,
  };
  data.highlights = [...data.highlights];

  // ONE SOURCE FOR THE MONTHLY LIMIT, because that is what the real server now has.
  //
  // Until prompt 22.5 there were two: `getUsage` joined accounts to plans in the browser, and
  // the Plan screen called `get_plan_and_usage`. The fake matched that, with `usage` driving
  // one and `planAndUsage` the other, and about a dozen scripts set `usage: { used: 5, limit:
  // 5 }` to stand at the limit.
  //
  // `getUsage` now asks the server like everything else -- it had to, because a grant is not
  // written onto the account's plan and a join could not see one -- so `usage` alone would
  // quietly stop meaning anything and those scripts would pass while testing nothing. Rather
  // than edit a dozen call sites to say the same thing twice, the fake does here what the
  // database does: it answers both questions from one pair of numbers.
  //
  // A script that sets `planAndUsage` itself is left alone. It is saying something more
  // specific -- usually that a grant is in force -- and the numbers it brings are the point.
  if (overrides?.usage && !overrides?.planAndUsage) {
    data.planAndUsage = {
      ...data.planAndUsage,
      meetings_used: data.usage.used,
      meetings_per_month: data.usage.limit,
    };
  }
  data.shareLinks = [...data.shareLinks];
  // The same named-step copy, for the same reason: `channels` and `hubItems` are both written
  // to by handlers below (connecting one, ticking one off), and a shared array leaks the change
  // into the next script in the file.
  data.channels = data.channels.map((row) => ({ ...row }));
  data.hubItems = data.hubItems.map((row) => ({ ...row }));
  const recorder: Recorder = {
    functionCalls: [],
    updates: [],
    uploads: [],
    storageRemovals: [],
    searches: [],
    resetCodesAsked: [],
    signedLinks: [],
  };

  // Login, logout and "who am I". No real account is used.
  await page.route('**/auth/v1/**', async (route) => {
    const url = new URL(route.request().url());
    // The public list of which ways in are switched on. Gyan reads it before opening a
    // browser for Google, so that a provider nobody has configured gives a sentence instead
    // of a window showing Supabase's 400.
    if (url.pathname.endsWith('/settings')) {
      return json(route, { external: { email: true, google: data.googleOn } });
    }
    if (url.pathname.endsWith('/token')) {
      if (data.loginFails) {
        return json(route, { error: 'invalid_grant', error_description: 'Invalid login credentials' }, 400);
      }
      return json(route, session());
    }
    if (url.pathname.endsWith('/user')) {
      // Setting a new password is a PUT here. Failing it is how a script proves the app does
      // not whisk somebody into Home while their OLD password is still the live one.
      if (route.request().method() === 'PUT' && data.resetPasswordFails) {
        return json(route, { error_code: 'same_password', msg: 'New password should be different from the old password.' }, 422);
      }
      // listFactors() reads the factors off the person, so once an authenticator app is
      // set up it has to come back here too, exactly as the real server does it.
      const factors = data.twoFactorOn
        ? [
            {
              id: FAKE_FACTOR_ID,
              friendly_name: 'Authenticator app',
              factor_type: 'totp',
              status: 'verified',
              created_at: '2026-11-21T10:00:00Z',
              updated_at: '2026-11-21T10:00:00Z',
            },
          ]
        : [];
      return json(route, { ...session().user, factors });
    }
    if (url.pathname.endsWith('/logout')) return route.fulfill({ status: 204, body: '' });
    if (url.pathname.endsWith('/signup')) return json(route, session());

    // --- two-factor sign in (prompt 11). Nothing real, and no real secret. ---------------
    if (url.pathname.endsWith('/factors')) {
      // Adding an authenticator app. The picture is a tiny square so a screenshot has
      // something to show; the secret is obviously made up.
      const qr =
        '<svg xmlns="http://www.w3.org/2000/svg" width="120" height="120" viewBox="0 0 8 8">' +
        '<rect width="8" height="8" fill="#fff"/>' +
        '<path fill="#000" d="M0 0h3v3H0zM5 0h3v3H5zM0 5h3v3H0zM4 4h1v1H4zM6 4h1v1H6zM5 5h1v1H5zM7 5h1v1H7zM4 6h1v1H4zM6 6h1v1H6z"/>' +
        '</svg>';
      return json(route, {
        id: FAKE_FACTOR_ID,
        type: 'totp',
        friendly_name: 'Authenticator app',
        totp: { qr_code: qr, secret: 'FAKESECRETFORTESTSONLY', uri: 'otpauth://totp/gyan' },
      });
    }
    if (url.pathname.includes('/factors/') && url.pathname.endsWith('/challenge')) {
      return json(route, { id: 'fake-challenge-id', expires_at: 9999999999 });
    }
    if (url.pathname.includes('/factors/') && url.pathname.endsWith('/verify')) {
      const asked = (() => {
        try {
          return route.request().postDataJSON() as { code?: string };
        } catch {
          return {};
        }
      })();
      // Only one code works, so a test can check both a right and a wrong one.
      if (asked.code !== '123456') {
        return json(route, { error: 'invalid_code', msg: 'Invalid TOTP code entered' }, 400);
      }
      data.twoFactorOn = true;
      return json(route, session());
    }
    if (url.pathname.endsWith('/aal')) {
      return json(route, { currentLevel: 'aal1', nextLevel: data.twoFactorOn ? 'aal2' : 'aal1' });
    }

    // --- forgetting a password (prompt 18) ---------------------------------------------
    // Asking for a code. The real server answers the same way whether or not that email has
    // an account, and so does this one: a script must not be able to tell them apart either,
    // or it would be testing something the app is built never to reveal.
    if (url.pathname.endsWith('/recover')) {
      const asked = (() => {
        try {
          return route.request().postDataJSON() as { email?: string };
        } catch {
          return {};
        }
      })();
      recorder.resetCodesAsked.push(asked.email ?? '');
      if (data.resetEmailFails) {
        return json(route, { error_code: 'over_email_send_rate_limit', msg: 'Email rate limit exceeded' }, 429);
      }
      return json(route, {});
    }
    // Trading the code for a session. Only one code works, so a script can check a wrong one.
    // The /factors/.../verify path above is the two-factor one and is already answered; this
    // is the plain /verify that verifyOtp uses.
    if (url.pathname.endsWith('/verify')) {
      const asked = (() => {
        try {
          return route.request().postDataJSON() as { token?: string };
        } catch {
          return {};
        }
      })();
      if (asked.token !== FAKE_RESET_CODE) {
        return json(route, { error_code: 'otp_expired', msg: 'Token has expired or is invalid' }, 403);
      }
      return json(route, session());
    }

    return json(route, {});
  });

  // The server functions. Nothing is really run, and the real AI is never called.
  let questionsAsked = 0;
  /**
   * The fake bot service's memory: which note a bot was sent for, and how far through its phases
   * it has got. `botAsked` steps forward each time the screen asks about the bot, which is what
   * turns the three-second poll into a bot really walking through a call.
   */
  let botNoteId = BOT_NOTE_ID;
  let botAsked = 0;
  /** How many piece uploads have been refused so far, for driving an interrupted upload. */
  let partUploadsFailed = 0;
  /** True once somebody has pressed Draw the map, so the next read of mind_maps finds one. */
  let mindMapDrawn = false;
  await page.route('**/functions/v1/**', async (route) => {
    const name = new URL(route.request().url()).pathname.split('/').pop() ?? '';
    let body: unknown;
    try {
      body = route.request().postDataJSON();
    } catch {
      body = undefined;
    }
    recorder.functionCalls.push({ name, body });
    const status = data.functionStatus?.[name] ?? 202;

    // JOINING A BROWSER RECORDING. The real function reads the pieces back out of the bucket
    // with the service key and writes one file; here the pieces were only ever recorded by the
    // fake storage route above, so this stands in for the joining and the note is simply queued.
    // SEARCHING BY MEANING. No OpenAI is ever called: the real function never runs here. The
    // app sends its words and its filters and gets passages back, exactly as it would.
    // OPENING A SHARE LINK (prompt 20). The only function in Gyan answered without a login, so
    // this is also the only one these scripts call with the session cleared.
    // POSTING INTO A CHANNEL (prompt 22). The real function is what talks to Slack and to
    // Microsoft, so faking it here is what makes it IMPOSSIBLE for a browser script to reach a
    // real channel -- there is no code path from a test to hooks.slack.com at all.
    // THE ACCESS CODE BOX AND THE WAITLIST (prompt 22.5). The real function is the only one
    // Gyan answers to somebody with no login at all, so this stands in for it the same way the
    // share-link one does -- and it keeps the rule that matters: a code that never existed and
    // one that is used up get the SAME answer, so a script cannot accidentally be written
    // against a message the real server would never send.
    if (name === 'access-code') {
      const asked = (body ?? {}) as { action?: string; code?: string; email?: string };

      if (asked.action === 'status') {
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ inviteRequired: data.inviteRequired === true }),
        });
      }

      if (asked.action === 'check') {
        // THE EMAIL IS OPTIONAL SINCE 2 JANUARY, and which shape was used is recorded so a
        // script can prove the Google path asks for no address at all. With one, the real
        // server holds the code for that address; without one, it only says yes or no.
        recorder.functionCalls.push({
          name: 'access-code:check',
          body: { code: asked.code, withEmail: String(asked.email ?? '') !== '' },
        });
        const tidied = String(asked.code ?? '').trim().toUpperCase();
        const known = data.accessCodes[tidied.startsWith('GYAN-') ? tidied : `GYAN-${tidied}`];
        // Good only if it is known AND has no state against it. One sentence for every other
        // case, which is the whole point.
        const ok = Boolean(known) && !known?.state && known?.kind !== 'grant';
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify(
            ok
              ? { ok: true }
              : { ok: false, message: 'That code did not work. Check it and try again.' },
          ),
        });
      }

      if (asked.action === 'join-waitlist') {
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ ok: true }),
        });
      }

      return route.fulfill({ status: 400, contentType: 'application/json', body: '{}' });
    }

    // Inviting somebody off the waitlist. The real one makes the code in SQL and then posts the
    // email; no email can leave here, which is the point of faking it.
    if (name === 'grants') {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ ok: true, made: true, sent: true }),
      });
    }

    if (name === 'channels') {
      const asked = (body ?? {}) as { action?: string; kind?: string; address?: string; label?: string };

      if (asked.action === 'start') {
        if (data.channelError) {
          return route.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ message: data.channelError }) });
        }
        // A real Slack address, so `isSlackSignIn` in the app really has to pass it.
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ ok: true, url: 'https://slack.com/oauth/v2/authorize?client_id=1&state=x' }),
        });
      }

      if (asked.action === 'teams-save') {
        const address = asked.address ?? '';
        // THE SAME CHECK THE SERVER MAKES, because the message somebody sees when they paste the
        // wrong thing is the point of the test. Two hosts, narrow on purpose: Microsoft moved
        // these off `.logic.azure.com` on 30 November 2025, and some tenants were never moved,
        // so both are live. Keeping this fake in step with the real check matters -- when it
        // listed only the old host, these scripts passed while a real paste was refused.
        let host = '';
        try {
          host = new URL(address).hostname.toLowerCase();
        } catch {
          host = '';
        }
        const suffixes = ['.logic.azure.com', '.environment.api.powerplatform.com'];
        const good =
          address.startsWith('https://') &&
          suffixes.some((suffix) => host.endsWith(suffix) && host.length > suffix.length);
        if (!good) {
          return route.fulfill({
            status: 400,
            contentType: 'application/json',
            body: JSON.stringify({
              message: host
                ? `gyan expected an address on powerplatform.com or logic.azure.com and got one on ${host}. Open the workflow in Teams, go to the step called "When a Teams webhook request is received", and copy the whole address shown there.`
                : 'That is not a web address at all. Copy the whole thing, starting with https://.',
            }),
          });
        }
        const row = data.channels.find((c) => c.kind === 'teams');
        if (row) {
          row.connected = true;
          row.posting_to = (asked.label ?? '').trim() || 'your Teams channel';
        }
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true }) });
      }

      if (asked.action === 'preview') {
        if (data.channelError) {
          return route.fulfill({ status: 409, contentType: 'application/json', body: JSON.stringify({ message: data.channelError }) });
        }
        const where = data.channels.find((c) => c.kind === asked.kind)?.posting_to ?? '';
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ ok: true, post: data.channelPreview, postingTo: where }),
        });
      }

      if (asked.action === 'post') {
        if (data.channelError) {
          return route.fulfill({ status: 502, contentType: 'application/json', body: JSON.stringify({ message: data.channelError }) });
        }
        const where = data.channels.find((c) => c.kind === asked.kind)?.posting_to ?? '';
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ ok: true, postingTo: where, heldBack: data.channelPreview.heldBack === true }),
        });
      }

      return route.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ error: 'bad_request' }) });
    }

    // THE WAY OUT OF A REMINDER EMAIL. Like `share-view`, this is a door with no login, so the
    // script that drives it clears the session first.
    if (name === 'unsubscribe') {
      return route.fulfill({
        status: data.unsubscribeOk ? 200 : 400,
        contentType: 'application/json',
        body: JSON.stringify(
          data.unsubscribeOk ? { ok: true, name: 'Sam Carter' } : { ok: false, error: 'bad_token' },
        ),
      });
    }

    if (name === 'share-view') {
      const asked = body as { token?: string } | undefined;
      if (data.shareView) return json(route, data.shareView, 200);
      if (asked?.token !== SHARE_CODE) {
        return json(
          route,
          {
            ok: false,
            reason: 'not_found',
            message: 'This link does not work. Check it was copied in full, or ask whoever sent it for a new one.',
          },
          200,
        );
      }
      const link = data.shareLinks[0];
      const withTranscript = link ? !!link.include_transcript : true;
      return json(
        route,
        {
          ok: true,
          include_transcript: withTranscript,
          note: {
            title: data.notes[0]?.title ?? 'Shared note',
            created_at: data.notes[0]?.created_at ?? new Date().toISOString(),
            spoken_language: 'en',
            duration_seconds: 600,
          },
          summary: data.summary
            ? {
                language: data.summary.language,
                overview: data.summary.overview,
                key_points: data.summary.key_points,
                decisions: data.summary.decisions,
                open_questions: data.summary.open_questions,
                sections: data.summary.sections ?? null,
                template_name: (data.summary.summary_templates as { name?: string } | undefined)?.name ?? null,
              }
            : null,
          // The names the owner typed, so the page does not say "Priya" in the summary and
          // "Speaker 1" three lines below it.
          speakers: Object.fromEntries(
            (data.speakerNames as { speaker_label: string; name: string }[]).map((one) => [
              one.speaker_label,
              one.name,
            ]),
          ),
          action_items: data.actionItems.map((a) => ({
            text: a.text,
            owner_name: a.owner_name ?? null,
            due_text: a.due_text ?? null,
            done: !!a.done,
          })),
          highlights: data.highlights.map((h) => ({ quote: h.quote, note: h.note ?? null, start_ms: h.start_ms })),
          // Null, not an empty list: a hidden transcript was never read at all.
          transcript: withTranscript
            ? data.segments.map((seg) => ({
                speaker_label: seg.speaker_label,
                start_ms: seg.start_ms,
                text: seg.text,
              }))
            : null,
        },
        200,
      );
    }

    // --- the follow-up email (prompt 21) ---
    //
    // THREE MODES, AND ONLY ONE OF THEM SENDS. Every call is recorded with its mode, which is
    // what lets a script press everything except Send and then assert that nothing left.
    if (name === 'follow-up') {
      const asked = (body ?? {}) as {
        mode?: string;
        tone?: string;
        recipient_user_ids?: string[];
        subject?: string;
        body?: string;
      };
      if (status !== 202) return json(route, { ok: false, message: 'problem' }, status);
      if (data.followUpProblem) return json(route, { ok: false, message: data.followUpProblem }, 400);

      if (asked.mode === 'people') {
        return json(route, { ok: true, recipients: data.recapPeople }, 200);
      }
      if (asked.mode === 'draft') {
        // The real function saves the row and hands its id back, because a draft is one PER
        // PERSON and a translation of one is saved against the draft rather than the note.
        data.followUpDraft = {
          id: FOLLOW_UP_DRAFT_ID,
          subject: data.followUpReply.subject,
          body: data.followUpReply.body,
          tone: asked.tone ?? 'friendly',
          language: 'en',
          edited_at: null,
        };
        return json(
          route,
          {
            ok: true,
            id: FOLLOW_UP_DRAFT_ID,
            subject: data.followUpReply.subject,
            body: data.followUpReply.body,
            language: 'en',
            tone: asked.tone,
          },
          200,
        );
      }
      if (asked.mode === 'send') {
        const ids = asked.recipient_user_ids ?? [];
        const people = (data.recapPeople as { user_id: string; email: string; name: string }[]).filter((one) =>
          ids.includes(one.user_id),
        );
        const outcomes = people.map((one) => ({ email: one.email, name: one.name, ok: true }));
        return json(route, { ok: true, outcomes, sent: outcomes.length, failed: 0 }, 200);
      }
      return json(route, { ok: false, message: 'bad_request' }, 400);
    }

    // --- turning a description into template sections (prompt 21) ---
    if (name === 'summary-template') {
      if (status !== 202) return json(route, { ok: false, message: 'problem' }, status);
      if (data.templateProblem) return json(route, { ok: false, message: data.templateProblem }, 400);
      return json(route, { ok: true, name: data.templateSections.name, sections: data.templateSections.sections }, 200);
    }

    if (name === 'embed') {
      const asked = body as { query?: string; limit?: number; offset?: number } | undefined;
      recorder.searches.push({ name: 'embed', body });
      const failed = data.meaningStatus ?? data.functionStatus?.embed;
      if (failed && failed !== 202) return json(route, { ok: false, error: 'refused' }, failed);
      if (!asked?.query || asked.query.trim() === '') return json(route, { ok: true, results: [] }, 200);
      const from = asked.offset ?? 0;
      const page = data.meaningHits.slice(from, from + Math.max(asked.limit ?? 10, 1));
      return json(route, { ok: true, results: page }, 200);
    }

    // DRAWING A MIND MAP. No Claude is ever called: the real function never runs here. The
    // answer is 202, exactly as the real one is, and the map then turns up in the table read
    // below -- so a script presses the button and waits for it, like a person.
    if (name === 'mind-map') {
      if (status !== 202) return json(route, { error: 'refused' }, status);
      mindMapDrawn = true;
      return json(route, { status: 'drawing', language: data.preferredLanguage }, 202);
    }

    if (name === 'join-recording') {
      if (data.recordNoParts) {
        return json(route, {
          ok: false,
          message:
            'Gyan did not get any sound from that recording, so there is nothing to write up. Nothing has been counted against your plan.',
        });
      }
      if (data.recordJoinProblem) return json(route, { ok: false, message: data.recordJoinProblem }, 502);
      return json(route, { ok: true, seconds: 120, parts: 24 });
    }

    // THE FAKE BOT SERVICE. No real bot is ever sent: the real server function never runs, and
    // the address these scripts talk to does not exist.
    if (name === 'bot') {
      const asked = body as { action?: string; meeting_id?: string } | undefined;
      if (asked?.action === 'stop') {
        if (data.botStopProblem) return json(route, { ok: false, message: data.botStopProblem }, 502);
        // A real stop produces the service's own "call ended" event, so the note moves on.
        botAsked = Math.max(botAsked, data.botPhases.length - 1);
        return json(route, { ok: true });
      }
      if (data.botProblem) {
        return json(route, { ok: false, message: data.botProblem }, data.botProblemStatus ?? 402);
      }
      if (status !== 202) return json(route, { error: 'problem' }, status);
      // The note the bot will make. The app chooses its id, so the fake uses the one it sent.
      botNoteId = asked?.meeting_id ?? BOT_NOTE_ID;
      botAsked = 0;
      const first = data.botPhases[0];
      data.notes = [
        { ...noteRow({ id: botNoteId, title: null, status: first?.status ?? 'joining' }), source: 'bot' },
        ...data.notes,
      ];
      return json(route, { ok: true, meeting_id: botNoteId, platform: 'meet', bot_name: data.botName }, 202);
    }

    // THE FAKE CALENDAR. No real calendar is ever read and no real bot is ever booked: the real
    // server function never runs, and the address these scripts talk to does not exist. The
    // sign-in is not followed either -- the Connect buttons are answered with the address the
    // app would open, and the script checks it rather than going there.
    if (name === 'calendar') {
      const asked = body as
        | {
            action?: string;
            provider?: string;
            event_id?: string;
            on?: boolean;
            rule?: string;
            skip_words?: string[];
            skip_without_outside_guests?: boolean;
            consent?: { version?: string; hash?: string };
          }
        | undefined;

      // A forced refusal applies only to the actions that CHANGE something. Reading the list has
      // its own switch (`calendarReadFails`), because a test that wants a refusal on turning a
      // meeting on still needs the list to draw first -- there has to be a switch to press.
      // Who was invited to one meeting that has already happened (prompt 21). An EMPTY LIST is
      // the ordinary answer -- the note may not have come from a calendar at all -- so the
      // default here is empty and a test that wants names sets them.
      if (asked?.action === 'attendees') {
        return json(route, { ok: true, names: data.calendarAttendees }, 200);
      }

      const changes = ['start', 'choose', 'rules', 'disconnect'];
      if (data.calendarProblem && changes.includes(asked?.action ?? '')) {
        return json(
          route,
          { ok: false, message: data.calendarProblem, chosen: data.calendarProblemChosen ?? null },
          data.calendarProblemStatus ?? 400,
        );
      }

      if (asked?.action === 'start') {
        if (!data.botEnabled) {
          return json(
            route,
            {
              ok: false,
              message:
                'Meeting bot is not switched on for this account yet, so a calendar cannot schedule anything.',
            },
            403,
          );
        }
        // The real address Google or Microsoft would be opened at. The app checks the host
        // before it opens anything, so this has to be one of the two real ones.
        const host =
          asked.provider === 'microsoft'
            ? 'https://login.microsoftonline.com/common/oauth2/v2.0/authorize'
            : 'https://accounts.google.com/o/oauth2/v2/auth';
        return json(route, { ok: true, url: `${host}?client_id=fake&state=fake.state` });
      }

      if (asked?.action === 'disconnect') {
        data.calendar = null;
        return json(route, { ok: true });
      }

      if (asked?.action === 'rules') {
        if (!data.calendar) return json(route, { ok: false, message: 'No calendar is connected yet.' }, 404);
        const broad = asked.rule !== 'chosen';
        const consenting = !!asked.consent?.version;
        // THE SAME REFUSAL THE REAL SERVER MAKES: a broad rule needs the auto-join consent, and
        // nothing in the app may switch one on without it.
        if (broad && !data.calendar.has_consent && !consenting) {
          return json(
            route,
            { ok: false, message: 'Confirm the auto-join notice before Gyan can schedule a meeting for you.' },
            400,
          );
        }
        data.calendar = {
          ...data.calendar,
          rule: (asked.rule as FakeCalendar['rule']) ?? data.calendar.rule,
          skip_words: Array.isArray(asked.skip_words) ? asked.skip_words : data.calendar.skip_words,
          skip_without_outside_guests: asked.skip_without_outside_guests === true,
          has_consent: data.calendar.has_consent || consenting,
        };
        return json(route, { ok: true, connection: data.calendar });
      }

      if (asked?.action === 'choose') {
        if (!data.calendar) return json(route, { ok: false, message: 'No calendar is connected yet.' }, 404);
        if (!data.calendar.has_consent && asked.on) {
          return json(
            route,
            { ok: false, message: 'Confirm the auto-join notice before Gyan can schedule a meeting for you.' },
            400,
          );
        }
        const on = asked.on === true;
        data.calendarMeetings = data.calendarMeetings.map((m) =>
          m.id === asked.event_id
            ? {
                ...m,
                scheduled: on,
                chosen: on ? 'on' : 'off',
                noteId: on ? BOT_NOTE_ID : null,
                // The real server books a meeting more than ten minutes away as 'scheduled', so
                // the fake does too -- otherwise a script could pass here and fail in the app.
                phase: on ? (m.inHours > 0.2 ? 'scheduled' : 'joining') : null,
              }
            : m,
        );
        return json(route, { ok: true, scheduled: on, note_id: on ? BOT_NOTE_ID : null });
      }

      if (asked?.action === 'events' || asked?.action === 'status') {
        if (data.calendarReadFails) {
          return json(route, { ok: false, message: 'Gyan could not read your calendar just now. Please try again.' }, 502);
        }
        if (!data.calendar) return json(route, { ok: false, message: 'No calendar is connected yet.' }, 404);
        const connection = { ...data.calendar, bot_enabled: data.botEnabled };
        if (asked.action === 'status') return json(route, { ok: true, connection });
        const now = Date.now();
        return json(route, {
          ok: true,
          connection,
          meetings: data.calendarMeetings.map((m) => ({
            id: m.id,
            title: m.title,
            startsAt: new Date(now + m.inHours * 3600_000).toISOString(),
            endsAt: new Date(now + (m.inHours + 0.5) * 3600_000).toISOString(),
            platform: m.platform,
            attendees: m.attendees,
            mine: m.mine,
            scheduled: m.scheduled === true,
            noteId: m.noteId ?? null,
            phase: m.phase ?? null,
            chosen: m.chosen ?? null,
            why: whyFor(m, data.calendar!),
          })),
        });
      }

      return json(route, { error: 'bad_request' }, 400);
    }

    // The export function hands back a link to a made-up file, so the screen has something
    // to show. Nothing is really built and nothing is really downloaded.
    if (name === 'export') {
      if (data.exportFails) {
        return json(route, { ok: false, message: 'Gyan could not put your copy together just now. Please try again.' });
      }
      return json(route, {
        ok: true,
        url: 'https://fake.supabase.co/storage/v1/object/sign/notes-files/acc/exports/made-up.zip?token=fake',
        bytes: 4_404_019,
        files_included: 2,
        files_linked: data.exportLinksFiles ? 1 : 0,
      });
    }

    // The chat function answers with a made up answer, so the chat has something to show.
    // One function, two jobs: `scope: 'all'` is the Ask destination reading every note.
    if (name === 'chat') {
      if (status !== 202) return json(route, { error: 'problem' }, status);
      if (data.chatLimitReached) return json(route, { error: 'limit_reached' }, 402);
      const allNotes = (body as { scope?: string } | undefined)?.scope === 'all';
      const answers = allNotes ? data.askAnswers : data.chatAnswers;
      const picked = answers[Math.min(questionsAsked, answers.length - 1)] ?? answers[0];
      questionsAsked += 1;
      if (picked.ok) {
        return json(route, {
          ok: true,
          answer: picked.answer,
          sources: picked.sources,
          remaining: picked.remaining,
          message_id: `q${questionsAsked}`,
        });
      }
      return json(route, { ok: false, message: picked.message, message_id: `q${questionsAsked}`, remaining: 18 });
    }

    // The team function sends the invite email. NOTHING IS REALLY SENT: it answers as if it had,
    // so a script can walk the whole invite flow without an email ever leaving the machine.
    if (name === 'team') {
      if (status !== 202) return json(route, { error: 'problem' }, status);
      if (data.inviteProblem) return json(route, { ok: false, message: data.inviteProblem });
      const asked = body as { email?: string } | undefined;
      const email = asked?.email ?? '';
      // Remember the invite, so the Team screen shows it waiting, holding a seat.
      data.team = {
        ...data.team,
        pending_invites: [
          { id: `invite-${(data.team.pending_invites as Row[]).length + 1}`, email, created_at: '2026-11-19T09:00:00.000Z' },
          ...(data.team.pending_invites as Row[]),
        ],
        seats_used: (data.team.seats_used as number) + 1,
      };
      return json(route, {
        ok: true,
        email,
        seats_included: data.team.seats_included,
        seats_used: data.team.seats_used,
      });
    }

    // The account function deletes everything. Again, nothing really happens.
    if (name === 'account') {
      if (status !== 202) return json(route, { error: 'problem' }, status);
      if (data.deleteProblem) return json(route, { ok: false, message: data.deleteProblem });
      return json(route, { ok: true, workspaces_deleted: 1, files_removed: 1 });
    }

    // The translate function answers with a made up translation, so the page has something to show.
    if (name === 'translate') {
      if (status !== 202) return json(route, { error: 'problem' }, status);
      if (data.translateProblem) return json(route, { ok: false, message: data.translateProblem });
      const asked = body as { kind?: string; language?: string } | undefined;
      const content = data.translations[`${asked?.kind}:${asked?.language}`];
      if (!content) {
        return json(route, { ok: false, message: 'Gyan could not translate this note just now. Please try again.' });
      }
      return json(route, { ok: true, kind: asked?.kind, language: asked?.language, content, reused: false });
    }

    // The recap function. NO EMAIL IS EVER SENT: this only answers as if one had been.
    if (name === 'recap') {
      if (status !== 202) return json(route, { error: 'problem' }, status);
      const asked = body as { preview?: boolean; recipient_user_ids?: string[] } | undefined;

      // A preview lists everybody on the account and which of them the settings pick.
      if (asked?.preview === true) {
        return json(route, {
          ok: true,
          recipients: data.recapPeople,
          settings: data.recapSettings,
          noteTitle: 'Team call',
          can_send: true,
        });
      }

      if (data.recapProblem) return json(route, { ok: false, message: data.recapProblem });

      // Only ids that are really on the account count, the same rule the real server follows.
      const picked = (asked?.recipient_user_ids ?? []).filter((id) =>
        data.recapPeople.some((person) => person.user_id === id),
      );
      const failing = data.recapFailsFor ?? [];
      const outcomes = picked.map((id) => {
        const person = data.recapPeople.find((p) => p.user_id === id)!;
        const translated = person.language !== 'en';
        return {
          email: person.email as string,
          name: person.name as string,
          language: translated ? 'Hindi' : 'English',
          translated,
          ok: !failing.includes(person.email as string),
        };
      });
      return json(route, {
        ok: true,
        sent: outcomes.filter((o) => o.ok).length,
        failed: outcomes.filter((o) => !o.ok).length,
        outcomes,
      });
    }

    return json(route, status === 202 ? { status: 'accepted' } : { error: 'problem' }, status);
  });

  // Files. Nothing is really stored, and nothing real is ever downloaded.
  await page.route('**/storage/v1/**', async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;

    // SIGNING A PLAYING ADDRESS for a note's recording (prompt 20). supabase-js posts to
    // /object/sign/<bucket>/<path> and reads `signedURL` back, which it then hangs off the
    // project's own address -- so the address it ends up with is routed by this same handler.
    if (request.method() === 'POST' && path.includes('/object/sign/')) {
      recorder.signedLinks.push(path);
      if (!data.canSignAudio) {
        return route.fulfill({
          status: 404,
          contentType: 'application/json',
          body: '{"error":"Object not found"}',
        });
      }
      const after = path.slice(path.indexOf('/object/sign/') + '/object/sign/'.length);
      return json(route, { signedURL: `/object/sign/${after}?token=fake-playing-token` });
    }

    if (request.method() === 'GET') {
      // The recording itself. A real WAV, so the player really loads it, really knows how long
      // it is and really plays -- see silentWav.
      if (/\.(mp3|m4a|wav|webm|mp4|mov)(\?|$)/.test(path) || path.includes('/object/sign/')) {
        return route.fulfill({
          status: 200,
          contentType: 'audio/wav',
          headers: { 'Accept-Ranges': 'bytes' },
          body: silentWav(data.audioSeconds),
        });
      }
      // Reading a pasted-text note's words back out of the bucket.
      return route.fulfill({ status: 200, contentType: 'text/plain', body: data.textWords });
    }
    // Deleting a note's recording. supabase-js sends the paths as "prefixes".
    if (request.method() === 'DELETE') {
      let prefixes: string[] = [];
      try {
        prefixes = (request.postDataJSON() as { prefixes?: string[] })?.prefixes ?? [];
      } catch {
        prefixes = [];
      }
      recorder.storageRemovals.push(prefixes);
      return json(route, prefixes.map((name) => ({ name })));
    }
    recorder.uploads.push(path);

    // AN INTERRUPTED UPLOAD. The first few goes at a piece of a recording fail, as they would on
    // a connection that drops, and the app is expected to keep the piece, carry on recording and
    // try again. Only pieces are failed, so nothing else in these scripts is affected.
    if (path.includes('/parts/') && (data.recordUploadFailures ?? 0) > 0) {
      partUploadsFailed++;
      if (partUploadsFailed <= (data.recordUploadFailures ?? 0)) {
        return route.fulfill({ status: 503, contentType: 'application/json', body: '{"error":"offline"}' });
      }
    }

    return json(route, { Key: 'notes-files/fake' });
  });

  // Reading and writing rows.
  await page.route('**/rest/v1/**', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const table = url.pathname.replace(/^.*\/rest\/v1\//, '').split('?')[0];
    const wantsOne = (request.headers()['accept'] ?? '').includes('vnd.pgrst.object+json');
    const method = request.method();

    if (method === 'PATCH') {
      let body: unknown;
      try {
        body = request.postDataJSON();
      } catch {
        body = undefined;
      }
      recorder.updates.push({ table, body });
      // A write to `profiles` is REMEMBERED, not just counted. Reminder settings are written
      // this way (a column grant, not a function), and a script that turns one on and then
      // reopens the page has to find it still on -- which a 204 that changes nothing would not
      // show. The same trap as the fixtures that used to leak between scripts, upside down.
      if (table === 'profiles' && body && typeof body === 'object') {
        for (const [key, value] of Object.entries(body as Record<string, unknown>)) {
          if (key.startsWith('reminder_')) data.reminders[key] = value;
        }
      }
      return route.fulfill({ status: 204, body: '' });
    }

    // Recordings left behind by a tab that closed. The app asks for the row joined to its note,
    // which is how it knows the title and that the note is still at Recording.
    if (table === 'browser_recordings') {
      const rows = (data.unfinishedRecordings ?? []).map((row) => ({
        meeting_id: row.meeting_id,
        parts_uploaded: row.parts_uploaded,
        seconds_recorded: row.seconds_recorded,
        created_at: '2026-11-30T09:00:00Z',
        kind: row.kind ?? 'browser',
        meetings: { title: row.title, status: 'recording' },
      }));
      recorder.searches.push({ name: table, body: url.search });
      return json(route, wantsOne ? (rows[0] ?? null) : rows);
    }

    // Which wordings this person has already confirmed (prompt 17). The real table has a
    // "Read own consent records" rule, so a read only ever sees your own rows -- which is why
    // the app can ask this question with an ordinary read and no new function.
    if (table === 'consent_records') {
      recorder.searches.push({ name: table, body: url.search });
      const rows = data.phoneConsentGiven ? [{ id: 1 }] : [];
      return json(route, wantsOne ? (rows[0] ?? null) : rows);
    }

    if (table.startsWith('rpc/')) {
      const fn = table.replace('rpc/', '');
      let body: unknown;
      try {
        body = request.postDataJSON();
      } catch {
        body = undefined;
      }

      // --- highlights and share links (prompt 20) ---
      // --- prompt 21: templates, speaker names, follow-up drafts ---
      if (fn === 'choose_note_template') {
        recorder.functionCalls.push({ name: fn, body });
        const asked = body as { p_template_id: string | null };
        // The real function writes meetings.template_id, and the summary is written again
        // separately -- so the fake summary changes only when startSummary follows, which is
        // what the screen really does.
        if (asked.p_template_id === TEMPLATE_SALES) data.summary = SUMMARY_SALES;
        else if (asked.p_template_id === TEMPLATE_GENERAL) data.summary = SUMMARY;
        return json(route, null, 204);
      }

      if (fn === 'save_speaker_name') {
        recorder.functionCalls.push({ name: fn, body });
        if (data.speakerProblem) return json(route, { message: data.speakerProblem, code: 'P0001' }, 400);
        const asked = body as { p_speaker_label: string; p_name: string };
        // ONE NAME PER LABEL, like the real unique index: naming the same speaker twice changes
        // that row rather than piling up a second one.
        data.speakerNames = [
          ...data.speakerNames.filter((one) => one.speaker_label !== asked.p_speaker_label),
          { speaker_label: asked.p_speaker_label, name: asked.p_name },
        ];
        return json(route, 'fake-speaker-1', 200);
      }

      if (fn === 'clear_speaker_name') {
        recorder.functionCalls.push({ name: fn, body });
        const asked = body as { p_speaker_label: string };
        data.speakerNames = data.speakerNames.filter((one) => one.speaker_label !== asked.p_speaker_label);
        return json(route, null, 204);
      }

      if (fn === 'speaker_name_suggestions') {
        return json(
          route,
          data.speakerNames.map((one) => ({ name: one.name, times_used: 1 })),
          200,
        );
      }

      if (fn === 'create_summary_template') {
        recorder.functionCalls.push({ name: fn, body });
        if (data.templateProblem) return json(route, { message: data.templateProblem, code: 'P0001' }, 400);
        const asked = body as { p_name: string; p_description: string | null; p_sections: Row[] };
        data.templates = [
          ...data.templates,
          {
            id: TEMPLATE_CUSTOM,
            key: null,
            name: asked.p_name,
            description: asked.p_description,
            sections: asked.p_sections,
            is_built_in: false,
            is_active: true,
            account_id: ACCOUNT_ID,
            sort_order: 100,
          },
        ];
        return json(route, TEMPLATE_CUSTOM, 200);
      }

      if (fn === 'update_summary_template' || fn === 'set_summary_template_active') {
        recorder.functionCalls.push({ name: fn, body });
        if (fn === 'set_summary_template_active') {
          const asked = body as { p_template_id: string; p_active: boolean };
          data.templates = data.templates.map((one) =>
            one.id === asked.p_template_id ? { ...one, is_active: asked.p_active } : one,
          );
        }
        return json(route, null, 204);
      }

      if (fn === 'save_follow_up_draft') {
        recorder.functionCalls.push({ name: fn, body });
        const asked = body as { p_subject: string; p_body: string };
        data.followUpDraft = {
          id: (data.followUpDraft?.id as string) ?? FOLLOW_UP_DRAFT_ID,
          subject: asked.p_subject,
          body: asked.p_body,
          tone: (data.followUpDraft?.tone as string) ?? 'friendly',
          language: 'en',
          // The real function sets edited_at, which is what tells the screen these are the
          // person's words rather than Claude's.
          edited_at: new Date().toISOString(),
        };
        return json(route, null, 204);
      }

      if (fn === 'save_highlight') {
        recorder.functionCalls.push({ name: fn, body });
        if (data.highlightError) {
          return json(route, { message: data.highlightError, code: 'P0001' }, 400);
        }
        const asked = body as { p_segment_id: string; p_quote: string; p_note?: string | null };
        // The real function holds ONE highlight per line per person, so saving the same line
        // again changes that row rather than making a second one. A fake that piled them up
        // would make the star look like it worked when the database had refused.
        const already = data.highlights.findIndex((h) => h.segment_id === asked.p_segment_id);
        const row = {
          id: already >= 0 ? data.highlights[already].id : `h-${data.highlights.length + 1}`,
          segment_id: asked.p_segment_id,
          // The real one takes the moment from the LINE, never from the request.
          start_ms: data.segments.find((seg) => seg.id === asked.p_segment_id)?.start_ms ?? 0,
          quote: asked.p_quote,
          note: asked.p_note ?? (already >= 0 ? data.highlights[already].note : null),
          created_by: FAKE_USER.id,
          created_at: new Date().toISOString(),
        };
        if (already >= 0) data.highlights[already] = row;
        else data.highlights.push(row);
        return json(route, row.id);
      }

      if (fn === 'set_highlight_note') {
        recorder.functionCalls.push({ name: fn, body });
        const asked = body as { p_id: string; p_note: string };
        const at = data.highlights.findIndex((h) => h.id === asked.p_id);
        if (at >= 0) data.highlights[at] = { ...data.highlights[at], note: asked.p_note || null };
        return json(route, null);
      }

      if (fn === 'delete_highlight') {
        recorder.functionCalls.push({ name: fn, body });
        const asked = body as { p_id: string };
        data.highlights = data.highlights.filter((h) => h.id !== asked.p_id);
        return json(route, null);
      }

      if (fn === 'get_sharing_settings') {
        return json(route, [
          { account_id: ACCOUNT_ID, is_owner: data.sharingIsOwner, sharing_allowed: data.sharingAllowed },
        ]);
      }

      if (fn === 'save_sharing_settings') {
        recorder.functionCalls.push({ name: fn, body });
        data.sharingAllowed = !!(body as { p_allowed: boolean }).p_allowed;
        return json(route, data.sharingAllowed);
      }

      if (fn === 'create_share_link') {
        recorder.functionCalls.push({ name: fn, body });
        if (data.shareError) {
          return json(route, { message: data.shareError, code: 'P0001' }, 400);
        }
        const asked = body as { p_include_transcript: boolean; p_expires_at: string };
        const row = {
          id: `share-${data.shareLinks.length + 1}`,
          token: SHARE_CODE,
          include_transcript: !!asked.p_include_transcript,
          expires_at: asked.p_expires_at,
          revoked_at: null,
          view_count: 0,
          last_viewed_at: null,
          created_at: new Date().toISOString(),
        };
        data.shareLinks = [row, ...data.shareLinks];
        return json(route, [row]);
      }

      if (fn === 'revoke_share_link') {
        recorder.functionCalls.push({ name: fn, body });
        const asked = body as { p_id: string };
        data.shareLinks = data.shareLinks.map((l) =>
          l.id === asked.p_id ? { ...l, revoked_at: new Date().toISOString() } : l,
        );
        return json(route, null);
      }

      // --- recording a meeting from the browser (prompt 14.6) ---
      if (fn === 'start_browser_recording') {
        recorder.functionCalls.push({ name: fn, body });
        if (data.recordStartError) {
          return json(route, { message: data.recordStartError, code: 'P0001' }, 400);
        }
        // Hands back the plan's length limit, exactly as the real function does, so the screen
        // can count down to it without a second call.
        return json(route, data.recordMaxMinutes ?? null);
      }

      if (fn === 'record_recording_part') {
        recorder.functionCalls.push({ name: fn, body });
        // A number means "this recording has passed the plan's limit"; null means carry on.
        return json(route, data.recordOverLimit ?? null);
      }

      if (fn === 'finish_browser_recording' || fn === 'fail_browser_recording') {
        recorder.functionCalls.push({ name: fn, body });
        return json(route, null);
      }

      // Writing down that somebody confirmed a wording (prompt 17). Recorded rather than
      // swallowed, because the order -- confirmation first, microphone second -- is the rule the
      // Record screen exists to keep, and a test can only check an order it can see.
      if (fn === 'record_consent') {
        recorder.functionCalls.push({ name: fn, body });
        if (data.consentSaveError) {
          return json(route, { message: 'could not write', code: 'P0001' }, 400);
        }
        return json(route, null);
      }

      if (fn === 'get_recap_settings') {
        const row = { account_id: ACCOUNT_ID, is_owner: data.isOwner, settings: data.recapSettings };
        return json(route, wantsOne ? row : [row]);
      }

      if (fn === 'save_recap_settings') {
        recorder.updates.push({ table: fn, body });
        if (data.saveSettingsError) {
          return json(route, { message: data.saveSettingsError, code: 'P0001' }, 400);
        }
        const asked = (body as { p_settings?: Record<string, unknown> } | undefined)?.p_settings ?? {};
        // Remember it, so the page shows what was saved when it is read again.
        data.recapSettings = {
          to_owner: asked.to_owner === true,
          to_members: asked.to_members === true,
          auto_send: asked.auto_send === true,
        };
        return json(route, data.recapSettings);
      }

      // --- the Security page (prompt 11) --------------------------------------
      if (fn === 'get_account_privacy') {
        const row = {
          account_id: ACCOUNT_ID,
          retention_days: data.privacy.retention_days,
          email_summaries: data.privacy.email_summaries,
          inactivity_minutes: data.privacy.inactivity_minutes,
          is_owner: data.isOwner,
        };
        return json(route, wantsOne ? row : [row]);
      }

      if (fn === 'save_account_privacy') {
        recorder.updates.push({ table: fn, body });
        const asked = (body as { p_settings?: Record<string, unknown> } | undefined)?.p_settings ?? {};
        if (!data.isOwner) return json(route, { message: 'not_owner', code: 'P0001' }, 400);
        // A NEW object, never a change to the one already there. The defaults are shared
        // between every script in this file, so changing that object in place would leak
        // one test's settings into the next -- which it did, once.
        data.privacy = {
          retention_days:
            'retention_days' in asked ? (asked.retention_days as number | null) : data.privacy.retention_days,
          email_summaries:
            'email_summaries' in asked ? (asked.email_summaries as boolean) : data.privacy.email_summaries,
          inactivity_minutes:
            'inactivity_minutes' in asked
              ? (asked.inactivity_minutes as number)
              : data.privacy.inactivity_minutes,
        };
        return json(route, wantsOne ? data.privacy : [data.privacy]);
      }

      if (fn === 'list_audit_log') {
        if (!data.isOwner) return json(route, { message: 'not_owner', code: 'P0001' }, 400);
        return json(route, data.auditLog);
      }

      if (fn === 'record_my_action' || fn === 'record_consent') {
        recorder.functionCalls.push({ name: fn, body });
        return json(route, null);
      }

      // --- connecting a calendar (prompt 15) ---------------------------------
      if (fn === 'get_my_calendar') {
        if (!data.calendar) return json(route, wantsOne ? null : []);
        const row = { ...data.calendar, bot_enabled: data.botEnabled, is_owner: data.isOwner };
        return json(route, wantsOne ? row : [row]);
      }

      if (fn === 'bot_enabled_for_user') {
        return json(route, data.botEnabled);
      }

      if (fn === 'get_meeting_bot_settings') {
        const row = {
          account_id: ACCOUNT_ID,
          is_owner: data.isOwner,
          enabled: data.botEnabled,
          bot_name: null,
          effective_name: data.botName,
        };
        return json(route, wantsOne ? row : [row]);
      }

      if (fn === 'save_meeting_bot_settings') {
        recorder.updates.push({ table: fn, body });
        if (!data.isOwner) return json(route, { message: 'not_owner', code: 'P0001' }, 400);
        const asked = (body as { p_settings?: { bot_name?: string } } | undefined)?.p_settings;
        data.botName = asked?.bot_name || 'gyan Notetaker (Sam Carter)';
        // Whatever was sent, the switch is NOT changed. The real function behaves the same way.
        return json(route, { enabled: data.botEnabled, bot_name: asked?.bot_name ?? null });
      }

      if (fn === 'meeting_minutes_allowed') {
        const minutes = data.planAndUsage.max_meeting_minutes;
        return json(route, typeof minutes === 'number' ? minutes : null);
      }

      if (fn === 'get_plan_and_usage') {
        return json(route, wantsOne ? data.planAndUsage : [data.planAndUsage]);
      }

      // --- access codes, grants and the admin screen (prompt 22.5) ---

      if (fn === 'am_i_admin') return json(route, data.isGyanAdmin === true);
      if (fn === 'admin_signup_gate') {
        // The real one RAISES for anybody who is not an admin, rather than answering false.
        if (!data.isGyanAdmin) return json(route, { message: 'not_admin', code: 'P0001' }, 400);
        return json(route, data.inviteRequired === true);
      }

      // THE ADMIN DOORS REFUSE FIRST, every one of them, because that is the thing worth
      // testing: the screen is hidden from an ordinary person as a courtesy, and the lock is
      // the database raising not_admin. A fake that answered rows to anybody would make the
      // test for that lock pass against nothing.
      if (
        fn === 'admin_list_codes' ||
        fn === 'admin_list_waitlist' ||
        fn === 'admin_list_grants' ||
        fn === 'admin_create_codes' ||
        fn === 'admin_revoke_code' ||
        fn === 'admin_invite_from_waitlist' ||
        fn === 'admin_list_locked'
      ) {
        if (!data.isGyanAdmin) return json(route, { message: 'not_admin', code: 'P0001' }, 400);
        recorder.functionCalls.push({ name: fn, body });

        // The 42804 a returns-table function gives when a column's type does not match what it
        // promised. Word for word what the real project answered on 1 January.
        if (data.brokenAdminReads.includes(fn)) {
          return json(
            route,
            {
              code: '42804',
              message: 'structure of query does not match function result type',
              details: 'Returned type character varying(255) does not match expected type text',
            },
            400,
          );
        }

        if (fn === 'admin_list_codes') return json(route, data.adminCodes);
        if (fn === 'admin_list_waitlist') return json(route, data.adminWaitlist);
        if (fn === 'admin_list_grants') return json(route, data.adminGrants);
        if (fn === 'admin_list_locked') return json(route, data.adminLocked);

        if (fn === 'admin_create_codes') {
          const asked = (body ?? {}) as { p_how_many?: number };
          const many = Math.max(1, Math.min(Number(asked.p_how_many ?? 1), 200));
          return json(
            route,
            Array.from({ length: many }, (_, i) => ({
              code: `GYAN-MADE${String(i + 1).padStart(6, '0')}`,
              expires_at: null,
            })),
          );
        }

        if (fn === 'admin_revoke_code') {
          const asked = (body ?? {}) as { p_id?: string };
          data.adminCodes = data.adminCodes.map((row) =>
            row.id === asked.p_id ? { ...row, revoked_at: '2026-12-31T12:00:00Z' } : row,
          );
          return json(route, null);
        }

        // admin_invite_from_waitlist
        const asked = (body ?? {}) as { p_id?: string };
        const row = data.adminWaitlist.find((w) => w.id === asked.p_id);
        data.adminWaitlist = data.adminWaitlist.map((w) =>
          w.id === asked.p_id ? { ...w, invited_at: '2026-12-31T12:00:00Z', invited_code: 'GYAN-INVITED001' } : w,
        );
        return json(route, [{ email: row?.email ?? 'someone@example.com', code: 'GYAN-INVITED001' }]);
      }

      // --- born locked (2 January) ---

      if (fn === 'am_admitted') return json(route, data.amAdmitted !== false);

      if (fn === 'admit_with_code') {
        recorder.functionCalls.push({ name: fn, body });
        const asked = (body ?? {}) as { p_code?: string };
        const tidied = String(asked.p_code ?? '').trim().toUpperCase();
        const known = data.accessCodes[tidied.startsWith('GYAN-') ? tidied : `GYAN-${tidied}`];
        const no = { ok: false, plan_name: null, ends_at: null };

        // ALREADY IN IS A YES, not an error. The gate screen spends a remembered code the
        // instant it loads, and two copies of it must not turn the second into something to
        // read. The real admit_with_code answers the same way.
        if (data.amAdmitted !== false) {
          const yes = { ok: true, plan_name: null, ends_at: null };
          return json(route, wantsOne ? yes : [yes]);
        }

        // Only the two kinds that are a way IN. A 'grant' code tops up an account that is
        // already in and must not open the door.
        if (!known || known.state || known.kind === 'grant') {
          return json(route, wantsOne ? no : [no]);
        }

        data.amAdmitted = true;
        if (known.kind === 'access_grant') data.planAndUsage = PLAN_GRANTED;
        const answer = {
          ok: true,
          plan_name: known.kind === 'access_grant' ? (known.planName ?? 'Pro') : null,
          ends_at: known.kind === 'access_grant' ? '2027-03-31T00:00:00Z' : null,
        };
        return json(route, wantsOne ? answer : [answer]);
      }

      if (fn === 'redeem_grant_code') {
        recorder.functionCalls.push({ name: fn, body });
        const asked = (body ?? {}) as { p_code?: string };
        const tidied = String(asked.p_code ?? '').trim().toUpperCase();
        const known = data.accessCodes[tidied.startsWith('GYAN-') ? tidied : `GYAN-${tidied}`];
        // Only a 'grant' code works from inside the app, and only if nothing is against it.
        if (!known || known.state || known.kind !== 'grant') {
          return json(route, wantsOne ? { ok: false, plan_name: null, ends_at: null } : [{ ok: false, plan_name: null, ends_at: null }]);
        }
        // The plan really changes, so the script can watch the limits move on the same screen.
        data.planAndUsage = PLAN_GRANTED;
        const answer = { ok: true, plan_name: known.planName ?? 'Pro', ends_at: '2027-03-31T00:00:00Z' };
        return json(route, wantsOne ? answer : [answer]);
      }

      if (fn === 'set_test_plan') {
        recorder.updates.push({ table: fn, body });
        const asked = (body as { p_plan_name?: string } | undefined)?.p_plan_name ?? 'Free';
        if (data.switchPlanError) {
          return json(route, { message: data.switchPlanError, code: 'P0001' }, 400);
        }
        // Remember it, so the numbers on the screen really follow the plan.
        data.planAndUsage = asked === 'Free' ? PLAN_FREE : { ...PLAN_PRO, plan_name: asked };
        const row = { plan_name: asked, is_test_plan: asked !== 'Free', seats_included: data.planAndUsage.seats_included };
        return json(route, wantsOne ? row : [row]);
      }

      // ----- prompt 22: the action item hub -----
      if (fn === 'list_action_items') {
        recorder.searches.push({ name: fn, body });
        const asked = (body ?? {}) as { p_scope?: string; p_owner?: string | null; p_unassigned?: boolean };
        const today = new Date().toISOString().slice(0, 10);
        // Narrow the SAME WAY the SQL does, but only as far as the screen can tell apart. The
        // real filtering is proved against a throwaway Postgres in scripts/db-check; copying it
        // here would be a second implementation free to disagree with the first.
        let rows = data.hubItems.filter((item) => {
          const done = item.done === true;
          const due = item.due_date as string | null;
          switch (asked.p_scope ?? 'open') {
            case 'done': return done;
            case 'mine': return !done && item.owner_user_id === FAKE_USER.id;
            case 'overdue': return !done && !!due && due < today;
            case 'soon': return !done && !!due;
            default: return !done;
          }
        });
        if (asked.p_owner) rows = rows.filter((i) => i.owner_user_id === asked.p_owner);
        if (asked.p_unassigned) rows = rows.filter((i) => i.owner_user_id === null);
        // THE PAGE SIZE IS HONOURED, because without it a test for "Show more" passes while the
        // screen asks for everything at once -- which is the exact fault prompt 12 fixed on
        // Home, and a fake that ignores a limit is how it comes back unnoticed.
        const paged = (body ?? {}) as { p_limit?: number; p_offset?: number };
        const from = Math.max(paged.p_offset ?? 0, 0);
        const take = Math.min(Math.max(paged.p_limit ?? 30, 1), 30);
        const total = rows.length;
        return json(
          route,
          rows.slice(from, from + take).map((row) => ({ ...row, total })),
        );
      }

      if (fn === 'count_action_items') {
        return json(route, wantsOne ? data.hubCounts : [data.hubCounts]);
      }

      if (fn === 'tick_action_item') {
        recorder.updates.push({ table: fn, body });
        const asked = (body ?? {}) as { p_id?: string; p_done?: boolean };
        const row = data.hubItems.find((i) => i.id === asked.p_id);
        if (row) row.done = asked.p_done === true;
        return json(route, asked.p_done === true);
      }

      if (fn === 'set_action_item') {
        recorder.updates.push({ table: fn, body });
        if (data.channelError) return json(route, { message: data.channelError, code: 'P0001' }, 400);
        const asked = (body ?? {}) as {
          p_id?: string; p_owner_user_id?: string | null; p_due_date?: string | null;
          p_clear_owner?: boolean; p_clear_due?: boolean;
        };
        const row = data.hubItems.find((i) => i.id === asked.p_id);
        if (row) {
          if (asked.p_clear_owner) {
            row.owner_user_id = null;
            row.owner_display_name = null;
          } else if (asked.p_owner_user_id) {
            row.owner_user_id = asked.p_owner_user_id;
            row.owner_display_name = 'Sam Carter';
          }
          if (asked.p_clear_due) row.due_date = null;
          else if (asked.p_due_date) row.due_date = asked.p_due_date;
          row.edited = true;
        }
        return json(route, null);
      }

      // ----- prompt 22: Slack and Teams -----
      if (fn === 'get_channel_settings') {
        return json(
          route,
          data.channels.map((row) => ({ ...row, is_owner: data.channelsIsOwner })),
        );
      }

      if (fn === 'set_channel_auto_post') {
        recorder.updates.push({ table: fn, body });
        if (!data.channelsIsOwner) return json(route, { message: 'not_owner', code: 'P0001' }, 400);
        const asked = (body ?? {}) as { p_kind?: string; p_on?: boolean };
        const row = data.channels.find((c) => c.kind === asked.p_kind);
        if (row) row.auto_post = asked.p_on === true;
        return json(route, asked.p_on === true);
      }

      if (fn === 'disconnect_channel') {
        recorder.updates.push({ table: fn, body });
        if (!data.channelsIsOwner) return json(route, { message: 'not_owner', code: 'P0001' }, 400);
        const asked = (body ?? {}) as { p_kind?: string };
        const row = data.channels.find((c) => c.kind === asked.p_kind);
        if (row) {
          row.connected = false;
          row.posting_to = null;
          row.auto_post = false;
        }
        return json(route, null);
      }

      if (fn === 'list_team') {
        return json(route, wantsOne ? data.team : [data.team]);
      }

      if (fn === 'revoke_invite') {
        recorder.updates.push({ table: fn, body });
        const id = (body as { p_invite_id?: string } | undefined)?.p_invite_id;
        const invites = (data.team.pending_invites as Row[]).filter((i) => i.id !== id);
        data.team = { ...data.team, pending_invites: invites, seats_used: (data.team.seats_used as number) - 1 };
        return json(route, null);
      }

      if (fn === 'remove_member') {
        recorder.updates.push({ table: fn, body });
        if (data.teamActionError) return json(route, { message: data.teamActionError, code: 'P0001' }, 400);
        const id = (body as { p_user_id?: string } | undefined)?.p_user_id;
        const members = (data.team.members as Row[]).filter((m) => m.user_id !== id);
        data.team = { ...data.team, members, seats_used: (data.team.seats_used as number) - 1 };
        return json(route, [{ new_account_id: 'new-account' }]);
      }

      if (fn === 'change_member_role') {
        recorder.updates.push({ table: fn, body });
        if (data.teamActionError) return json(route, { message: data.teamActionError, code: 'P0001' }, 400);
        const id = (body as { p_user_id?: string } | undefined)?.p_user_id;
        // Handing over swaps the two roles, exactly as the database does.
        const members = (data.team.members as Row[]).map((m) => ({
          ...m,
          role: m.user_id === id ? 'owner' : 'member',
        }));
        data.team = { ...data.team, members, is_owner: false };
        return json(route, [{ owner_user_id: id }]);
      }

      if (fn === 'accept_invite') {
        recorder.updates.push({ table: fn, body });
        if (data.acceptInviteError) return json(route, { message: data.acceptInviteError, code: 'P0001' }, 400);
        const row = { joined_account: ACCOUNT_ID, owner_name: 'Sam Carter' };
        return json(route, wantsOne ? row : [row]);
      }

      if (fn === 'delete_note') {
        recorder.updates.push({ table: fn, body });
        if (data.deleteNoteError) return json(route, { message: data.deleteNoteError, code: 'P0001' }, 400);
        const id = (body as { p_meeting_id?: string } | undefined)?.p_meeting_id;
        data.notes = data.notes.filter((n) => n.id !== id);
        return json(route, `${ACCOUNT_ID}/${id}/recording.mp3`);
      }

      // ---------------------------------------------------------------------------
      // Searching and paging the Home list (prompt 12)
      // ---------------------------------------------------------------------------
      // These three do the real work in JavaScript -- filtering, sorting, paging, counting and
      // marking the matched words -- because the browser scripts never touch a database. They
      // read the SAME data.notes array every other answer here reads, which is what keeps every
      // script written before prompt 12 passing without a line changed.
      if (fn === 'find_notes') {
        recorder.searches.push({ name: fn, body });
        if (data.findNotesError) return json(route, { message: data.findNotesError, code: 'P0001' }, 400);
        return json(route, findNotesFake(data, (body ?? {}) as Row));
      }

      if (fn === 'find_passages') {
        recorder.searches.push({ name: fn, body });
        return json(route, findPassagesFake(data, (body ?? {}) as Row));
      }

      if (fn === 'delete_notes') {
        recorder.updates.push({ table: fn, body });
        const ids = ((body as { p_ids?: string[] } | undefined)?.p_ids ?? []).slice();
        const notMine = data.notMine ?? [];
        const outcomes = ids.map((id) => {
          const note = data.notes.find((n) => n.id === id);
          if (!note) return { id, file_path: null, error_code: 'no_such_note' };
          if (notMine.includes(id)) return { id, file_path: null, error_code: 'not_yours' };
          return { id, file_path: (note.file_path as string | null) ?? null, error_code: null };
        });
        const removed = outcomes.filter((o) => o.error_code === null).map((o) => o.id);
        data.notes = data.notes.filter((n) => !removed.includes(n.id as string));
        return json(route, outcomes);
      }

      if (fn === 'can_delete_account') {
        return json(route, wantsOne ? data.deleteCheck : [data.deleteCheck]);
      }

      return json(route, null);
    }

    // "id=eq.<one>" for a note page, and "id=in.(<a>,<b>)" for Home's poll of the busy notes.
    // Reading only the first of those would hand back nothing for the poll, which would quietly
    // blank every note still being worked on -- a failure that shows as empty rows, not an error.
    const idFilter = url.searchParams.get('id') ?? '';
    const wantedIds = ((): string[] | undefined => {
      if (idFilter.startsWith('eq.')) return [idFilter.slice(3)];
      const list = /^in\.\((.*)\)$/.exec(idFilter);
      if (list) return list[1].split(',').map((v) => v.trim().replace(/^"|"$/g, '')).filter(Boolean);
      return undefined;
    })();
    const noteId = wantedIds?.length === 1 ? wantedIds[0] : undefined;
    const rows: Row[] = (() => {
      switch (table) {
        case 'meetings': {
          // Asking about the bot's note moves the bot one phase on, and it stays on the last
          // one. This is where the stepping lives because it is what the real poll really does:
          // the service's events change the note, and the screen notices.
          if (wantedIds?.includes(botNoteId) && data.botPhases.length > 0) {
            const step = data.botPhases[Math.min(botAsked, data.botPhases.length - 1)];
            botAsked += 1;
            data.notes = data.notes.map((n) =>
              n.id === botNoteId ? { ...n, status: step.status, error_message: step.reason ?? null } : n,
            );
          }
          return wantedIds ? data.notes.filter((n) => wantedIds.includes(n.id as string)) : data.notes;
        }
        case 'meeting_platforms':
          // The whole table, every column, which is what the app asks for. A key in platformsOff
          // comes back with enabled false rather than missing, because that is what the real
          // table does and it is the difference between "never supported" and "switched off".
          return data.platforms.map((row) =>
            data.platformsOff.includes(row.key as string) ? { ...row, enabled: false } : row,
          );
        case 'meeting_bots': {
          // Reports where the bot is. It does NOT move it on: the phase steps forward when the
          // screen asks about the NOTE, which is what the real three-second poll does. Doing it
          // the other way round deadlocks, because the app only re-reads the bot when the note's
          // status has changed -- so nothing would ever change.
          const step = data.botPhases[Math.min(botAsked, data.botPhases.length - 1)];
          if (!step) return [];
          const forNote = (url.searchParams.get('meeting_id') ?? '').replace('eq.', '');
          if (forNote && forNote !== botNoteId) return [];
          return [
            {
              phase: step.phase,
              platform: data.botPlatform,
              bot_name: data.botName,
              failure_reason: step.reason ?? null,
              // The code as well as the sentence (prompt 15.5). It is what makes the note offer
              // the three ways on instead of a dead end.
              failure_code: step.failureCode ?? null,
              external_id: 'fake-bot-1',
            },
          ];
        }
        // Both of these are read by the app as plain rows under the database's own rules, so
        // they belong here with the other tables rather than among the function calls.
        case 'highlights':
          return data.highlights;
        case 'share_links':
          return data.shareLinks;
        case 'transcript_segments':
          return data.segments;
        case 'summaries':
          return data.summary ? [data.summary] : [];
        // --- prompt 21 ---
        case 'summary_templates': {
          // The real read is filtered by is_active, and by account_id on the owner screen, so
          // both filters are honoured here: a fake that ignored them would let a screen pass
          // while asking the database for the wrong thing.
          const activeOnly = (url.searchParams.get('is_active') ?? '') === 'eq.true';
          const wantedAccount = (url.searchParams.get('account_id') ?? '').replace('eq.', '');
          let rows = data.templates;
          if (activeOnly) rows = rows.filter((one) => one.is_active !== false);
          if (wantedAccount !== '') rows = rows.filter((one) => one.account_id === wantedAccount);
          return rows;
        }
        case 'note_speakers':
          return data.speakerNames;
        case 'follow_up_drafts':
          return data.followUpDraft ? [data.followUpDraft] : [];
        case 'mind_maps': {
          const saved =
            data.mindMap ??
            (mindMapDrawn ? (data.mindMapWhenDrawn ?? { language: data.preferredLanguage, tree: MIND_MAP_TREE }) : null);
          if (!saved) return [];
          // A map is saved per note PER LANGUAGE, so the language has to match -- the same
          // condition the real read makes. Ignoring it here would hide a real mistake.
          return (url.searchParams.get('language') ?? '').replace('eq.', '') === saved.language ? [saved] : [];
        }
        case 'action_items':
          return data.actionItems;
        case 'chat_threads': {
          // Two kinds of thread live in this table. The ALL-NOTES one is asked for with
          // "meeting_id=is.null", which is exactly how the real database tells them apart,
          // so getting this wrong here would hide a real mistake in the app.
          const wantsAsk = (url.searchParams.get('meeting_id') ?? '') === 'is.null';
          const saved = wantsAsk ? data.askMessages : data.chatMessages;
          // No saved chat means no thread yet, which is how the app knows it is empty.
          return saved.length > 0 ? [{ id: wantsAsk ? 'ask-thread-1' : 'thread-1' }] : [];
        }
        case 'chat_messages':
          return (url.searchParams.get('thread_id') ?? '').includes('ask-thread-1')
            ? data.askMessages
            : data.chatMessages;
        case 'account_members':
          return [
            {
              account_id: ACCOUNT_ID,
              accounts: { plan_id: 'plan-free', plans: { name: 'Free', meetings_per_month: data.usage.limit } },
            },
          ];
        case 'usage':
          return [{ meetings_used: data.usage.used }];
        case 'plans':
          // The Plan screen asks for every active plan, to fill the test-only switch.
          return url.searchParams.has('is_active')
            ? data.switchablePlans
            : [{ name: 'Free', meetings_per_month: data.usage.limit }];
        case 'profiles':
          return [
            {
              preferred_language: data.preferredLanguage,
              display_name: data.displayName,
              default_template_id: data.defaultTemplateId,
              // Prompt 22. Reminders are the one setting in that round that is per PERSON, so
              // they live on this row beside the language and the template, and are read and
              // written by a direct table call rather than a function.
              ...data.reminders,
            },
          ];
        case 'translations': {
          // Only a translation that is ALREADY saved is handed back here. Anything else is a miss,
          // so the app has to ask the server function for it, exactly as it would for real.
          const kind = url.searchParams.get('kind')?.replace('eq.', '');
          const language = url.searchParams.get('language')?.replace('eq.', '');
          const saved = data.savedTranslations[`${kind}:${language}`];
          return saved ? [{ content: JSON.stringify(saved) }] : [];
        }
        default:
          return [];
      }
    })();

    // A single-row read wants the row itself, or nothing at all.
    return json(route, wantsOne ? (rows[0] ?? null) : rows);
  });

  return recorder;
}

/**
 * Opens a page in the app.
 *
 * While the app is being worked on, its builder sometimes serves a half built copy, or a saved
 * file re-loads a screen at a bad moment. Either way an error box appears instead of the app.
 * Asking for the page again clears it, so that is what this does.
 */
export async function gotoApp(page: Page, path: string): Promise<void> {
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    await page.goto(path);
    // The error box has its own Reload button. That button is how we spot it.
    const reload = page.getByRole('button', { name: 'Reload application' });
    if (!(await reload.isVisible({ timeout: 2_000 }).catch(() => false))) return;
    await reload.click().catch(() => {});
    await page.waitForTimeout(3_000);
  }
  throw new Error('The web app would not start. Stop the dev server, then run: npx expo start --web --clear');
}

/** Logs in through the real login screen, with a fake account, and gets past the consent note. */
export async function signIn(page: Page): Promise<void> {
  await gotoApp(page, '/log-in');
  await page.getByLabel('Email').fill(FAKE_USER.email);
  await page.getByLabel('Password').fill('fake-password-123');
  await page.getByRole('button', { name: 'Log in' }).click();

  // The first time anyone uses this browser, Gyan shows a short note about consent. Wait for
  // whichever comes first, that note or Home, so this works either way.
  //
  // Home is found by name, not by a heading that says "Home". Every script in tests/ goes
  // through this function, so when the redesign removed that heading -- a page titled "Home"
  // tells nobody anything -- all of them would have failed at once, for one reason, and a real
  // regression would have been invisible in the noise.
  const understand = page.getByRole('button', { name: 'I understand' });
  const home = page.getByTestId('home-screen');
  await understand.or(home).first().waitFor({ timeout: 60_000 });
  if (await understand.isVisible()) await understand.click();
  await home.waitFor({ timeout: 60_000 });
}

/** Opens one note page straight away (after signIn). */
export async function openNote(page: Page, id: string = NOTE_ID): Promise<void> {
  await gotoApp(page, `/note/${id}`);
}

// ---------------------------------------------------------------------------
// The made up search (prompt 12)
// ---------------------------------------------------------------------------
// Not a copy of the database's search -- it could not be, and pretending otherwise would be
// worse than useless. It behaves the same way in the ways the SCREEN can tell apart: which
// notes come back, in what order, how many there are in total, which part of the note matched,
// and what a snippet with its marked words looks like. Whether "meeting" also finds "meetings"
// is the database's job, and scripts/db-check/02-behaviour-checks.sql turns the handle on that.

type SearchBody = {
  p_query?: string | null;
  p_from?: string | null;
  p_to?: string | null;
  p_statuses?: string[] | null;
  p_sources?: string[] | null;
  p_open_actions?: boolean | null;
  p_limit?: number | null;
  p_before?: string | null;
  p_before_id?: string | null;
  p_offset?: number | null;
};

const words = (query: string): string[] =>
  query
    .toLowerCase()
    .split(/\s+/)
    .map((w) => w.replace(/^[-"]+|"+$/g, ''))
    .filter(Boolean);

/** Does this text hold every word asked for? The database's "and" between words. */
const holdsAll = (text: string, asked: string[]): boolean => {
  const lower = text.toLowerCase();
  return asked.length > 0 && asked.every((w) => lower.includes(w));
};

/** A few words either side of the first match, with the matched words marked. */
const snippetOf = (text: string, asked: string[]): string => {
  const lower = text.toLowerCase();
  let at = -1;
  for (const w of asked) {
    const found = lower.indexOf(w);
    if (found >= 0 && (at < 0 || found < at)) at = found;
  }
  if (at < 0) return '';
  let start = Math.max(0, at - 40);
  let end = Math.min(text.length, at + 80);
  // Cut between words, never through one: "anks for joining" is not what the database does.
  while (start > 0 && !/\s/.test(text[start - 1])) start -= 1;
  while (end < text.length && !/\s/.test(text[end])) end += 1;
  let piece = text.slice(start, end).trim();
  for (const w of asked) {
    piece = piece.replace(new RegExp(`(${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})`, 'gi'),
      `${MARK_START}$1${MARK_END}`);
  }
  return (start > 0 ? '... ' : '') + piece + (end < text.length ? ' ...' : '');
};

function findNotesFake(data: FakeData, body: Row): Row[] {
  const ask = body as SearchBody;
  const query = (ask.p_query ?? '').trim();
  const asked = words(query);
  const searching = asked.length > 0;
  const limit = Math.min(Math.max(ask.p_limit ?? 10, 1), 30);
  const openOnly = ask.p_open_actions === true;
  const openActions = data.openActions ?? [];
  const notMine = data.notMine ?? [];

  let found = data.notes.filter((note) => {
    const id = note.id as string;
    const inside = data.searchText?.[id] ?? {};
    const title = (note.title as string | null) ?? '';

    if (searching) {
      const all = [title, inside.summary ?? '', inside.transcript ?? ''].join(' \n ');
      if (!holdsAll(all, asked)) return false;
    }
    const at = new Date(note.created_at as string).getTime();
    if (ask.p_from && at < new Date(ask.p_from).getTime()) return false;
    if (ask.p_to && at >= new Date(ask.p_to).getTime()) return false;
    if (ask.p_statuses && !ask.p_statuses.includes(note.status as string)) return false;
    if (ask.p_sources && !ask.p_sources.includes(note.source as string)) return false;
    if (openOnly && !openActions.includes(id)) return false;
    return true;
  });

  const matchedIn = (note: Row): string[] => {
    if (!searching) return [];
    const id = note.id as string;
    const inside = data.searchText?.[id] ?? {};
    const where: string[] = [];
    if (holdsAll((note.title as string | null) ?? '', asked)) where.push('title');
    if (holdsAll(inside.summary ?? '', asked)) where.push('summary');
    if (holdsAll(inside.transcript ?? '', asked)) where.push('transcript');
    return where;
  };

  const newestFirst = (a: Row, b: Row) =>
    new Date(b.created_at as string).getTime() - new Date(a.created_at as string).getTime();

  if (searching) {
    // Best match first: the database weights the title above the summary above the transcript.
    const weight = (note: Row) => {
      const where = matchedIn(note);
      if (where.includes('title')) return 3;
      if (where.includes('summary')) return 2;
      return 1;
    };
    found.sort((a, b) => weight(b) - weight(a) || newestFirst(a, b));
    found = found.slice(ask.p_offset ?? 0);
  } else {
    found.sort(newestFirst);
    // Paging by date walks past the last row already shown, rather than counting from the start.
    if (ask.p_before) {
      const edge = new Date(ask.p_before).getTime();
      found = found.filter((note) => {
        const at = new Date(note.created_at as string).getTime();
        if (at !== edge) return at < edge;
        return (note.id as string) < (ask.p_before_id ?? '');
      });
    }
  }

  const total = searching
    ? found.length + (ask.p_offset ?? 0)
    : data.notes.filter((note) => {
        // The count is over everything the filters allow, not just this page -- so it must not
        // be affected by where the page starts.
        const id = note.id as string;
        const inside = data.searchText?.[id] ?? {};
        const at = new Date(note.created_at as string).getTime();
        if (ask.p_from && at < new Date(ask.p_from).getTime()) return false;
        if (ask.p_to && at >= new Date(ask.p_to).getTime()) return false;
        if (ask.p_statuses && !ask.p_statuses.includes(note.status as string)) return false;
        if (ask.p_sources && !ask.p_sources.includes(note.source as string)) return false;
        if (openOnly && !openActions.includes(id)) return false;
        void inside;
        return true;
      }).length;

  return found.slice(0, limit).map((note) => {
    const id = note.id as string;
    const inside = data.searchText?.[id] ?? {};
    const where = matchedIn(note);
    const fromTranscript = where.includes('transcript');
    const snippet = !searching
      ? null
      : fromTranscript
        ? snippetOf(inside.transcript ?? '', asked)
        : where.includes('summary')
          ? snippetOf(inside.summary ?? '', asked)
          : null;
    return {
      id,
      title: note.title ?? null,
      source: note.source,
      status: note.status,
      error_message: note.error_message ?? null,
      created_at: note.created_at,
      has_open_actions: openActions.includes(id),
      can_delete: !notMine.includes(id),
      matched_in: where,
      snippet: snippet || null,
      snippet_start_ms: fromTranscript ? (inside.startMs ?? 60000) : null,
      snippet_segment_id: fromTranscript ? `seg-${id}` : null,
      total_count: total,
    };
  });
}

function findPassagesFake(data: FakeData, body: Row): Row[] {
  const ask = body as SearchBody;
  const asked = words((ask.p_query ?? '').trim());
  if (asked.length === 0) return [];
  const limit = Math.min(Math.max(ask.p_limit ?? 10, 1), 30);
  const firstNote = data.notes[0];

  const found = data.segments
    .filter((seg) => holdsAll((seg.text as string) ?? '', asked))
    .map((seg) => {
      const noteId = (seg.meeting_id as string | undefined) ?? (firstNote?.id as string);
      const note = data.notes.find((n) => n.id === noteId) ?? firstNote;
      return {
        segment_id: seg.id,
        meeting_id: noteId,
        note_title: (note?.title as string | null) ?? null,
        note_created_at: note?.created_at ?? new Date().toISOString(),
        speaker_label: seg.speaker_label ?? null,
        start_ms: seg.start_ms ?? 0,
        line: snippetOf((seg.text as string) ?? '', asked),
      };
    });

  const noteCount = new Set(found.map((f) => f.meeting_id)).size;
  return found.slice(ask.p_offset ?? 0).slice(0, limit).map((row) => ({
    ...row,
    total_count: found.length,
    note_count: noteCount,
  }));
}
