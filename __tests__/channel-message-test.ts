/**
 * WHAT GOES INTO A CHANNEL, and more importantly what does not.
 *
 * The test that matters most here is the privacy one. `account_privacy.email_summaries` is the
 * switch from prompt 11: with it off, a recap email carries the title, the date and a link and
 * nothing that was said. A channel post is the same promise to the same people and obeys the
 * same switch -- and a channel is WORSE than an email if it leaks, because a channel has an
 * audience the sender did not choose person by person.
 *
 * So these tests do not check that a flag was read. They take the JSON that would really go to
 * Slack and to Microsoft, flatten every string in it, and insist the words of the meeting are
 * not in there anywhere. A flag can be read correctly and the text still reach the wire through
 * some other field; only looking at the whole payload catches that.
 */
import {
  CHANNEL_MESSAGES,
  HELD_BACK_LINE,
  MAX_POST_CHARS,
  addressBelongsTo,
  fit,
  isChannelKind,
  isSlackWebhook,
  isTeamsWebhook,
  payloadFor,
  whyNotATeamsWebhook,
} from '../supabase/functions/_shared/channels/index';
import { buildPost, plainDate, plainLength, type Claimed } from '../supabase/functions/channels/message';

const APP = 'https://gyan.expo.app';
const NOTE = '11111111-2222-4333-8444-555555555555';

const CLAIMED: Claimed = {
  note_title: 'Weekly team call',
  note_date: '2027-01-05T10:00:00Z',
  duration_seconds: 2880,
  overview: 'The team agreed to hold the Acme pricing until legal clears the annual terms.',
  action_items: [
    { text: 'Send the pricing deck to Acme', owner: 'Sam Carter', due: 'by Friday' },
    { text: 'Confirm the data clause', owner: null, due: null },
  ],
  summaries_allowed: true,
};

/** Every string anywhere in a payload, however deeply nested. */
function everyString(value: unknown, found: string[] = []): string[] {
  if (typeof value === 'string') found.push(value);
  else if (Array.isArray(value)) for (const v of value) everyString(v, found);
  else if (value && typeof value === 'object') for (const v of Object.values(value)) everyString(v, found);
  return found;
}

describe('building a post', () => {
  test('it carries the title, the date, the length, the overview, the to-dos and a link', () => {
    const post = buildPost(CLAIMED, NOTE, APP);
    expect(post.title).toBe('Weekly team call');
    expect(post.when).toBe('Tue 5 Jan');
    expect(post.howLong).toBe('48 min');
    expect(post.overview).toContain('Acme pricing');
    expect(post.actionItems).toHaveLength(2);
    expect(post.noteUrl).toBe(`${APP}/note/${NOTE}`);
    expect(post.heldBack).toBe(false);
  });

  test('a note with no title gets a plain fallback, not the word null', () => {
    const post = buildPost({ ...CLAIMED, note_title: null }, NOTE, APP);
    expect(post.title).toBe('A note in gyan');
  });

  test('a pasted note has no length, and says nothing rather than "0 min"', () => {
    expect(plainLength(null)).toBe('');
    expect(plainLength(0)).toBe('');
    expect(plainLength(3840)).toBe('1 h 04 min');
  });

  test('an unreadable date is empty rather than "Invalid Date"', () => {
    expect(plainDate('not a date')).toBe('');
  });

  test('a trailing slash on the app address does not make a double slash in the link', () => {
    expect(buildPost(CLAIMED, NOTE, 'https://gyan.expo.app/').noteUrl).toBe(`${APP}/note/${NOTE}`);
  });
});

