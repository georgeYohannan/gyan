/**
 * Reading a meeting link, and THE TWO COPIES THAT HAVE TO AGREE.
 *
 * The check exists twice: in the app (src/lib/meeting-links.ts) so the screen can say "this is a
 * Google Meet link" as somebody pastes, and on the server
 * (supabase/functions/_shared/meeting-bot/platforms.ts) because the screen cannot be trusted. The
 * app must NOT import the server's copy -- that file sits beside the one holding the bot service's
 * addresses and key handling, and none of that may reach the app bundle.
 *
 * So the two are run over the same list here, and this file fails the moment they disagree. Since
 * prompt 15.5 it also compares the shared block of the two files CHARACTER BY CHARACTER, which is
 * a stronger promise than "they behave the same on the links somebody thought to write down".
 *
 * WHICH PLATFORMS THERE ARE is no longer in either file. It is rows in public.meeting_platforms,
 * so every case below is run against the real seed rows out of the migration
 * (__mocks__/platform-rows.ts, which this file also checks for drift).
 */
import fs from 'fs';
import path from 'path';

import {
  GOTO_ROW,
  PLATFORM_ROWS,
  rowsWithBeta,
  rowsWithOff,
  WEBEX_ROW,
} from '../__mocks__/platform-rows';
import * as server from '../supabase/functions/_shared/meeting-bot/platforms';
import * as app from '@/lib/meeting-links';

const APP_FILE = path.join(__dirname, '..', 'src', 'lib', 'meeting-links.ts');
const SERVER_FILE = path.join(
  __dirname,
  '..',
  'supabase',
  'functions',
  '_shared',
  'meeting-bot',
  'platforms.ts',
);
const MIGRATION = path.join(
  __dirname,
  '..',
  'supabase',
  'migrations',
  '20261208120000_more_meeting_platforms.sql',
);
// record_advice arrived later, as a column and one UPDATE rather than part of the seed, so its
// drift check reads the file that actually sets it.
const IN_THE_CALL = path.join(
  __dirname,
  '..',
  'supabase',
  'migrations',
  '20261209120000_bot_is_in_the_call.sql',
);

const rows = PLATFORM_ROWS;
const platforms = app.readPlatforms(rows);

/** Links a person could really paste, from a calendar invitation or a chat message. */
const REAL: [string, string][] = [
  // --- Google Meet ---
  ['https://meet.google.com/abc-defg-hij', 'meet'],
  ['https://meet.google.com/abc-defg-hij/', 'meet'],
  ['https://meet.google.com/ABC-DEFG-HIJ', 'meet'],
  ['https://meet.google.com/abc-defg-hij?authuser=0', 'meet'],
  ['https://meet.google.com/lookup/abcdef1234', 'meet'],
  // --- Zoom ---
  ['https://zoom.us/j/1234567890', 'zoom'],
  ['https://zoom.us/j/1234567890?pwd=aBcDeF', 'zoom'],
  ['https://acme.zoom.us/j/1234567890', 'zoom'],
  ['https://us02web.zoom.us/j/9876543210', 'zoom'],
  ['https://zoom.us/w/1234567890', 'zoom'],
  // A REAL ONE, off the founder's own screen on 2026-12-09, with the join token shortened. It is
  // a Zoom WEBINAR link: `/w/`, a `tk=` join token, and `uuid=WN_...`. It is recognised, which
  // matters, because the failure they hit was NOT the link reader and this is what says so.
  ['https://us06web.zoom.us/w/83452245027?tk=JgPXjn7Xr8LgAdCr.DQkAAAATbiQ0IxZ&uuid=WN_PA1Hm2DeRrCHI1J9kG3qcw', 'zoom'],
  ['https://acme.zoom.us/my/sam.carter', 'zoom'],
  ['https://zoom.com/j/1234567890', 'zoom'],
  // --- Microsoft Teams ---
  ['https://teams.microsoft.com/l/meetup-join/19%3ameeting_abc%40thread.v2/0?context=%7b%22Tid%22%3a%22x%22%7d', 'teams'],
  ['https://teams.microsoft.com/l/meeting/join?somequery=1', 'teams'],
  ['https://teams.live.com/meet/9312345678901', 'teams'],
  ['https://teams.microsoft.us/l/meetup-join/19%3ameeting_abc%40thread.v2/0', 'teams'],
  // Added in prompt 15.5, from the bot service's own meeting-URL page: the newer business host,
  // the two United States government clouds, and the short launcher link.
  ['https://teams.cloud.microsoft/meet/9312345678901', 'teams'],
  ['https://gov.teams.microsoft.us/l/meetup-join/19%3ameeting_abc%40thread.v2/0', 'teams'],
  ['https://dod.teams.microsoft.us/l/meetup-join/19%3ameeting_abc%40thread.v2/0', 'teams'],
  ['https://teams.microsoft.com/light-meetings/launch?agent=web&version=1', 'teams'],
  // --- Webex (prompt 15.5) ---
  ['https://acme.webex.com/acme/j.php?MTID=m1234567890abcdef', 'webex'],
  ['https://acme.webex.com/meet/sam.carter', 'webex'],
  ['https://acme.webex.com/join/sam.carter', 'webex'],
  ['https://acme.webex.com/wbxmjs/joinservice/sites/acme/meeting/download/abc123', 'webex'],
  ['https://acme-eu.webex.com/acme-eu/j.php?MTID=mabc&RGID=r123', 'webex'],
  // A PERSONAL ROOM on a free Webex account, which is the shape the founder actually pasted on
  // 2026-12-09. Two things in it could have gone wrong and did not: the site name is digits and
  // a hyphen rather than a company word, and the room id starts with "pr". The numbers here are
  // made up -- a real personal room link is a standing invitation to walk into somebody's call,
  // so it is not a thing to write down in a public repository.
  ['https://meet1234567890123-1234.webex.com/meet/pr12345678901', 'webex'],
  // --- GoTo Meeting (prompt 15.5) ---
  ['https://app.goto.com/meeting/123456789', 'goto'],
  ['https://meet.goto.com/123456789', 'goto'],
  ['https://gotomeet.me/samcarter', 'goto'],
  ['https://global.gotomeeting.com/join/123456789', 'goto'],
];

