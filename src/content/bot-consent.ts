/**
 * DRAFT — PENDING LAWYER REVIEW.
 *
 * Every word Gyan says about recording somebody else's meeting lives in this one file. There are
 * now TWO ways to record a meeting and they need different words, so this file holds both:
 *
 *   - THE BOT (prompt 14). A notetaker joins the call. Everybody can see it, and it says in the
 *     meeting chat that it is recording. `BOT_CONSENT_*` and `botChatNotice`.
 *   - THE BROWSER (prompt 14.6). The person records the call themselves, from their own browser.
 *     NOTHING joins the call and nobody else sees anything at all. `BROWSER_CONSENT_*` and
 *     `TELL_THE_MEETING_SENTENCE`.
 *
 * The file is still called bot-consent.ts. Renaming it was considered and turned down: these are
 * the words a lawyer is going to read and sign off, and the trail that points at this path runs
 * through docs/product-spec.md, docs/decisions.md and two test files. A file name is a worse
 * reason to disturb that than the small untidiness of the name being half right.
 *
 * WHY IT IS MARKED DRAFT. docs/product-spec.md and docs/decisions.md (2026-11-18) both say the
 * meeting bot stays behind a switch until a lawyer has reviewed this wording. Recording laws
 * differ by state in the first market: some US states need only one person in the call to agree,
 * and others need everybody. Gyan does not try to work out which applies -- it asks the person
 * recording to confirm that they have the right to, and it tells everybody in the call that
 * recording is happening. A lawyer has to decide whether that is enough, and the DRAFT marker
 * below is what __tests__/bot-consent-test.ts refuses to let anybody quietly remove.
 *
 * THE BROWSER WORDING IS THE WEAKER-PROTECTED OF THE TWO AND IS DELIBERATELY BLUNTER. With a bot
 * there is a visible stranger in the call and a message in the chat, so the other people find out
 * whether or not the person says anything. With browser recording there is no bot, no message and
 * no sign of any kind: the ONLY thing that tells the other people is the person choosing to tell
 * them. So the browser lines say that out loud rather than implying it, and the confirmation is
 * asked for before EVERY recording rather than once.
 *
 * Nothing here is legal advice and nothing here may be presented as compliance with anything.
 */

/** Removing this marker is a test failure. Only a lawyer's sign-off may take it out. */
export const BOT_CONSENT_STATUS = 'DRAFT' as const;

/**
 * What the person confirms, as a tick box, every time before a bot is sent.
 *
 * It is per bot, not once per person. The sign-in note (src/lib/consent.ts) is a one-off
 * explanation of what Gyan does; this is a statement about ONE meeting, and it is stored on that
 * meeting's own row as the evidence that it was given.
 */
export const BOT_CONSENT_LINES = [
  'I have the right to record this meeting.',
  'I will tell everyone in the call that it is being recorded.',
  'Gyan will also say so in the meeting chat when it joins.',
] as const;

/** The heading above those lines, and the words on the button. */
export const BOT_CONSENT_TITLE = 'Before Gyan joins';
export const BOT_CONSENT_TICK = 'I confirm all three';
export const BOT_CONSENT_NOT_TICKED = 'Tick the box above to send the bot.';

/**
 * What the bot says in the meeting chat, to everybody, the moment it joins — and again to each
 * person who arrives afterwards.
 *
 * UNDER 500 CHARACTERS ON PURPOSE. Google Meet refuses a chat message longer than 500 (Zoom and
 * Teams allow 4,096), and a notice that silently fails to send on one of the three platforms
 * would be worse than no feature at all. A test keeps it under the limit.
 *
 * It names who asked for it, because "a bot is recording" invites the question "whose?" and the
 * answer being right there is the difference between a notetaker and a surprise.
 */
export function botChatNotice(botName: string, askedBy: string | null): string {
  const who = askedBy && askedBy.trim() !== '' ? ` at the request of ${askedBy.trim()}` : '';
  return (
    `${botName} is recording this meeting${who}, to write notes and a summary afterwards. ` +
    'If you would rather not be recorded, please say so now and the recording will be stopped.'
  );
}

/** Raise this whenever any of the words above change, so a fresh confirmation is asked for. */
export const BOT_CONSENT_VERSION = 'v1';

