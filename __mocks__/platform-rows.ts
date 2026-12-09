/**
 * The five platform rows, shaped exactly as public.meeting_platforms hands them over.
 *
 * Here rather than in `__tests__` because Jest treats every file in that folder as a test and
 * would fail this one for containing none. `__mocks__` is already ignored, and already holds the
 * stand-in Supabase answer every pipeline test uses.
 *
 * THESE ARE THE REAL SEED ROWS, not invented ones, and
 * `__tests__/meeting-links-test.ts` reads
 * supabase/migrations/20261208120000_more_meeting_platforms.sql and fails if any key, label,
 * maturity or chat_notice here has drifted from it. A fixture that tests patterns the database
 * does not contain is worse than no fixture: every test passes and no real link is recognised.
 */

export type RawPlatformRow = Record<string, unknown>;

export const MEET_ROW: RawPlatformRow = {
  key: 'meet',
  label: 'Google Meet',
  enabled: true,
  maturity: 'tested',
  sort_order: 10,
  hosts: [{ match: 'exact', value: 'meet.google.com' }],
  path_rules: [{ kind: 'code' }, { kind: 'prefix', value: '/lookup/' }, { kind: 'slug', min: 6 }],
  admit_advice:
    'Somebody already in the call has to let Gyan in. In Google Meet that has to be somebody signed in to the host’s Google Workspace, so often only the host or a co-host sees the request.',
  // DELIBERATELY NOT a repeat of admit_advice above. The screen shows both, one under the other,
  // and saying "somebody signed in to the host's Google Workspace" twice in two sizes is how a
  // screen starts to feel generated. Found by a browser script tripping over the duplicate.
  limits: [
    'Livestreams and breakout rooms cannot be recorded.',
    'A meeting that needs people to sign in with a Google account cannot be joined.',
  ],
  record_advice: null,
  chat_notice: true,
  waiting_room_seconds: 600,
};

export const TEAMS_ROW: RawPlatformRow = {
  key: 'teams',
  label: 'Microsoft Teams',
  enabled: true,
  maturity: 'tested',
  sort_order: 20,
  hosts: [
    { match: 'exact', value: 'teams.microsoft.com' },
    { match: 'exact', value: 'teams.cloud.microsoft' },
    { match: 'exact', value: 'teams.microsoft.us' },
    { match: 'suffix', value: '.teams.microsoft.us' },
    { match: 'exact', value: 'teams.live.com' },
  ],
  path_rules: [
    { kind: 'prefix', value: '/l/meetup-join/' },
    { kind: 'prefix', value: '/l/meeting/join' },
    { kind: 'prefix', value: '/meet/' },
    { kind: 'prefix', value: '/v2/' },
    { kind: 'prefix', value: '/light-meetings/launch' },
  ],
  admit_advice:
    'Somebody already in the call has to let Gyan in from the lobby. If the organiser has blocked outside people, Gyan cannot join at all.',
  limits: [
    'Town halls, live events and meetings that need registration cannot be joined.',
    'Breakout rooms cannot be recorded.',
  ],
  record_advice: null,
  chat_notice: true,
  waiting_room_seconds: 1800,
};

export const ZOOM_ROW: RawPlatformRow = {
  key: 'zoom',
  label: 'Zoom',
  enabled: true,
  maturity: 'tested',
  sort_order: 30,
  hosts: [
    { match: 'exact', value: 'zoom.us' },
    { match: 'suffix', value: '.zoom.us' },
    { match: 'exact', value: 'zoom.com' },
    { match: 'suffix', value: '.zoom.com' },
  ],
  path_rules: [
    { kind: 'prefix', value: '/j/' },
    { kind: 'prefix', value: '/w/' },
    { kind: 'prefix', value: '/s/' },
    { kind: 'prefix', value: '/my/' },
  ],
  admit_advice:
    'Somebody already in the call has to let Gyan in from the waiting room, and the host has to allow recording.',
  limits: [
    'The host has to approve the request to record, and gets about 60 seconds to answer.',
    'Meetings that only allow signed-in people cannot be joined.',
    'Zoom webinars that need registration cannot be joined.',
  ],
  // The only platform that stops and asks the host a question the moment the bot is in.
  record_advice:
    'Zoom now asks you to allow recording. Look for the prompt in Zoom and press Allow — it only waits about a minute.',
  chat_notice: true,
  waiting_room_seconds: 1200,
};