/** Things a person could paste that must NOT send a bot anywhere. */
const NOT_LINKS = [
  '',
  '   ',
  'hello',
  'meet.google.com/abc-defg-hij',
  // http, not https. A meeting link goes to an outside service, and in the clear is not an option.
  'http://meet.google.com/abc-defg-hij',
  'https://example.com/meeting/1',
  'https://zoom.us/about',
  'https://zoom.us/pricing',
  'https://meet.google.com/',
  'https://meet.google.com/abc',
  'https://teams.microsoft.com/',
  'https://teams.microsoft.com/l/channel/19%3aabc',
  // A near-miss host. Somebody who registers meet-google.com must not get a bot sent to them.
  'https://meet-google.com/abc-defg-hij',
  'https://notzoom.us/j/1234567890',
  'javascript:alert(1)',
  'https://meet.google.com/abc-defg-hij\nhttps://evil.example/x',
  'Join at https://meet.google.com/abc-defg-hij',
  `https://meet.google.com/${'a'.repeat(3000)}`,
  // Prompt 15.5. THE SUFFIX RULE: ".webex.com" must not match a host that merely ends in those
  // letters, or a bot would be sent to somebody else's server entirely.
  'https://notwebex.com/meet/sam',
  'https://webex.com.evil.example/meet/sam',
  'https://acme.webex.com/about',
  'https://acme.webex.com/acme/j.php?NOTMTID=x',
  // GoTo path rules are tied to their own hosts, so a GoTo host with the wrong shape is refused.
  'https://app.goto.com/123456789',
  'https://global.gotomeeting.com/123456789',
  'https://goto.com/meeting/123456789',
  // Slack huddles. Recall has no huddle bot at all, so this is deliberately not a platform.
  'https://acme.slack.com/huddle/T0123/C0456',
  'https://join.skype.com/abcdef',
];