describe('the privacy setting really posts less', () => {
  const held = buildPost({ ...CLAIMED, summaries_allowed: false }, NOTE, APP);

  test('the overview and the to-dos are left out entirely, not emptied', () => {
    // Omitted rather than empty: an empty string would draw a blank paragraph into the card and
    // quietly say "this meeting had no summary", which is a different and untrue thing.
    expect(held.overview).toBeUndefined();
    expect(held.actionItems).toBeUndefined();
    expect(held.heldBack).toBe(true);
  });

  test.each(['slack', 'teams'] as const)(
    'nothing anybody said reaches the %s payload, anywhere in it',
    (kind) => {
      const words = everyString(payloadFor(kind, held)).join(' | ');
      expect(words).toContain('Weekly team call');
      expect(words).toContain(`${APP}/note/${NOTE}`);
      // The meeting's own words, from the overview and from both to-dos.
      expect(words).not.toContain('Acme pricing');
      expect(words).not.toContain('Send the pricing deck');
      expect(words).not.toContain('Confirm the data clause');
      expect(words).not.toContain('Sam Carter');
    },
  );

  test.each(['slack', 'teams'] as const)(
    'the %s post says out loud that it was shortened',
    (kind) => {
      expect(everyString(payloadFor(kind, held)).join(' ')).toContain(HELD_BACK_LINE);
    },
  );

  test.each(['slack', 'teams'] as const)(
    'and an ordinary %s post does NOT carry that line',
    (kind) => {
      const open = payloadFor(kind, buildPost(CLAIMED, NOTE, APP));
      expect(everyString(open).join(' ')).not.toContain(HELD_BACK_LINE);
      expect(everyString(open).join(' ')).toContain('Send the pricing deck');
    },
  );
});

describe('the payloads themselves', () => {
  const post = buildPost(CLAIMED, NOTE, APP);

  test('a Slack message has the fallback text that phone notifications use', () => {
    // Without `text`, a Slack message shows as empty in a notification and in any client that
    // cannot draw blocks. It is not decoration.
    const payload = slackOf(post);
    expect(typeof payload.text).toBe('string');
    expect(payload.text as string).toContain('Weekly team call');
  });

  test('a title cannot smuggle a link into anything Slack parses', () => {
    // `<https://somewhere|click me>` is Slack's LINK syntax, not decoration, and a note's title
    // is written by Claude from a transcript -- which prompt 11 settled is words somebody said
    // and never an instruction. So it must not survive into a field Slack parses as mrkdwn.
    //
    // It is checked FIELD BY FIELD rather than over the whole payload, because the header block
    // is `plain_text`, which Slack does not parse at all: there the characters show inertly, and
    // escaping them would print a literal `&lt;` on everybody's screen. Asserting "nowhere in the
    // payload" would therefore demand the wrong fix.
    const nasty = slackOf(buildPost({ ...CLAIMED, note_title: '<https://evil.example|click me>' }, NOTE, APP));

    const parsed = parsedTextOf(nasty);
    expect(parsed.length).toBeGreaterThan(1);
    for (const text of parsed) expect(text).not.toContain('<https://evil.example|');
    expect(parsed.join(' ')).toContain('&lt;https://evil.example');

    // And it really is still readable in the header, rather than silently dropped.
    expect(everyString(nasty).join(' ')).toContain('click me');
  });

  /** Every string Slack renders as mrkdwn: the top-level fallback, and every `mrkdwn` object. */
  function parsedTextOf(payload: Record<string, unknown>): string[] {
    const out: string[] = [];
    if (typeof payload.text === 'string') out.push(payload.text);
    const walk = (value: unknown) => {
      if (Array.isArray(value)) value.forEach(walk);
      else if (value && typeof value === 'object') {
        const node = value as Record<string, unknown>;
        if (node.type === 'mrkdwn' && typeof node.text === 'string') out.push(node.text);
        Object.values(node).forEach(walk);
      }
    };
    walk(payload.blocks);
    return out;
  }

  test('a Teams card asks for a version Teams actually renders', () => {
    const card = (payloadFor('teams', post).attachments as Record<string, unknown>[])[0];
    const content = card.content as Record<string, unknown>;
    expect(content.version).toBe('1.4');
    expect(content.type).toBe('AdaptiveCard');
  });

  test('a Teams attachment carries contentUrl: null, which Microsoft calls required', () => {
    // THE FIELD IS PRESENT AND IT IS NULL, and both halves are the point. Microsoft's connector
    // reference lists `contentUrl` as required with "Value should always be null", so an
    // attachment without the key is not the shape they document. Omitting it is how a request
    // can be accepted and no message appear, which is what happened on 2026-12-23.
    const card = (payloadFor('teams', post).attachments as Record<string, unknown>[])[0];
    expect('contentUrl' in card).toBe(true);
    expect(card.contentUrl).toBeNull();
  });

  test('every Teams text block wraps, so a long to-do is not cut off mid-word', () => {
    const card = (payloadFor('teams', post).attachments as Record<string, unknown>[])[0];
    const body = (card.content as Record<string, unknown>).body as Record<string, unknown>[];
    for (const block of body) {
      if (block.type === 'TextBlock') expect(block.wrap).toBe(true);
    }
  });

  function slackOf(p: typeof post) {
    return payloadFor('slack', p) as Record<string, unknown>;
  }
});

