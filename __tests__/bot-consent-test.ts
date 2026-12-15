/**
 * THE WORDS GYAN SAYS ABOUT RECORDING SOMEBODY ELSE'S MEETING.
 *
 * CLAUDE.md hard rule 8 is that Gyan never records or joins a meeting without a clear consent
 * notice for the people in it. That rule has three halves this file holds to account:
 *
 *   1. The wording is marked DRAFT until a lawyer has read it, and nobody may quietly take the
 *      marker off.
 *   2. The notice the bot says in the meeting exists in two places -- the app, which shows the
 *      person what will be said, and the server, which actually says it -- and they must be the
 *      same words.
 *   3. The server's idea of which confirmation is current must match the app's, or a confirmation
 *      somebody really gave would be refused (or, far worse, one they never gave accepted).
 */
import fs from 'fs';
import path from 'path';

import {
  BOT_CONSENT_LINES,
  BOT_CONSENT_STATUS,
  BOT_CONSENT_TICK,
  BOT_CONSENT_TITLE,
  BOT_CONSENT_VERSION,
  BROWSER_CONSENT_LINES,
  BROWSER_CONSENT_TICK,
  BROWSER_CONSENT_TITLE,
  BROWSER_CONSENT_VERSION,
  TELL_THE_MEETING_SENTENCE,
  AUTO_JOIN_CONSENT_LINES,
  AUTO_JOIN_CONSENT_NOT_TICKED,
  AUTO_JOIN_CONSENT_TICK,
  AUTO_JOIN_CONSENT_TITLE,
  AUTO_JOIN_CONSENT_VERSION,
  QUIET_BOT_CONSENT_LINES,
  QUIET_BOT_CONSENT_NOT_TICKED,
  QUIET_BOT_CONSENT_TICK,
  QUIET_BOT_CONSENT_TITLE,
  QUIET_BOT_CONSENT_VERSION,
  PHONE_CONSENT_LINES,
  PHONE_CONSENT_NOT_TICKED,
  PHONE_CONSENT_REMINDER,
  PHONE_CONSENT_TICK,
  PHONE_CONSENT_TITLE,
  PHONE_CONSENT_VERSION,
  PHONE_RECORDING_NOTICE,
  phoneConsentFingerprint,
  autoJoinConsentFingerprint,
  quietBotConsentFingerprint,
  botChatNotice as appNotice,
  botConsentFingerprint,
  browserConsentFingerprint,
} from '@/content/bot-consent';
import {
  BROWSER_CONSENT_HASH as serverBrowserHash,
  BROWSER_CONSENT_VERSION as serverBrowserVersion,
} from '../supabase/functions/join-recording/settings';
import {
  AUTO_JOIN_CONSENT_HASH as serverAutoJoinHash,
  AUTO_JOIN_CONSENT_VERSION as serverAutoJoinVersion,
  BOT_CONSENT_HASH as serverHash,
  BOT_CONSENT_VERSION as serverVersion,
  botChatNotice as serverNotice,
  consentExpectedFor,
  MAX_CHAT_NOTICE,
  QUIET_BOT_CONSENT_HASH as serverQuietHash,
  QUIET_BOT_CONSENT_VERSION as serverQuietVersion,
} from '../supabase/functions/bot/settings';

const root = path.join(__dirname, '..');

describe('the wording is DRAFT until a lawyer says otherwise', () => {
  test('and the marker is on the screen, not only in a file', () => {
    expect(BOT_CONSENT_STATUS).toBe('DRAFT');
    const screen = fs.readFileSync(path.join(root, 'src/app/(app)/(new)/meeting-link.tsx'), 'utf8');
    expect(screen).toContain('BOT_CONSENT_STATUS');
    expect(screen).toContain('a lawyer has not checked these words yet');
  });

  test('the file says plainly that it is not legal advice and claims nothing', () => {
    const file = fs.readFileSync(path.join(root, 'src/content/bot-consent.ts'), 'utf8');
    expect(file).toContain('PENDING LAWYER REVIEW');
    expect(file).toContain('Nothing here is legal advice');
    // The one sentence nobody but a lawyer may write, anywhere in Gyan.
    expect(file).not.toMatch(/\bHIPAA compliant\b|\bGDPR compliant\b/);
  });
});