describe('the two copies of the link reader are the same code', () => {
  test('their shared block is identical, character for character', () => {
    const block = (file: string) => {
      const text = fs.readFileSync(file, 'utf8');
      const from = text.indexOf('// ---- SHARED START');
      const to = text.indexOf('// ---- SHARED END ----');
      expect(from).toBeGreaterThan(-1);
      expect(to).toBeGreaterThan(from);
      return text.slice(from, to);
    };
    expect(block(APP_FILE)).toBe(block(SERVER_FILE));
  });

  test.each([...REAL.map(([link]) => link), ...NOT_LINKS])('agree about %j', (link) => {
    expect(server.platformFor(link, platforms)).toEqual(app.platformFor(link, platforms));
    expect(server.readMeetingLink(link, platforms)).toEqual(app.readMeetingLink(link, platforms));
    expect(server.knownPlatformFor(link, platforms)).toEqual(app.knownPlatformFor(link, platforms));
  });

  test('and they read a row the same way', () => {
    for (const row of rows) {
      expect(server.readPlatformRow(row)).toEqual(app.readPlatformRow(row));
    }
  });
});

describe('a real meeting link', () => {
  test.each(REAL)('%s is a %s call', (link, key) => {
    expect(app.platformFor(link, platforms)?.key).toBe(key);
    expect(app.readMeetingLink(link, platforms)).toMatchObject({ kind: 'ok' });
  });
});

describe('anything else is refused', () => {
  test.each(NOT_LINKS)('%j is not a meeting link', (link) => {
    expect(app.platformFor(link, platforms)).toBeNull();
    expect(app.readMeetingLink(link, platforms)).toEqual({ kind: 'unknown' });
  });
});

describe('a platform the founder has switched off', () => {
  const off = app.readPlatforms(rowsWithOff('webex'));
  const link = 'https://acme.webex.com/meet/sam.carter';

  test('is still recognised, so the screen can say WHY it will not work', () => {
    const read = app.readMeetingLink(link, off);
    expect(read.kind).toBe('off');
    expect(read.kind === 'off' && read.platform.label).toBe('Webex');
  });

  test('but platformFor refuses it, so nothing can send a bot to it', () => {
    expect(app.platformFor(link, off)).toBeNull();
    expect(server.platformFor(link, off)).toBeNull();
  });

  test('and the others carry on working', () => {
    expect(app.platformFor('https://zoom.us/j/1234567890', off)?.key).toBe('zoom');
  });

  test('and it drops out of the list of what Gyan can join', () => {
    expect(app.platformList(off)).not.toContain('Webex');
    expect(app.platformList(platforms)).toContain('Webex');
  });
});

describe('a link out of Outlook', () => {
  // Anybody whose company uses Microsoft 365 copies links that have been wrapped by Safe Links.
  // Without unwrapping, a perfectly good Teams invitation would be refused and it would look
  // like a bug in Gyan rather than a wrapper nobody can see.
  const real = 'https://teams.microsoft.com/l/meetup-join/19%3ameeting_abc%40thread.v2/0';
  const wrapped = `https://eur01.safelinks.protection.outlook.com/?url=${encodeURIComponent(real)}&data=05%7C01`;

  test('is unwrapped, on both copies', () => {
    expect(app.readMeetingLink(wrapped, platforms)).toMatchObject({ kind: 'ok' });
    expect(app.readMeetingLink(wrapped, platforms)).toEqual(
      server.readMeetingLink(wrapped, platforms),
    );
  });

  test('and a wrapper around something that is not a meeting link is still refused', () => {
    const bad = `https://eur01.safelinks.protection.outlook.com/?url=${encodeURIComponent('https://evil.example/x')}`;
    expect(app.readMeetingLink(bad, platforms)).toEqual({ kind: 'unknown' });
    expect(server.readMeetingLink(bad, platforms)).toEqual({ kind: 'unknown' });
  });
});

describe('which words count as a platform', () => {
  test('whatever the table says, and nothing that merely looks like one', () => {
    for (const good of ['zoom', 'meet', 'teams', 'webex', 'goto']) {
      expect(app.isPlatform(good, platforms)).toBe(true);
      expect(server.isPlatform(good, platforms)).toBe(true);
    }
    for (const bad of ['skype', 'ZOOM', '', null, undefined, 1, {}]) {
      expect(app.isPlatform(bad, platforms)).toBe(false);
      expect(server.isPlatform(bad, platforms)).toBe(false);
    }
  });
});

