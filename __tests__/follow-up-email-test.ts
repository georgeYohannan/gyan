/**
 * What a follow-up email looks like (prompt 21).
 *
 * It carries THE PERSON'S OWN WORDS. Gyan's job is to deliver them without reshaping them and to
 * add nothing but the one footer saying why the email arrived -- so most of these tests are
 * about what is NOT added.
 */
import { baseCode, messageForSendError, renderFollowUp, TRANSLATED_LABEL } from '../supabase/functions/follow-up/email';

const base = {
  subject: 'Where we got to',
  body: 'Hi all,\n\nThanks for the call. We ship on Friday.\n\nTell me if I have that wrong.',
  fromName: 'Priya Shah',
  noteUrl: 'https://gyan.expo.app/note/note-1',
  language: 'en',
  languageName: 'English',
  translated: false,
};

const render = (over: Partial<typeof base> = {}) => renderFollowUp({ ...base, ...over });

describe('the person’s own words', () => {
  test('a blank line becomes a new paragraph, as somebody typing it would expect', () => {
    const { html } = render();
    expect((html.match(/<p /g) ?? []).length).toBe(3);
    expect(html).toContain('Thanks for the call. We ship on Friday.');
  });

  test('a single line break stays a line break inside its paragraph', () => {
    const { html } = render({ body: 'One\nTwo' });
    expect(html).toContain('One<br>Two');
  });

  test('the plain-text half is the words as they were typed', () => {
    expect(render().text).toContain('Hi all,\n\nThanks for the call.');
  });
});

describe('nothing it does not need is added', () => {
  test('no heading, no summary, no to-do list of Gyan’s own', () => {
    const { html, text } = render();
    for (const word of ['Key points', 'Decisions', 'Action items', 'Open questions']) {
      expect(html).not.toContain(word);
      expect(text).not.toContain(word);
    }
  });

  test('the one footer says who sent it and where it came from', () => {
    const { html, text } = render();
    expect(html).toContain('Priya Shah sent this from their meeting notes in gyan.');
    expect(html).toContain('https://gyan.expo.app/note/note-1');
    expect(text).toContain('Priya Shah sent this from their meeting notes in gyan.');
  });
});

describe('the subject is one line', () => {
  test('a newline in it is flattened, because a header ends at one', () => {
    expect(render({ subject: 'Hello\nBcc: attacker@evil.example' }).subject).not.toContain('\n');
  });

  test('an empty subject gets a real one rather than going out blank', () => {
    expect(render({ subject: '   ' }).subject).toBe('Follow-up');
  });
});

describe('HTML can never come out of somebody’s typing', () => {
  test('a script tag is characters on screen, not a script', () => {
    const { html } = render({ body: 'Look: <script>alert(1)</script>' });
    expect(html).toContain('&lt;script&gt;');
    expect(html).not.toContain('<script>alert');
  });

  test('a quote and an ampersand survive as themselves', () => {
    const { html } = render({ body: 'Tom & Jerry said "hello"' });
    expect(html).toContain('Tom &amp; Jerry');
    expect(html).toContain('&quot;hello&quot;');
  });

  test('the footer’s address is escaped too', () => {
    const { html } = render({ noteUrl: 'https://x.example/"onload="alert(1)' });
    expect(html).not.toContain('onload="alert(1)"');
  });
});

describe('rule 7: a translation says so', () => {
  test('nothing says Translated by AI when nothing was translated', () => {
    expect(render().html).not.toContain(TRANSLATED_LABEL);
    expect(render().text).not.toContain(TRANSLATED_LABEL);
  });

  test('a translated email carries the label, the language, and what was left alone', () => {
    const { html, text } = render({ translated: true, language: 'es', languageName: 'Spanish' });
    expect(html).toContain(TRANSLATED_LABEL);
    expect(html).toContain('Spanish');
    expect(html).toContain('Names, numbers and times are unchanged.');
    expect(text).toContain(TRANSLATED_LABEL);
  });
});

describe('right to left', () => {
  test('Arabic words are marked as reading right to left', () => {
    expect(render({ language: 'ar' }).html).toContain('dir="rtl"');
  });

  test('and English is not', () => {
    expect(render().html).toContain('dir="ltr"');
  });

  test('a country code does not change which way it reads', () => {
    expect(baseCode('ar-EG')).toBe('ar');
    expect(baseCode(null)).toBe('en');
    expect(render({ language: 'ar-EG' }).html).toContain('dir="rtl"');
  });
});

describe('a mail server’s refusal becomes a sentence', () => {
  test.each([
    ['550 mailbox unavailable', 'That address was refused by the mail server.'],
    ['554 rejected', 'The mail server refused the message.'],
    ['421 too busy', 'The mail server was busy. Please try again in a minute.'],
    ['something else entirely', 'Gyan could not send that email just now.'],
  ])('%s', (problem, said) => {
    expect(messageForSendError(problem)).toBe(said);
  });
});