describe('what the person confirms', () => {
  test('is three short promises about THIS meeting', () => {
    expect(BOT_CONSENT_LINES).toHaveLength(3);
    for (const line of BOT_CONSENT_LINES) {
      expect(line.length).toBeGreaterThan(20);
      expect(line.length).toBeLessThan(100);
      expect(line.endsWith('.')).toBe(true);
    }
  });

  test('covers the two things the founder asked for: the right to record, and telling people', () => {
    const all = BOT_CONSENT_LINES.join(' ').toLowerCase();
    expect(all).toContain('right to record');
    expect(all).toContain('tell everyone');
  });

  test('and the heading and the tick say what they are for', () => {
    expect(BOT_CONSENT_TITLE.length).toBeGreaterThan(0);
    expect(BOT_CONSENT_TICK.length).toBeGreaterThan(0);
  });
});

describe('the notice the bot says in the meeting', () => {
  test('IS THE SAME WORDS IN BOTH PLACES', () => {
    // The app shows what WILL be said; the server is what says it. Two copies exist because the
    // server must own the words it writes into a live call -- but they must not drift.
    for (const [name, asked] of [
      ['gyan Notetaker (Sam Carter)', 'Sam Carter'],
      ['gyan Notetaker', null],
      ['gyan Notetaker (Dr Ada Byron)', '  Ada Byron  '],
    ] as const) {
      expect(serverNotice(name, asked)).toBe(appNotice(name, asked));
    }
  });

  test('FITS IN A GOOGLE MEET CHAT MESSAGE, which is the strictest of the three platforms', () => {
    // Meet refuses anything over 500 characters. A notice that silently fails to send on one of
    // the three platforms would be worse than having no feature at all.
    expect(MAX_CHAT_NOTICE).toBe(500);
    const longest = serverNotice('gyan Notetaker (A Very Long Name Indeed)', 'Somebody With A Long Name');
    expect(longest.length).toBeLessThanOrEqual(MAX_CHAT_NOTICE);
  });

  test('says that it is recording, who asked for it, and what to do about it', () => {
    const notice = serverNotice('gyan Notetaker (Sam Carter)', 'Sam Carter');
    expect(notice).toContain('recording this meeting');
    expect(notice).toContain('Sam Carter');
    expect(notice).toContain('rather not be recorded');
  });

  test('works when nobody has set a name, rather than saying "at the request of null"', () => {
    for (const nothing of [null, '', '   ']) {
      const notice = serverNotice('gyan Notetaker', nothing);
      expect(notice).not.toContain('null');
      expect(notice).not.toContain('undefined');
      expect(notice).not.toContain('at the request of ');
    }
  });

  test('never names the bot service, only Gyan\'s own bot', () => {
    expect(serverNotice('gyan Notetaker', 'Sam').toLowerCase()).not.toContain('recall');
  });
});

describe('the app and the server agree which confirmation is current', () => {
  test('the version matches', () => {
    expect(serverVersion).toBe(BOT_CONSENT_VERSION);
  });

  test('AND SO DOES THE FINGERPRINT OF THE EXACT WORDS', () => {
    // The server mirrors this value as a plain string, because it cannot import from the app.
    // If somebody changes the words and forgets to change it, every bot would be refused -- so
    // this test is what turns that silent breakage into a loud one.
    expect(serverHash).toBe(botConsentFingerprint());
  });

  test('and the fingerprint really does change when the words do', () => {
    const changed = botConsentFingerprint([...BOT_CONSENT_LINES.slice(1), 'Something else entirely.']);
    expect(changed).not.toBe(botConsentFingerprint());
  });

  test('the version is in the fingerprint, so raising one moves the other', () => {
    expect(botConsentFingerprint()).toContain(BOT_CONSENT_VERSION);
  });
});

describe('the sign-in notice already promised this', () => {
  test('and it still does, so the two do not contradict each other', () => {
    // src/lib/consent.ts has said since the first week that Gyan "will never join or record a
    // meeting without a notice for the people in it". This round is what makes that true.
    const file = fs.readFileSync(path.join(root, 'src/lib/consent.ts'), 'utf8');
    expect(file).toContain('never join or record a meeting without a notice for the people in it');
  });
});