describe('a row that cannot be trusted', () => {
  test('a row that does not say enabled out loud is thrown away whole', () => {
    const { enabled, ...rest } = WEBEX_ROW;
    expect(enabled).toBe(true);
    expect(app.readPlatformRow(rest)).toBeNull();
  });

  test('and so is one that does not say chat_notice', () => {
    // THE IMPORTANT ONE. Guessing this wrong either stops the notice everybody in the meeting is
    // owed from being sent, or asks somebody to confirm words that are not true. Refusing the row
    // means nothing works and somebody notices, which is the better failure.
    const { chat_notice, ...rest } = GOTO_ROW;
    expect(chat_notice).toBe(false);
    expect(app.readPlatformRow(rest)).toBeNull();
    expect(server.readPlatformRow(rest)).toBeNull();
  });

  test('a suffix host that does not start with a dot is dropped', () => {
    // Without this, "webex.com" written as a suffix would also match "notwebex.com".
    const row = { ...WEBEX_ROW, hosts: [{ match: 'suffix', value: 'webex.com' }] };
    expect(app.readPlatformRow(row)?.hosts).toEqual([]);
    expect(app.platformFor('https://acme.webex.com/meet/sam', app.readPlatforms([row]))).toBeNull();
  });

  test('a host that is a pattern rather than a host is dropped', () => {
    const row = { ...WEBEX_ROW, hosts: [{ match: 'suffix', value: '.*' }] };
    expect(app.readPlatformRow(row)?.hosts).toEqual([]);
  });

  test('a rule of a kind nobody knows is dropped, and the others still work', () => {
    const row = {
      ...WEBEX_ROW,
      path_rules: [{ kind: 'regex', value: '.*' }, { kind: 'prefix', value: '/meet/' }],
    };
    const only = app.readPlatforms([row]);
    expect(app.platformFor('https://acme.webex.com/meet/sam', only)?.key).toBe('webex');
    expect(app.platformFor('https://acme.webex.com/anything', only)).toBeNull();
  });

  test('a slug length out of a row cannot be made long enough to be slow', () => {
    const row = { ...GOTO_ROW, path_rules: [{ kind: 'slug', min: 1e9 }] };
    expect(app.readPlatformRow(row)?.pathRules[0].min).toBe(64);
  });

  test('a maturity nobody knows claims less, not more', () => {
    expect(app.readPlatformRow({ ...WEBEX_ROW, maturity: 'rock solid' })?.maturity).toBe('beta');
  });

  test('with no rows at all, nothing is a meeting link and nothing can be sent', () => {
    expect(app.readMeetingLink('https://zoom.us/j/1234567890', [])).toEqual({ kind: 'unknown' });
    expect(app.platformList([])).toBe('a video call');
  });
});

