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
  botChatNotice as appNotice,
  botConsentFingerprint,
  browserConsentFingerprint,
} from '@/content/bot-consent';
import {
  BROWSER_CONSENT_HASH as serverBrowserHash,
  BROWSER_CONSENT_VERSION as serverBrowserVersion,
} from '../supabase/functions/join-recording/settings';
import {
  BOT_CONSENT_HASH as serverHash,
  BOT_CONSENT_VERSION as serverVersion,
  botChatNotice as serverNotice,
  MAX_CHAT_NOTICE,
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
