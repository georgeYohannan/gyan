/**
 * DRAFT — PENDING LAWYER REVIEW.
 *
 * Every word Gyan says about recording somebody else's meeting lives in this one file. There are
 * several ways to record a meeting and each needs its own words, so this file holds all of them:
 *
 *   - THE BOT (prompt 14). A notetaker joins the call. Everybody can see it, and it says in the
 *     meeting chat that it is recording. `BOT_CONSENT_*` and `botChatNotice`.
 *   - THE BROWSER (prompt 14.6). The person records the call themselves, from their own browser.
 *     NOTHING joins the call and nobody else sees anything at all. `BROWSER_CONSENT_*` and
 *     `TELL_THE_MEETING_SENTENCE`.
 *   - A QUIET BOT (prompt 15.5). A notetaker joins and everybody can see it, but the platform will
 *     not let it write in the chat, so it cannot say that it is recording. GoTo Meeting is the one
 *     platform like this. `QUIET_BOT_CONSENT_*`.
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
// A BOT ON A PLATFORM THAT WILL NOT CARRY THE NOTICE (prompt 15.5)
//
// GoTo Meeting does not let a bot send chat messages at all. So on GoTo the sentence the bot says
// in the chat -- the thing that tells everybody else what is happening -- simply cannot be said.
// The founder was shown that gap on 2026-12-08 and chose to allow the platform with a warning
// rather than refuse it.
//
// These words are the warning. They are a SEPARATE set rather than a flag on the three above,
// because the third of those lines says "Gyan will also say so in the meeting chat when it joins",
// and on GoTo that is not true. Asking somebody to confirm a sentence that is false is worse than
// asking nothing.
// ---------------------------------------------------------------------------------------------

/**
 * What the person confirms before a bot goes to a platform that cannot say it is recording.
 *
 * FOUR LINES, AND THE FIRST TWO ARE FACTS RATHER THAN PROMISES, the same structure the browser
 * wording uses and for the same reason: the part people do not realise has to come before the part
 * they undertake. The first line names what is missing. The second names the one thing that IS
 * still true -- the bot is visibly in the participant list under its own name -- so this does not
 * read as secret recording, which it is not.
 *
 * The third line is the real legal risk, said in the same words as the browser set, because the
 * situation is the same: Gyan cannot know which law applies to the call.
 */
export const QUIET_BOT_CONSENT_LINES = [
  'This kind of call will not let Gyan write in the meeting chat, so it cannot say out loud that it is recording.',
  'Everybody will still see it in the list of people in the call, by name. Nothing is recorded in secret.',
  'Telling them is your job. Say it out loud before you start, because nothing else will.',
  'I have the right to record this meeting, and I will tell the other people.',
] as const;

/** The heading above those lines, and the words on the tick box. */
export const QUIET_BOT_CONSENT_TITLE = 'Before Gyan joins';
export const QUIET_BOT_CONSENT_TICK = 'I understand all four, and I confirm the last one';
export const QUIET_BOT_CONSENT_NOT_TICKED = 'Tick the box above to send the bot.';

/** Raise this whenever any of the quiet words above change, so a fresh confirmation is asked for. */
export const QUIET_BOT_CONSENT_VERSION = 'q1';

/**
 * A short fingerprint of the exact quiet words confirmed, stored beside the confirmation.
 *
 * A FOURTH separate function rather than one shared one taking a version, for the reason the other
 * three say: these are different statements about different things, and one function would let a
 * change to one silently invalidate confirmations already stored for the others.
 */
export function quietBotConsentFingerprint(
  lines: readonly string[] = QUIET_BOT_CONSENT_LINES,
): string {
  const text = lines.join('\n');
  let a = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    a ^= text.charCodeAt(i);
    a = Math.imul(a, 0x01000193) >>> 0;
  }
  return `${QUIET_BOT_CONSENT_VERSION}-${a.toString(16).padStart(8, '0')}-${text.length}`;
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

// ---------------------------------------------------------------------------------------------
// LETTING THE BOT JOIN BY ITSELF, FROM A CALENDAR (prompt 15)
//
// This is the words for the thing docs/decisions.md spent a dated entry refusing on 2026-11-21:
// an auto-join rule that records meetings the person has not looked at one by one. The founder
// reversed that on 2026-12-03, having been shown the argument. These lines are the only place in
// Gyan where that reversal is said out loud to the person it affects, which makes them the most
// important paragraph in this file.
// ---------------------------------------------------------------------------------------------