export const WEBEX_ROW: RawPlatformRow = {
  key: 'webex',
  label: 'Webex',
  enabled: true,
  maturity: 'tested',
  sort_order: 40,
  hosts: [{ match: 'suffix', value: '.webex.com' }],
  path_rules: [
    { kind: 'prefix', value: '/wbxmjs/joinservice/' },
    { kind: 'query', value: 'MTID' },
    { kind: 'prefix', value: '/meet/' },
    { kind: 'prefix', value: '/join/' },
  ],
  admit_advice:
    'Somebody already in the call has to let Gyan in. Webex needs no permission to record once it is in.',
  limits: [
    'A meeting that needs a PIN or a password cannot be joined.',
    'Webex webinars cannot be joined.',
    'Speaker names can come back missing if the host is on a free Webex plan with captions turned off.',
  ],
  record_advice: null,
  chat_notice: true,
  waiting_room_seconds: 1200,
};

export const GOTO_ROW: RawPlatformRow = {
  key: 'goto',
  label: 'GoTo Meeting',
  enabled: true,
  maturity: 'tested',
  sort_order: 50,
  hosts: [
    { match: 'exact', value: 'app.goto.com' },
    { match: 'exact', value: 'meet.goto.com' },
    { match: 'exact', value: 'gotomeet.me' },
    { match: 'exact', value: 'global.gotomeeting.com' },
  ],
  path_rules: [
    { kind: 'prefix', value: '/meeting/', host: 'app.goto.com' },
    { kind: 'slug', min: 4, host: 'meet.goto.com' },
    { kind: 'slug', min: 3, host: 'gotomeet.me' },
    { kind: 'prefix', value: '/join/', host: 'global.gotomeeting.com' },
  ],
  admit_advice:
    'Gyan joins the call and starts recording straight away. GoTo needs no permission to record.',
  limits: [
    'Gyan cannot write in the GoTo chat, so its name in the participant list is the only notice the other people get.',
    'A meeting with a password cannot be joined.',
    'GoTo webinars cannot be joined.',
  ],
  // THE ONE FALSE ONE. GoTo does not let a bot send chat messages, so the notice cannot be said.
  record_advice: null,
  chat_notice: false,
  waiting_room_seconds: 1200,
};

/** All five, in the order the table hands them back. */
export const PLATFORM_ROWS: RawPlatformRow[] = [
  MEET_ROW,
  TEAMS_ROW,
  ZOOM_ROW,
  WEBEX_ROW,
  GOTO_ROW,
];

/** The same five with one of them switched off, for the "the founder turned it off" cases. */
export function rowsWithOff(key: string): RawPlatformRow[] {
  return PLATFORM_ROWS.map((row) => (row.key === key ? { ...row, enabled: false } : row));
}

/**
 * The same five with one of them back on Beta.
 *
 * EVERY REAL PLATFORM IS TESTED since 2026-12-09, when the founder held a real meeting on the
 * last of the five. That is good news and it quietly took a whole path out of the tests: the grey
 * badge, and the line saying nobody has tried this one against a real call.
 *
 * That path is not dead. It is what the NEXT platform will show on the day it is added, and a
 * thing nothing exercises is a thing that stops working without anybody noticing. So the tests
 * keep a made-up Beta row rather than letting the case disappear.
 */
export function rowsWithBeta(key: string): RawPlatformRow[] {
  return PLATFORM_ROWS.map((row) => (row.key === key ? { ...row, maturity: 'beta' } : row));
}