// ---------------------------------------------------------------------------------------------
// RECORDING FROM THE BROWSER, WITH NO BOT (prompt 14.6)
//
// This is the weaker-protected of Gyan's two ways of recording a meeting, and the wording has to
// carry the whole difference. With a bot there is a visible stranger in the call and a message in
// the chat, so the other people find out whether or not the person says anything. Here there is
// nothing: no bot, no message, no sign of any kind. The ONLY thing that tells the other people is
// the person choosing to tell them.
// ---------------------------------------------------------------------------------------------

describe('what the person confirms before recording from the browser', () => {
  test('is four lines, not the bot\u2019s three', () => {
    expect(BROWSER_CONSENT_LINES).toHaveLength(4);
    for (const line of BROWSER_CONSENT_LINES) {
      expect(line.length).toBeGreaterThan(20);
      expect(line.endsWith('.')).toBe(true);
    }
  });

  test('IT SAYS OUT LOUD THAT NOBODY ELSE WILL SEE A NOTETAKER', () => {
    // The thing people do not realise, and the reason this wording exists at all. Without it,
    // somebody assumes Gyan announces itself the way the bot does.
    const all = BROWSER_CONSENT_LINES.join(' ').toLowerCase();
    expect(all).toContain('nobody else');
    expect(all).toContain('notetaker');
    expect(all).toContain('no bot');
  });

  test('it says that telling the other people is the person\u2019s own job', () => {
    const all = BROWSER_CONSENT_LINES.join(' ').toLowerCase();
    expect(all).toContain('your job');
  });

  test('IT SAYS SOME PLACES NEED EVERYONE\u2019S PERMISSION, and that Gyan does not know which', () => {
    // Several US states require every person in a conversation to agree, and Gyan cannot know
    // where anybody in the call is sitting. Claiming otherwise would be the one thing this
    // wording must never do.
    const all = BROWSER_CONSENT_LINES.join(' ').toLowerCase();
    expect(all).toContain('everyone');
    expect(all).toContain('permission');
    expect(all).toMatch(/us states|united states/);
    expect(all).toContain('does not know');
  });

  test('and the last line is the thing actually being confirmed', () => {
    const last = BROWSER_CONSENT_LINES[BROWSER_CONSENT_LINES.length - 1].toLowerCase();
    expect(last).toContain('right to record');
    expect(last).toContain('tell the other people');
  });

  test('IT IS STRONGER THAN THE BOT\u2019S WORDING, not a copy of it', () => {
    const browser = BROWSER_CONSENT_LINES.join(' ').toLowerCase();
    const bot = BOT_CONSENT_LINES.join(' ').toLowerCase();
    // Three things the browser wording says that the bot's does not need to.
    for (const only of ['nobody else', 'no bot', 'permission']) {
      expect(browser).toContain(only);
      expect(bot).not.toContain(only);
    }
    expect(browser.length).toBeGreaterThan(bot.length);
  });

  test('the heading and the tick are its own, not the bot\u2019s', () => {
    expect(BROWSER_CONSENT_TITLE).not.toBe(BOT_CONSENT_TITLE);
    expect(BROWSER_CONSENT_TICK).not.toBe(BOT_CONSENT_TICK);
    expect(BROWSER_CONSENT_TICK.toLowerCase()).toContain('four');
  });

  test('the DRAFT marker is on the recording screen too, not only in the file', () => {
    const screen = fs.readFileSync(path.join(root, 'src/app/(app)/(new)/record-meeting.tsx'), 'utf8');
    expect(screen).toContain('BOT_CONSENT_STATUS');
    expect(screen).toContain('a lawyer has not checked these words yet');
  });

  test('NOTHING CAN RECORD BEFORE THE TICK, and the screen is built so it cannot', () => {
    // Not "the button is disabled" -- the whole stage does not exist until `confirmed` is true.
    // Read as text because the screen needs a browser, a login and a shared tab to render.
    const screen = fs.readFileSync(path.join(root, 'src/app/(app)/(new)/record-meeting.tsx'), 'utf8');
    const start = screen.indexOf('record-meeting-start');
    const gate = screen.indexOf('{confirmed ? (');
    expect(gate).toBeGreaterThan(0);
    expect(start).toBeGreaterThan(gate);
  });
});