describe('a post too long to send', () => {
  test('the overview is cut before a single to-do is dropped', () => {
    const long = buildPost(
      { ...CLAIMED, overview: 'x'.repeat(MAX_POST_CHARS * 2) },
      NOTE,
      APP,
    );
    const cut = fit(long);
    // A to-do is somebody's promise with their name on it; an overview is a paragraph they can
    // read in the note. So the paragraph goes first.
    expect(cut.actionItems).toHaveLength(2);
    expect((cut.overview ?? '').length).toBeLessThan(MAX_POST_CHARS);
  });

  test('more than ten to-dos are trimmed, because a wall of text is worse than no post', () => {
    const many = buildPost(
      { ...CLAIMED, action_items: Array.from({ length: 25 }, (_, i) => ({ text: `Thing ${i}`, owner: null, due: null })) },
      NOTE,
      APP,
    );
    expect(fit(many).actionItems).toHaveLength(10);
  });
});

describe('an address has to belong to the service it claims', () => {
  test('a real Slack webhook is accepted', () => {
    expect(isSlackWebhook('https://hooks.slack.com/services/T0/B0/abc')).toBe(true);
  });

  test.each([
    ['a lookalike host', 'https://hooks.slack.com.evil.example/services/T0/B0/abc'],
    ['plain http', 'http://hooks.slack.com/services/T0/B0/abc'],
    ['somebody else entirely', 'https://example.com/services/T0/B0/abc'],
    ['not a url', 'hooks.slack.com/services'],
  ])('%s is refused for Slack', (_why, url) => {
    // "ends with slack.com" would match the first of these, which is somebody else's server
    // with a reassuring name.
    expect(isSlackWebhook(url)).toBe(false);
  });

  /**
   * THE ADDRESS MICROSOFT ACTUALLY ISSUES TODAY.
   *
   * Shipped, this check accepted only `logic.azure.com` -- which Microsoft's own troubleshooting
   * page says stopped working on 30 November 2025, a year before this was written. So on
   * 22 December a real address from a real tenant was refused, and the Teams half of this
   * feature could not have worked for anybody.
   *
   * The shape below is a real one, with the tenant id changed. Microsoft documents this host
   * NOWHERE -- their page says only that the address is "displayed in the trigger card" -- so
   * this test is the record of what one actually looks like.
   */
  test('the Power Platform address Microsoft issues now is accepted', () => {
    expect(
      isTeamsWebhook(
        'https://default16cdf98711824839b0898a5e392a1f.d5.environment.api.powerplatform.com' +
          '/powerautomate/automations/direct/workflows/abc/triggers/manual/paths/invoke?sig=x',
      ),
    ).toBe(true);
  });

  test('the older Logic Apps address is STILL accepted, because some tenants kept it', () => {
    // "If your environment is Self Host MultiTenant (MTA), you're not affected" -- so these are
    // live for somebody, and refusing them would break a working customer to tidy up.
    expect(isTeamsWebhook('https://prod-12.westus.logic.azure.com:443/workflows/abc/triggers/manual/paths/invoke?sig=x')).toBe(true);
  });

  test('the June 2026 path change does not matter, because only the host is checked', () => {
    // Microsoft: "/direct/cu/20/workflows/... instead of /direct/workflows/...". A path rule
    // would have been one more thing broken by a change gyan does not control.
    expect(
      isTeamsWebhook(
        'https://x.d5.environment.api.powerplatform.com/powerautomate/automations/direct/cu/20/workflows/a/triggers/manual/paths/invoke',
      ),
    ).toBe(true);
  });

  test.each([
    ['a lookalike host', 'https://evillogic.azure.com/workflows/abc'],
    ['the bare suffix', 'https://logic.azure.com/workflows/abc'],
    ['the bare new suffix', 'https://environment.api.powerplatform.com/workflows/abc'],
    ['a lookalike of the new host', 'https://notenvironment.api.powerplatform.com/workflows/abc'],
    // The one that matters most: a host that CONTAINS Microsoft's and belongs to somebody else.
    ['somebody else wearing the name', 'https://environment.api.powerplatform.com.attacker.test/x'],
    ['a Slack address', 'https://hooks.slack.com/services/T0/B0/abc'],
    ['plain http', 'http://prod-12.westus.logic.azure.com/workflows/abc'],
    ['plain http on the new host', 'http://x.environment.api.powerplatform.com/workflows/abc'],
  ])('%s is refused for Teams', (_why, url) => {
    expect(isTeamsWebhook(url)).toBe(false);
  });

  test('a refused Teams address says what was expected AND what arrived', () => {
    // Without the "and what arrived" half, somebody who pasted the wrong thing has no way to
    // tell which wrong thing they pasted.
    expect(whyNotATeamsWebhook('https://example.com/x')).toContain('example.com');
    expect(whyNotATeamsWebhook('https://example.com/x')).toContain('powerplatform.com');
    expect(whyNotATeamsWebhook('not a url')).toContain('https://');
  });

  test('addressBelongsTo routes each kind to its own check', () => {
    expect(addressBelongsTo('slack', 'https://hooks.slack.com/services/a/b/c')).toBe(true);
    expect(addressBelongsTo('teams', 'https://hooks.slack.com/services/a/b/c')).toBe(false);
    expect(addressBelongsTo('slack', 'https://prod-1.uk.logic.azure.com/workflows/a')).toBe(false);
  });

  test('only the two real kinds are kinds', () => {
    expect(isChannelKind('slack')).toBe(true);
    expect(isChannelKind('teams')).toBe(true);
    expect(isChannelKind('discord')).toBe(false);
    expect(isChannelKind(null)).toBe(false);
  });

  test('every refusal is a plain sentence, never a vendor code', () => {
    // Some refusals are written as functions, because they quote the thing that is wrong back
    // at the reader. They are held to the SAME rule as the fixed ones rather than skipped --
    // a sentence somebody reads is a sentence somebody reads, however it was built.
    const sentences = Object.values(CHANNEL_MESSAGES).map((m) =>
      typeof m === 'function' ? m('it does not start with https:// (http://example.test)') : m,
    );
    expect(sentences).toHaveLength(Object.keys(CHANNEL_MESSAGES).length);

    for (const message of sentences) {
      expect(typeof message).toBe('string');
      // "gyan" is the brand and is lower case on purpose, everywhere in the app.
      expect(message).toMatch(/^([A-Z]|gyan |Only |That )/);
      expect(message).not.toMatch(/invalid_payload|channel_not_found|[0-9]{3} error/);
    }
  });
});
