/**
 * WHEN A BOT DID NOT RECORD, WHAT TO DO ABOUT IT. All of those words live in this one file.
 *
 * WHY THIS FILE EXISTS (prompt 15.5). Before it, a failed bot note showed one sentence and
 * stopped. "Nobody let Gyan into the meeting" is true and is even useful, but the meeting has
 * already happened and the person is holding a recording of it in another window. Gyan knew
 * perfectly well that it could still make them a note from that, and said nothing. So every
 * failure now ends with a way on.
 *
 * THE SENTENCE ITSELF IS NOT IN HERE, and that is deliberate. The server writes it into
 * meeting_bots.failure_reason when the bot fails, so an old copy of the app still shows something
 * true, and so there is exactly one place those words are written
 * (supabase/functions/_shared/meeting-bot/provider.ts, BOT_FAILURES). What this file adds is the
 * part the server cannot know: what this particular person could do next, on this device.
 *
 * THE CODES ARE THE SERVER'S LIST. `FAILURE_CODES` in provider.ts is the same eleven words, and
 * `__tests__/bot-webhook-test.ts` fails if the two lists ever differ.
 */

/** The eleven reasons a bot can fail. The same list the server keeps. */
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

export function isFailureCode(value: unknown): value is FailureCode {
  return typeof value === 'string' && (FAILURE_CODES as readonly string[]).includes(value);
}

/**
 * What somebody could do differently NEXT time, per reason. One short sentence, or nothing.
 *
 * Empty where there is honestly nothing to try again. "The meeting ended before Gyan could record
 * anything" needs no advice: the meeting is over. Making something up to fill the space would be
 * worse than the space.
 */
export const TRY_INSTEAD: Record<FailureCode, string> = {
  not_admitted:
    'Next time, ask whoever is hosting to let the notetaker in as soon as it asks. On some platforms only the host sees the request.',
  no_bots_allowed:
    'The host can change this in their own meeting settings. Until they do, Gyan cannot join that call at all.',
  bad_link:
    'Copy the link again from the calendar invitation, all of it, and check the meeting has not been cancelled.',
  needs_password: 'Gyan cannot type a password or a PIN into a meeting yet.',
  needs_sign_in:
    'The host can allow people outside their organisation to join, or you can turn that off for one meeting.',
  ended_early: '',
  no_recording: '',
  // There is genuinely something worth trying: it is usually the platform, not the meeting.
  never_recorded:
    'The meeting itself was fine. It is worth sending a notetaker again; if it happens twice on the same kind of call, tell us and we will look at that platform.',
  too_long: 'A bigger plan allows a longer single meeting.',
  platform_off: 'This is temporary and nothing to do with your account.',
  unsupported: '',
  ours_to_fix: 'There is nothing for you to change. It is worth trying again.',
  unknown: 'It is worth trying again.',
};

/**
 * THE THREE WAYS ON, offered under every failure.
 *
 * The meeting has happened. Whatever went wrong with the bot, these are the ways Gyan can still
 * make a note of it, and they are the same three everywhere so nobody has to learn a new screen
 * at the moment something has gone wrong.
 *
 * `needs` says when a choice is worth offering: 'recording' is browser recording, which only works
 * in Chrome or Edge on a computer, so it is left out where it could not work rather than shown
 * dimmed in the middle of an apology.
 */
export type WayOn = {
  title: string;
  description: string;
  /** Where it goes. The mode is picked up by the New note screen. */
  href: string;
  testID: string;
  needs?: 'recording';
};

export const WAYS_ON: WayOn[] = [
  {
    title: 'Upload a recording',
    description:
      'If the call was recorded on the platform or on your own computer, Gyan can work from that file.',
    href: '/new-note?mode=upload',
    testID: 'way-on-upload',
  },
  {
    title: 'Paste a transcript',
    description:
      'Many platforms can give you the words of the call. Paste them in and Gyan writes the summary and the to-dos.',
    href: '/new-note?mode=text',
    testID: 'way-on-paste',
  },
  {
    // RECORDING YOURSELF IS NOT THE SAME PROMISE as a bot, and the words say so. Nothing joins the
    // call, so nobody else is told, which is why that screen asks for a stronger confirmation.
    title: 'Record the call yourself',
    description:
      'Record the next one straight from this browser. No bot joins, so you have to tell the other people.',
    href: '/record-meeting',
    testID: 'way-on-record',
    needs: 'recording',
  },
];

/** The heading above the three, and the line that introduces them. */
export const WAYS_ON_TITLE = 'You can still get a note of this meeting';
export const WAYS_ON_LINE = 'The meeting has happened, but there is more than one way to write it up.';

/** What to show when a note failed and nothing said why. Old rows have no code. */
export const UNKNOWN_FAILURE = 'Gyan could not record that call.';