describe('the sentence the person pastes into the meeting chat', () => {
  test('exists, because it is the only thing that tells the other people', () => {
    expect(TELL_THE_MEETING_SENTENCE.length).toBeGreaterThan(40);
  });

  test('says it is being transcribed, and offers a way out', () => {
    const said = TELL_THE_MEETING_SENTENCE.toLowerCase();
    expect(said).toContain('transcribe');
    expect(said).toMatch(/rather i didn|say the word/);
  });

  test('FITS IN A GOOGLE MEET CHAT MESSAGE, the strictest of the three platforms', () => {
    expect(TELL_THE_MEETING_SENTENCE.length).toBeLessThanOrEqual(500);
  });

  test('is written as a person would send it, not as a legal notice', () => {
    // First person, and no wording nobody would ever paste.
    expect(TELL_THE_MEETING_SENTENCE).toMatch(/I\u2019m|I'm/);
    for (const stiff of ['hereby', 'pursuant', 'consent to the processing', 'data subject']) {
      expect(TELL_THE_MEETING_SENTENCE.toLowerCase()).not.toContain(stiff);
    }
  });

  test('never names the bot service or any vendor', () => {
    expect(TELL_THE_MEETING_SENTENCE.toLowerCase()).not.toMatch(/recall|deepgram|claude|anthropic/);
  });
});

describe('the app and the server agree on the browser wording', () => {
  test('the version matches', () => {
    expect(serverBrowserVersion).toBe(BROWSER_CONSENT_VERSION);
  });

  test('AND SO DOES THE FINGERPRINT OF THE EXACT WORDS', () => {
    // The server mirrors this as a plain string because it cannot import from the app. Change
    // the words and forget this, and every recording would refuse to be written up -- so this
    // test is what turns silent breakage into a loud failure before it ships.
    expect(serverBrowserHash).toBe(browserConsentFingerprint());
  });

  test('the two kinds of consent cannot be mistaken for each other', () => {
    expect(BROWSER_CONSENT_VERSION).not.toBe(BOT_CONSENT_VERSION);
    expect(browserConsentFingerprint()).not.toBe(botConsentFingerprint());
  });

  test('the fingerprint changes when the lines change', () => {
    const changed = browserConsentFingerprint([...BROWSER_CONSENT_LINES.slice(1), 'Something else.']);
    expect(changed).not.toBe(browserConsentFingerprint());
  });

  test('AND WHEN THE PASTED SENTENCE CHANGES, because that is part of what was agreed', () => {
    // Line two tells the person to use that sentence, so changing it changes the agreement.
    const changed = browserConsentFingerprint(BROWSER_CONSENT_LINES, 'Something else entirely.');
    expect(changed).not.toBe(browserConsentFingerprint());
  });

  test('the version is in the fingerprint, so raising one moves the other', () => {
    expect(browserConsentFingerprint()).toContain(BROWSER_CONSENT_VERSION);
  });
});

describe('the one file holds both, and says so', () => {
  test('the DRAFT marker covers the browser wording as well as the bot\u2019s', () => {
    const file = fs.readFileSync(path.join(root, 'src/content/bot-consent.ts'), 'utf8');
    expect(file).toContain('BROWSER_CONSENT_LINES');
    expect(file).toContain('PENDING LAWYER REVIEW');
    expect(file).toContain('Nothing here is legal advice');
    expect(file).not.toMatch(/\bHIPAA compliant\b|\bGDPR compliant\b/);
  });

  test('and the file explains why it is still called bot-consent', () => {
    const file = fs.readFileSync(path.join(root, 'src/content/bot-consent.ts'), 'utf8');
    expect(file).toContain('still called bot-consent.ts');
  });
});

describe('what the person confirms before Gyan joins meetings by itself', () => {
  // This is the wording for the thing docs/decisions.md spent a dated entry refusing on
  // 2026-11-21, and that the founder reversed on 2026-12-03. These lines are the only place in
  // Gyan where the reversal is said out loud to the person it affects.

  test('it is asked ONCE, so it has to say what is being given up', () => {
    expect(AUTO_JOIN_CONSENT_LINES).toHaveLength(5);
    // The first line is the part people do not think about until it happens.
    expect(AUTO_JOIN_CONSENT_LINES[0]).toContain('not looked at one by one');
    expect(AUTO_JOIN_CONSENT_LINES[0]).toContain('forgotten');
  });

  test('both brakes are named before the person needs them', () => {
    const all = AUTO_JOIN_CONSENT_LINES.join(' ');
    // Turning one meeting off has to beat the rule, and the person has to know it does.
    expect(all).toContain('Turn a meeting off');
    expect(all).toContain('skip list');
  });

  test('it says everybody in the call will see the notetaker', () => {
    // CLAUDE.md hard rule 8: never record or join without a clear notice for the people in it.
    const all = AUTO_JOIN_CONSENT_LINES.join(' ');
    expect(all).toContain('Everybody in the call will see');
    expect(all).toContain('meeting chat');
    expect(all).toContain('Nothing is recorded in secret');
  });

  test('only the LAST line is something the person undertakes', () => {
    // The first four are facts, the same structure the browser wording uses. A promise the
    // person cannot keep is worse than a fact they did not know.
    expect(AUTO_JOIN_CONSENT_LINES[4]).toMatch(/^I /);
    for (const line of AUTO_JOIN_CONSENT_LINES.slice(0, 4)) {
      expect(line).not.toMatch(/^I /);
    }
  });

  test('every line is a short, plain sentence', () => {
    for (const line of AUTO_JOIN_CONSENT_LINES) {
      expect(line.length).toBeLessThan(200);
      expect(line.trim()).toBe(line);
      expect(line).toMatch(/[.!]$/);
    }
  });

  test('there is a heading, a tick and a refusal, and the tick names the count', () => {
    expect(AUTO_JOIN_CONSENT_TITLE).toBe('Before Gyan joins by itself');
    expect(AUTO_JOIN_CONSENT_TICK).toContain('five');
    expect(AUTO_JOIN_CONSENT_NOT_TICKED).toContain('Tick the box');
  });
});

describe('the app and the server agree on the auto-join wording', () => {
  test('the version matches', () => {
    expect(serverAutoJoinVersion).toBe(AUTO_JOIN_CONSENT_VERSION);
  });

  test('AND SO DOES THE FINGERPRINT OF THE EXACT WORDS', () => {
    // The server mirrors this as a plain string because it cannot import from the app. Change
    // the words and forget this, and a calendar rule would refuse to schedule anything -- so
    // this test is what turns silent breakage into a loud failure before it ships.
    expect(serverAutoJoinHash).toBe(autoJoinConsentFingerprint());
  });

  test('all THREE kinds of consent are told apart, and none can stand in for another', () => {
    const versions = [BOT_CONSENT_VERSION, BROWSER_CONSENT_VERSION, AUTO_JOIN_CONSENT_VERSION];
    expect(new Set(versions).size).toBe(3);
    const prints = [botConsentFingerprint(), browserConsentFingerprint(), autoJoinConsentFingerprint()];
    expect(new Set(prints).size).toBe(3);
  });

  test('the fingerprint changes when the lines change', () => {
    const changed = autoJoinConsentFingerprint([
      ...AUTO_JOIN_CONSENT_LINES.slice(1),
      'Something else.',
    ]);
    expect(changed).not.toBe(autoJoinConsentFingerprint());
  });

  test('the version is in the fingerprint, so raising one moves the other', () => {
    expect(autoJoinConsentFingerprint()).toContain(AUTO_JOIN_CONSENT_VERSION);
  });

  test('the DRAFT marker covers the auto-join wording too', () => {
    const file = fs.readFileSync(path.join(root, 'src/content/bot-consent.ts'), 'utf8');
    expect(file).toContain('AUTO_JOIN_CONSENT_LINES');
    // The reversal is recorded where the words are, not only in a decisions file.
    expect(file).toContain('2026-11-21');
    expect(file).toContain('2026-12-03');
  });
});

// ---------------------------------------------------------------------------------------------
// A platform that will not carry the notice (prompt 15.5)
// ---------------------------------------------------------------------------------------------
// GoTo Meeting does not let a bot send chat messages, so the sentence the bot says in the chat --
// the thing that tells everybody else what is happening -- cannot be said there at all. The
// founder was shown that gap on 2026-12-08 and chose to allow the platform with a warning. These
// are the words of that warning, and this is what keeps them honest.

describe('what the person confirms when the bot cannot say it is recording', () => {
  test('four lines, and only the last is a promise', () => {
    expect(QUIET_BOT_CONSENT_LINES).toHaveLength(4);
    expect(QUIET_BOT_CONSENT_LINES[3]).toMatch(/^I /);
    for (const line of QUIET_BOT_CONSENT_LINES.slice(0, 3)) {
      expect(line).not.toMatch(/^I /);
    }
  });

  test('IT DOES NOT CLAIM THE CHAT NOTICE, which is the whole point', () => {
    // The ordinary third line says "Gyan will also say so in the meeting chat when it joins", and
    // on this platform that is false. Asking somebody to confirm a sentence that is not true is
    // worse than asking nothing, which is why these are separate words rather than a flag.
    const all = QUIET_BOT_CONSENT_LINES.join(' ');
    expect(all).not.toContain('will also say so in the meeting chat');
    expect(all.toLowerCase()).toContain('cannot say out loud that it is recording');
  });

  test('it says what IS still true, so it does not read as secret recording', () => {
    const all = QUIET_BOT_CONSENT_LINES.join(' ');
    expect(all).toContain('list of people in the call');
    expect(all).toContain('Nothing is recorded in secret');
  });

  test('and it says plainly that telling the room is the person\u2019s job', () => {
    expect(QUIET_BOT_CONSENT_LINES.join(' ')).toContain('Telling them is your job');
  });

  test('the heading, the tick and the nudge all exist and count the lines right', () => {
    expect(QUIET_BOT_CONSENT_TITLE).toBe('Before Gyan joins');
    expect(QUIET_BOT_CONSENT_TICK).toContain('four');
    expect(QUIET_BOT_CONSENT_NOT_TICKED).toContain('Tick the box');
  });
});

describe('the app and the server agree on the quiet wording too', () => {
  test('the version matches', () => {
    expect(serverQuietVersion).toBe(QUIET_BOT_CONSENT_VERSION);
  });

  test('AND SO DOES THE FINGERPRINT OF THE EXACT WORDS', () => {
    // Same mechanism as the other three: the server mirrors a plain string because it cannot
    // import from the app, and this test turns a forgotten update into a loud failure rather
    // than every GoTo bot being silently refused.
    expect(serverQuietHash).toBe(quietBotConsentFingerprint());
  });

  test('it is a FOURTH separate fingerprint, not a reused one', () => {
    const prints = [
      botConsentFingerprint(),
      browserConsentFingerprint(),
      autoJoinConsentFingerprint(),
      quietBotConsentFingerprint(),
    ];
    expect(new Set(prints).size).toBe(4);
    const versions = [
      BOT_CONSENT_VERSION,
      BROWSER_CONSENT_VERSION,
      AUTO_JOIN_CONSENT_VERSION,
      QUIET_BOT_CONSENT_VERSION,
    ];
    expect(new Set(versions).size).toBe(4);
  });

  test('the fingerprint changes when the lines change', () => {
    const changed = quietBotConsentFingerprint([
      ...QUIET_BOT_CONSENT_LINES.slice(1),
      'Something else.',
    ]);
    expect(changed).not.toBe(quietBotConsentFingerprint());
  });

  test('the version is in the fingerprint, so raising one moves the other', () => {
    expect(quietBotConsentFingerprint()).toContain(QUIET_BOT_CONSENT_VERSION);
  });
});

describe('WHICH CONFIRMATION THE SERVER DEMANDS COMES FROM THE PLATFORM, not the request', () => {
  test('a platform that can say it is recording gets the ordinary words', () => {
    expect(consentExpectedFor({ chatNotice: true })).toEqual({
      version: BOT_CONSENT_VERSION,
      hash: botConsentFingerprint(),
    });
  });

  test('and one that cannot gets the quiet words', () => {
    expect(consentExpectedFor({ chatNotice: false })).toEqual({
      version: QUIET_BOT_CONSENT_VERSION,
      hash: quietBotConsentFingerprint(),
    });
  });

  test('so the two can never be swapped by whatever a request says', () => {
    // Either way round, the words somebody confirmed would not describe what is about to happen.
    const ordinary = consentExpectedFor({ chatNotice: true });
    const quiet = consentExpectedFor({ chatNotice: false });
    expect(ordinary.hash).not.toBe(quiet.hash);
    expect(ordinary.version).not.toBe(quiet.version);
  });
});

// -----------------------------------------------------------------------------------------------
/**
 * RECORDING THE ROOM, AND THE ONE LINE WRITTEN FOR THE ROOM RATHER THAN FOR THE PERSON.
 *
 * The phone set is the only one of the five with no server half -- a phone recording never asks a
 * bot to join anything -- so what is held to account here is the wording itself, and in particular
 * the difference between the two short lines. One is an instruction to the person before they
 * start. The other is a notice other people read while it is running. Collapsing them back into
 * one line is the mistake this block exists to catch.
 */
describe('the words for recording a room', () => {
  test('the reminder is an instruction about the moment BEFORE', () => {
    expect(PHONE_CONSENT_REMINDER).toContain('before you start');
  });

  test('and the live notice is a statement about NOW', () => {
    expect(PHONE_RECORDING_NOTICE).toContain('is recording this conversation');
    // Which is the whole reason it is a second line. An instruction for a moment that has passed
    // was on the screen for the entire length of every recording until 2026-12-14.
    expect(PHONE_RECORDING_NOTICE).not.toContain('before you start');
    expect(PHONE_RECORDING_NOTICE).not.toBe(PHONE_CONSENT_REMINDER);
  });

  test('the notice names a way out, in the words really printed on the button', () => {
    expect(PHONE_RECORDING_NOTICE).toContain('Stop recording');
    expect(PHONE_RECORDING_NOTICE.toLowerCase()).toContain('ask you to stop');
  });

  /**
   * It is read off somebody else's phone by somebody who did not set it up, so it is addressed to
   * them. TELL_THE_MEETING_SENTENCE was the first thing tried here and is the counter-example:
   * first person, written to be pasted into a meeting chat, and addressed to nobody if it is
   * simply sitting on a screen.
   */
  test('it is not written in the first person, unlike the sentence meant for a chat', () => {
    expect(PHONE_RECORDING_NOTICE).not.toMatch(/\bI\b|\bI’m\b|\bmy\b/);
    expect(TELL_THE_MEETING_SENTENCE).toMatch(/\bI’m\b/);
    expect(PHONE_RECORDING_NOTICE).not.toBe(TELL_THE_MEETING_SENTENCE);
  });

  /**
   * DELIBERATELY OUTSIDE THE FINGERPRINT, which is the opposite of the choice made for the
   * reminder on the line above it. The reminder is part of what the person agreed to -- line four
   * promises to tell the room and the reminder is what makes that promise actionable. The notice
   * is what Gyan shows to other people afterwards. Folding it in would mean rewording a line on a
   * screen silently threw away every confirmation already stored.
   */
  test('rewording the live notice does NOT invalidate confirmations already given', () => {
    const before = phoneConsentFingerprint();
    expect(phoneConsentFingerprint(PHONE_CONSENT_LINES, PHONE_CONSENT_REMINDER)).toBe(before);
    expect(before).not.toContain('Stop recording');
    // The reminder, by contrast, IS in it.
    expect(phoneConsentFingerprint(PHONE_CONSENT_LINES, 'Something else.')).not.toBe(before);
  });

  test('the heading, the tick and the nudge all exist and count the lines right', () => {
    expect(PHONE_CONSENT_TITLE).toBe('Before Gyan records the room');
    expect(PHONE_CONSENT_TICK).toContain('four');
    expect(PHONE_CONSENT_LINES).toHaveLength(4);
    expect(PHONE_CONSENT_NOT_TICKED).toContain('Tick the box');
  });

  test('it is a FIFTH separate fingerprint, not a reused one', () => {
    const prints = [
      botConsentFingerprint(),
      browserConsentFingerprint(),
      autoJoinConsentFingerprint(),
      quietBotConsentFingerprint(),
      phoneConsentFingerprint(),
    ];
    expect(new Set(prints).size).toBe(5);
    const versions = [
      BOT_CONSENT_VERSION,
      BROWSER_CONSENT_VERSION,
      AUTO_JOIN_CONSENT_VERSION,
      QUIET_BOT_CONSENT_VERSION,
      PHONE_CONSENT_VERSION,
    ];
    expect(new Set(versions).size).toBe(5);
  });
});

describe('the one file holds all of the wording, and says so', () => {
  test('the quiet set is in it, with the date the founder chose it', () => {
    const file = fs.readFileSync(path.join(root, 'src/content/bot-consent.ts'), 'utf8');
    expect(file).toContain('QUIET_BOT_CONSENT_LINES');
    expect(file).toContain('GoTo Meeting');
    // The choice is recorded where the words are, not only in a decisions file.
    expect(file).toContain('2026-12-08');
  });

  test('and the DRAFT marker still covers everything in it', () => {
    expect(BOT_CONSENT_STATUS).toBe('DRAFT');
  });
});