/**
 * What the person confirms ONCE, the first time they let Gyan join meetings by itself.
 *
 * ONCE, NOT PER MEETING, and that is the whole difficulty. The bot's three lines are confirmed
 * before every single bot, so each one is a statement about a meeting the person was looking at.
 * A rule is a standing instruction about meetings that do not exist yet, so the confirmation has
 * to cover a shape of thing rather than a thing. There is no honest way to make that as strong as
 * a per-meeting tick, so instead the lines say plainly what is being given up.
 *
 * FIVE LINES, AND THE FIRST FOUR ARE FACTS RATHER THAN PROMISES, the same structure the browser
 * wording uses. The first is the one people do not think about until it happens: a rule will pick
 * up meetings they have forgotten about. The second and third are the brakes, named here so the
 * person knows they exist before they need them. The fourth is what everybody else in those
 * meetings will see. Only the fifth is something the person undertakes.
 *
 * Stored on the calendar connection with its version and fingerprint, and copied onto every
 * single bot the rule creates, so no recording ever exists without a consent behind it.
 */
export const AUTO_JOIN_CONSENT_LINES = [
  'Gyan will join meetings you have not looked at one by one. A rule decides, and it will pick up meetings you had forgotten were in your calendar.',
  'You can stop any one of them. Turn a meeting off in Upcoming meetings and Gyan leaves it alone, even when the rule says otherwise.',
  'You can keep words out. Any meeting whose title contains a word on your skip list is never joined.',
  'Everybody in the call will see the notetaker, by name, and it says in the meeting chat that it is recording. Nothing is recorded in secret.',
  'I have the right to record these meetings, and I will tell the people in them.',
] as const;

/** The heading above those lines, and the words on the tick box. */
export const AUTO_JOIN_CONSENT_TITLE = 'Before Gyan joins by itself';
export const AUTO_JOIN_CONSENT_TICK = 'I understand all five, and I confirm the last one';
export const AUTO_JOIN_CONSENT_NOT_TICKED = 'Tick the box above to let Gyan join meetings by itself.';

/** Raise this whenever any of the auto-join words above change, so a fresh confirmation is asked for. */
export const AUTO_JOIN_CONSENT_VERSION = 'a1';

/**
 * A short fingerprint of the exact auto-join words confirmed.
 *
 * Same mechanism and same reason as the other two, and deliberately a third separate function
 * rather than one shared function taking a version: these are three different statements about
 * three different things, and a single function would let a change to one silently invalidate
 * confirmations already stored for the others.
 */
export function autoJoinConsentFingerprint(
  lines: readonly string[] = AUTO_JOIN_CONSENT_LINES,
): string {
  const text = lines.join('\n');
  let a = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    a ^= text.charCodeAt(i);
    a = Math.imul(a, 0x01000193) >>> 0;
  }
  return `${AUTO_JOIN_CONSENT_VERSION}-${a.toString(16).padStart(8, '0')}-${text.length}`;
}

// ---------------------------------------------------------------------------------------------
// RECORDING THE PEOPLE IN THE ROOM WITH YOU, ON A PHONE (prompt 17)
//
// The fifth and last set. This one is different from all four above in one way that changes the
// words: the people being recorded are standing next to the person recording them. There is no
// bot to see, no chat to paste into and no notetaker in a list -- but there is also nothing
// hidden, because a phone on the table and a person who can simply say it out loud is the most
// direct notice any of these five have.
// ---------------------------------------------------------------------------------------------

/**
 * What the person confirms ONCE, before their first phone recording.
 *
 * ONCE, NOT BEFORE EVERY RECORDING, which is the founder's decision of 2026-12-11 and is a
 * narrower promise than the browser's. The browser recording asks every time because nothing in
 * the call reveals it, so each recording is a separate thing somebody could forget they were
 * doing. Here the phone is on the table in front of everybody and the person is in the room:
 * asking them to re-read four paragraphs while a conversation is already running is friction that
 * buys nothing, and in practice it trains people to tap through it. So the full confirmation is
 * asked once and remembered against the person in `consent_records`, and every Record screen
 * afterwards carries PHONE_CONSENT_REMINDER, which is the part that is worth saying every time.
 * Once a recording is actually running, that instruction has nothing left to ask for, and
 * PHONE_RECORDING_NOTICE takes its place -- the one line here written for the room to read rather
 * than for the person holding the phone.
 *
 * FOUR LINES, AND THE FIRST THREE ARE FACTS RATHER THAN PROMISES, the same structure the browser
 * and auto-join wording use. The first is what people do not think about: Gyan records the whole
 * room, not just whoever is talking to them. The second names the legal risk honestly and refuses
 * to pretend Gyan can resolve it. The third is the thing people most want to know and are least
 * often told -- where the recording goes and that they can get rid of it. Only the fourth is
 * something the person undertakes.
 *
 * STILL DRAFT. Like the other four, these words have not been read by a lawyer, and
 * BOT_CONSENT_STATUS is shown on screen beside them.
 */