describe('the test rows are the rows the database really has', () => {
  // A fixture that describes platforms the database does not contain is worse than no fixture:
  // every test here would pass and no real link would be recognised.
  const sql = fs.readFileSync(MIGRATION, 'utf8');

  // Only the seed block, not the whole file: the header comment quotes the old
  // `check (platform in ('zoom', 'meet', 'teams'))`, which would match first.
  const seeds = sql.slice(sql.indexOf('insert into public.meeting_platforms'));

  test.each(rows)('$key is seeded with the same label', (row) => {
    expect(seeds).toContain(`('${row.key}', '${row.label}', true, `);
  });

  /**
   * TESTED OR BETA, which is a promise to somebody about to point this at a client call.
   *
   * It does not live in the seed any more: the seed is where a platform STARTS, and Beta is where
   * every platform starts. A platform moves to Tested in a migration of its own, on the day the
   * founder holds a real meeting on it, so this reads the seed and then every later file in
   * order, exactly as the database does.
   */
  test.each(rows)('$key says the same Tested or Beta as the database would', (row) => {
    const all = fs
      .readdirSync(path.dirname(MIGRATION))
      .filter((f) => f.endsWith('.sql'))
      .sort()
      .map((f) => fs.readFileSync(path.join(path.dirname(MIGRATION), f), 'utf8'));

    // Where it starts: the seed line, whose fourth value is the maturity.
    const seeded = seeds.match(
      new RegExp(`\\('${row.key}', '[^']+', true, '(tested|beta)',`),
    );
    expect(seeded).not.toBeNull();
    let maturity = seeded![1];

    // Then every `update ... set maturity = ...` that names this platform, in file order.
    for (const sql of all) {
      for (const m of sql.matchAll(/set maturity = '(tested|beta)'[\s\S]{0,200}?;/g)) {
        if (m[0].includes(`'${row.key}'`)) maturity = m[1];
      }
    }
    expect(maturity).toBe(row.maturity);
  });

  test('EVERY platform has joined a real call, so none of them says Beta', () => {
    // 2026-12-09: the founder held a real meeting on all five and got a note back from each.
    // Zoom was the last and had been Beta the longest -- docs/product-spec.md feature 10 said
    // "Zoom is untested against a real call" from prompt 14 until that day.
    expect(rows.filter((r) => r.maturity === 'beta')).toEqual([]);
  });

  test('and the Beta word still works, for whichever platform comes next', () => {
    // The case that just stopped happening in real life. It has to go on working: it is what the
    // next platform added will show on its first day.
    const beta = app.readPlatforms(rowsWithBeta('zoom'));
    expect(beta.find((p) => p.key === 'zoom')?.maturity).toBe('beta');
    expect(beta.filter((p) => p.maturity === 'tested')).toHaveLength(4);
  });

  // EVERY WORD, not only the name. An earlier version of this file checked the label and the
  // maturity and nothing else, and a change made to the migration silently failed to apply to
  // this fixture -- so the screenshots were taken of words the database did not contain. The
  // sentences are what somebody reads, so they are what has to match.
  test.each(rows)('$key has the same admitting advice and the same limits as the seed', (row) => {
    expect(seeds).toContain(row.admit_advice as string);
    for (const line of row.limits as string[]) {
      expect(seeds).toContain(line);
    }
  });

  test.each(rows)('$key has the same hosts and path rules as the seed', (row) => {
    // The patterns matter most of all: a fixture that matches links the database does not would
    // mean every test here passing and no real link being recognised.
    for (const host of row.hosts as { value: string }[]) {
      expect(seeds).toContain(`"value": "${host.value}"`);
    }
    for (const rule of row.path_rules as { kind: string; value?: string }[]) {
      if (rule.value) expect(seeds).toContain(`"value": "${rule.value}"`);
      expect(seeds).toContain(`"kind": "${rule.kind}"`);
    }
  });

  test('only GoTo Meeting cannot carry the notice', () => {
    const quiet = rows.filter((r) => r.chat_notice === false).map((r) => r.key);
    expect(quiet).toEqual(['goto']);
    // And the migration agrees: exactly one seeded row says false where chat_notice goes.
    expect(seeds.match(/^   false, /gm) ?? []).toHaveLength(1);
    expect(seeds.match(/^   true, /gm) ?? []).toHaveLength(rows.length - 1);
  });

  // THE SAME DRIFT TRAP AS THE SENTENCES ABOVE, for a column that is set in a different file.
  // The Zoom wording is the one the founder reads at the exact moment Zoom is asking them a
  // question with about a minute on the clock, so a fixture saying something the database does
  // not would mean the screenshots are of words nobody ever sees.
  describe('what to expect once the bot is in', () => {
    const laterSql = fs.readFileSync(IN_THE_CALL, 'utf8');

    test('only Zoom has anything to say, in the fixture and in the migration', () => {
      const speaks = rows.filter((r) => r.record_advice !== null).map((r) => r.key);
      expect(speaks).toEqual(['zoom']);
      expect(laterSql.match(/^set record_advice = /gm) ?? []).toHaveLength(1);
      expect(laterSql).toContain("where key = 'zoom'");
    });

    test('Zoom says the same thing in both', () => {
      const zoom = rows.find((r) => r.key === 'zoom')!;
      expect(laterSql).toContain(zoom.record_advice as string);
    });

    test('every platform the app reads carries the field', () => {
      for (const one of platforms) {
        expect(one.recordAdvice === null || typeof one.recordAdvice === 'string').toBe(true);
      }
      expect(platforms.find((p) => p.key === 'zoom')?.recordAdvice).toContain('allow recording');
      expect(platforms.find((p) => p.key === 'goto')?.recordAdvice).toBeNull();
    });

    test('a row with nothing but spaces there reads as nothing to say', () => {
      const row = { ...PLATFORM_ROWS[0], record_advice: '   ' };
      expect(app.readPlatformRow(row)?.recordAdvice).toBeNull();
      expect(server.readPlatformRow(row)?.recordAdvice).toBeNull();
    });
  });

  test('every seeded platform is in the fixture, and no more', () => {
    const keys = [...seeds.matchAll(/^  \('([a-z]+)', '/gm)].map((m) => m[1]);
    expect(keys.sort()).toEqual(rows.map((r) => r.key as string).sort());
  });
});