/**
 * A short fingerprint of the exact words confirmed, stored beside the confirmation.
 *
 * The same mechanism, and the same reason, as consentFingerprint in src/lib/consent.ts: a version
 * number is something a person types and could forget to raise, while a fingerprint is worked out
 * from the words themselves and cannot disagree with what was on the screen. It is not a secret
 * and does not need to be hard to reverse — the words are printed on the screen.
 */
export function botConsentFingerprint(lines: readonly string[] = BOT_CONSENT_LINES): string {
  const text = lines.join('\n');
  let a = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    a ^= text.charCodeAt(i);
    a = Math.imul(a, 0x01000193) >>> 0;
  }
  return `${BOT_CONSENT_VERSION}-${a.toString(16).padStart(8, '0')}-${text.length}`;
}

// ---------------------------------------------------------------------------------------------
// RECORDING FROM THE BROWSER, WITH NO BOT (prompt 14.6)
//
// Everything below is about the other way of recording a meeting: the person captures the
// meeting tab's sound and their own microphone from their own browser. Nothing joins the call.
// ---------------------------------------------------------------------------------------------

/**
 * What the person confirms before EVERY browser recording.
 *
 * FOUR LINES, NOT THREE, AND THE FIRST THREE ARE FACTS RATHER THAN PROMISES. The bot's three
 * lines are all things the person undertakes to do. Here the first thing to say is not a promise
 * at all, it is the part people do not realise: there is no bot, so nothing in the call gives the
 * game away. Saying "I will tell everyone" without first saying "nothing else will" leaves
 * somebody thinking Gyan announces itself the way the bot does.
 *
 * The third line names the real legal risk and refuses to pretend Gyan can resolve it. Several US
 * states require every person in a conversation to agree, and Gyan cannot know where anybody in
 * the call is sitting.
 */
export const BROWSER_CONSENT_LINES = [
  'Nobody else in this call will see a notetaker. There is no bot, and nothing tells the other people that Gyan is recording.',
  'Telling them is your job. Use the Tell the meeting button, or say it out loud, before you start.',
  'Some places require everyone’s permission, not just yours. Several US states are like this, and Gyan does not know which law applies to your call.',
  'I have the right to record this meeting, and I will tell the other people.',
] as const;

/** The heading above those lines, and the words on the tick box. */
export const BROWSER_CONSENT_TITLE = 'Before Gyan records';
export const BROWSER_CONSENT_TICK = 'I understand all four, and I confirm the last one';
export const BROWSER_CONSENT_NOT_TICKED = 'Tick the box above to start recording.';

/**
 * The sentence the person pastes into the meeting chat.
 *
 * THIS IS THE ONLY THING THAT TELLS THE OTHER PEOPLE, so it lives beside the consent wording
 * rather than in the screen that shows it. It is written as something a person would actually
 * send -- first person, short, and ending with a real way out -- because a sentence that reads
 * like a legal notice is a sentence nobody pastes.
 *
 * Kept under the 500 characters Google Meet allows, the same ceiling as the bot's notice, so it
 * can be pasted into the chat of any of the three platforms. A test holds it there.
 */
export const TELL_THE_MEETING_SENTENCE =
  'Just so everyone knows: I’m using an AI notetaker to transcribe this call and write a summary afterwards. Say the word if you’d rather I didn’t.';

/** Raise this whenever any of the browser words above change, so a fresh confirmation is asked for. */
export const BROWSER_CONSENT_VERSION = 'b1';

/**
 * A short fingerprint of the exact browser words confirmed, stored beside the confirmation.
 *
 * Same mechanism and same reason as botConsentFingerprint above, and deliberately a separate
 * function rather than a shared one taking a version: the two confirmations are different
 * statements about different things, and a single function would let a change to one silently
 * invalidate confirmations already stored for the other.
 *
 * The sentence the person pastes is folded in on purpose. It is part of what they are agreeing
 * to -- line 2 tells them to use it -- so changing it changes what was confirmed.
 */
export function browserConsentFingerprint(
  lines: readonly string[] = BROWSER_CONSENT_LINES,
  sentence: string = TELL_THE_MEETING_SENTENCE,
): string {
  const text = [...lines, sentence].join('\n');
  let a = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    a ^= text.charCodeAt(i);
    a = Math.imul(a, 0x01000193) >>> 0;
  }
  return `${BROWSER_CONSENT_VERSION}-${a.toString(16).padStart(8, '0')}-${text.length}`;
}