export const PHONE_CONSENT_LINES = [
  'Gyan records everyone the microphone can hear, not only you. Whoever is in the room is in the recording.',
  'Some places require everyone’s permission, not just yours. Several US states are like this, and Gyan does not know which law applies where you are sitting.',
  'The recording and its transcript are kept on your Gyan account, where you and your teammates can read them, and you can delete the note at any time.',
  'I have the right to record this conversation, and I will tell the people in the room.',
] as const;

/** The heading above those lines, and the words on the tick box. */
export const PHONE_CONSENT_TITLE = 'Before Gyan records the room';
export const PHONE_CONSENT_TICK = 'I understand all four, and I confirm the last one';
export const PHONE_CONSENT_NOT_TICKED = 'Tick the box above to start recording.';

/**
 * The one line that shows on EVERY Record screen, confirmation or no confirmation.
 *
 * This is what the product spec has asked for since week one -- "show a short reminder to tell
 * everyone that they are being recorded" -- and it is the half of the promise that survives
 * asking the long confirmation only once. It is deliberately an instruction rather than a
 * reassurance: the only thing that tells the other people is this person opening their mouth.
 */
export const PHONE_CONSENT_REMINDER =
  'Tell everyone in the room that you are recording, before you start.';

/**
 * The notice on the screen WHILE a phone recording is running.
 *
 * A SECOND LINE RATHER THAN REUSING THE REMINDER, because the reminder above is an instruction
 * about a moment that has passed. "Tell everyone in the room that you are recording, before you
 * start" was shown in the largest spot on the screen for the whole of a live recording, where it
 * asks for something nobody can still do. A notice that is stale is worse than no notice: it
 * occupies the place a real one would go.
 *
 * WRITTEN FOR SOMEBODY ELSE TO READ, which no other wording in this file is. Every other set here
 * is read by the person doing the recording, before anything starts. This one sits on a phone
 * lying on a table in a room, and the person who most needs it is whoever picks the phone up or
 * leans over to look at it. So it is in the present tense, it says what is happening rather than
 * what will happen, and it names the way out in the exact words printed on the button beside it,
 * because a way out somebody cannot find is not one.
 *
 * NOT REUSING TELL_THE_MEETING_SENTENCE, which was the first thing tried. That sentence is first
 * person and written to be pasted into a meeting chat by the person recording ("I'm using an AI
 * notetaker"). Read off somebody else's phone screen by a third party it is addressed to nobody.
 *
 * DELIBERATELY NOT FOLDED INTO phoneConsentFingerprint. The reminder is folded in because line
 * four is a promise to tell the room and the reminder is the instruction that makes that promise
 * actionable -- it is part of what the person agreed to. This is not: it is what Gyan shows to
 * other people afterwards. Folding it in would mean that rewording a notice on a screen silently
 * invalidated every confirmation already stored and asked thousands of people to re-read four
 * paragraphs for a change that did not touch what they agreed to.
 */
export const PHONE_RECORDING_NOTICE =
  'Gyan is recording this conversation. Anyone in the room can ask you to stop, and Stop recording ends it straight away.';

/** Raise this whenever any of the phone words above change, so a fresh confirmation is asked for. */
export const PHONE_CONSENT_VERSION = 'p1';

/**
 * A short fingerprint of the exact phone words confirmed, stored beside the confirmation.
 *
 * The fourth separate function rather than one shared one taking a version, for the fourth time
 * and the same reason: these are different statements about different things, and one function
 * would let a change to the browser's wording silently invalidate a confirmation somebody gave
 * about recording a room.
 *
 * THE REMINDER IS FOLDED IN on purpose, the way the browser's fingerprint folds in the sentence
 * it tells people to paste. Line four is a promise to tell the room, and the reminder is the
 * instruction that makes that promise actionable, so changing it changes what was agreed to.
 */
export function phoneConsentFingerprint(
  lines: readonly string[] = PHONE_CONSENT_LINES,
  reminder: string = PHONE_CONSENT_REMINDER,
): string {
  const text = [...lines, reminder].join('\n');
  let a = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    a ^= text.charCodeAt(i);
    a = Math.imul(a, 0x01000193) >>> 0;
  }
  return `${PHONE_CONSENT_VERSION}-${a.toString(16).padStart(8, '0')}-${text.length}`;
}
