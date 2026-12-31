/**
 * Error monitoring: that it reports, and that it never reports anybody's meeting.
 *
 * Gyan had NO error monitoring of any kind until this round -- audit-2.md, finding 1, called it
 * "the biggest single gap in this document". So the first half of this file is the ordinary kind
 * of test: does it build the thing Sentry parses.
 *
 * The second half is the half that matters more, and it is about what does NOT leave. Gyan holds
 * recordings of private meetings. Every browser monitoring tool in the world sends the page
 * address by default, and in Gyan a page address can be `/share/<64 hex characters>` -- and those
 * sixty-four characters ARE the password to somebody's meeting, openable by anybody, with no
 * login. Sending the URL would put live share links into a third party's log for ever.
 *
 * That is why `routeShape` exists and why it is tested harder than anything else here.
 */
import fs from 'fs';
import path from 'path';

import { authHeader, envelope, newSentryEventId, parseDsn } from '../supabase/functions/_shared/sentry';
/**
 * The two platform versions, imported side by side.
 *
 * `import/no-duplicates` is switched off for these two lines because it is WRONG here, and the
 * reason is worth writing down. ESLint's resolver applies Metro's platform-extension rule and
 * decides `../src/lib/monitoring` means `monitoring.web.ts`, so it sees one file imported twice.
 * Jest does not: it loads `monitoring.ts`, the phone version. That was checked rather than
 * assumed, and the first test in the last block below asserts it on every run -- so if the
 * resolution ever changed, this file would fail rather than quietly test the web version twice
 * and report that the phone is fine.
 */
// eslint-disable-next-line import/no-duplicates
import * as webMonitoring from '../src/lib/monitoring.web';
// eslint-disable-next-line import/no-duplicates
import * as phone from '../src/lib/monitoring';

const { routeShape } = webMonitoring;

const root = path.join(__dirname, '..');
const DSN = 'https://abc123def456@o12345.ingest.sentry.io/67890';

describe('reading the one setting Sentry gives you', () => {
  test('a normal DSN becomes the address events are posted to', () => {
    const parsed = parseDsn(DSN);
    expect(parsed).toEqual({
      envelopeUrl: 'https://o12345.ingest.sentry.io/api/67890/envelope/',
      publicKey: 'abc123def456',
    });
  });

  test('a self-hosted DSN with a path prefix keeps the prefix', () => {
    expect(parseDsn('https://key@sentry.example.com/some/prefix/42')?.envelopeUrl).toBe(
      'https://sentry.example.com/some/prefix/api/42/envelope/',
    );
  });

  test.each([
    ['nothing at all', undefined],
    ['an empty string', ''],
    ['not a URL', 'this is not a dsn'],
    ['no public key', 'https://o12345.ingest.sentry.io/67890'],
    ['no project id', 'https://key@o12345.ingest.sentry.io'],
  ])('%s gives null rather than throwing', (_label, value) => {
    expect(parseDsn(value)).toBeNull();
  });

  test('the auth header is the shape the protocol asks for', () => {
    const parsed = parseDsn(DSN)!;
    expect(authHeader(parsed, 'gyan-web/1')).toBe(
      'Sentry sentry_version=7, sentry_client=gyan-web/1, sentry_key=abc123def456',
    );
  });
});

describe('the envelope', () => {
  const parsed = parseDsn(DSN)!;

  test('an event id is 32 lowercase hex characters with no dashes', () => {
    // Sentry's event payload documentation is explicit: exactly 32, lowercase, no dashes. A
    // dashed uuid -- the obvious thing to reach for -- is refused.
    for (let i = 0; i < 20; i += 1) expect(newSentryEventId()).toMatch(/^[0-9a-f]{32}$/);
  });

  test('two event ids are not the same', () => {
    expect(new Set(Array.from({ length: 50 }, () => newSentryEventId())).size).toBe(50);
  });

  test('it is three newline-separated lines', () => {
    const lines = envelope(parsed, { message: 'something broke', where: 'web' }).split('\n');
    expect(lines).toHaveLength(3);
    expect(() => lines.map((l) => JSON.parse(l))).not.toThrow();
  });

  test('the envelope header and the event agree on the id', () => {
    // Sentry says the envelope header wins if they differ, so disagreeing would quietly file the
    // event under an id nothing else refers to.
    const [header, , payload] = envelope(parsed, { message: 'x', where: 'web' }).split('\n');
    expect(JSON.parse(header).event_id).toBe(JSON.parse(payload).event_id);
  });

  test('THE LENGTH IS IN BYTES, NOT CHARACTERS', () => {
    /**
     * The one that would look right and be wrong. Sentry's item header `length` is the payload's
     * length in bytes; a summary or an error message with an emoji, an accent or any non-Latin
     * script in it makes bytes and characters differ, and a wrong length makes Sentry treat the
     * whole envelope as malformed -- so monitoring would silently stop working on exactly the
     * reports that mention non-English text. Gyan translates into Arabic and Hindi.
     */
    const message = 'sync failed — ☂ — التقرير — रिपोर्ट';
    const [, itemHeader, payload] = envelope(parsed, { message, where: 'web' }).split('\n');
    const declared = JSON.parse(itemHeader).length;

    expect(declared).toBe(new TextEncoder().encode(payload).length);
    expect(declared).toBeGreaterThan(payload.length);
  });

  test('the level defaults to error, and can be lowered', () => {
    const [, , a] = envelope(parsed, { message: 'x', where: 'web' }).split('\n');
    expect(JSON.parse(a).level).toBe('error');
    const [, , b] = envelope(parsed, { message: 'x', where: 'web', level: 'warning' }).split('\n');
    expect(JSON.parse(b).level).toBe('warning');
  });

  test('a long stack is trimmed rather than sent whole', () => {
    const [, , payload] = envelope(parsed, {
      message: 'x',
      where: 'web',
      stack: 'y'.repeat(10_000),
    }).split('\n');
    expect(JSON.parse(payload).extra.stack.length).toBeLessThanOrEqual(4000);
  });
});

describe('NOTHING ANYBODY WROTE, AND NO SHARE LINK, EVER LEAVES', () => {
  test('a share token is replaced by [token]', () => {
    // The most important single assertion in this file. Those characters are the password to
    // somebody's meeting: anybody holding them opens the note, with no login.
    expect(routeShape('/share/' + 'a1b2c3d4'.repeat(8))).toBe('/share/[token]');
  });

  test('a note id is replaced by [id]', () => {
    expect(routeShape('/note/8f3c1b2a-4d5e-6f70-8192-a3b4c5d6e7f8')).toBe('/note/[id]');
  });

  test('a plain number is replaced too', () => {
    expect(routeShape('/team/42')).toBe('/team/[n]');
  });

  test('the SHAPE of the route survives, so a report still says which screen broke', () => {
    expect(routeShape('/note/8f3c1b2a-4d5e-6f70-8192-a3b4c5d6e7f8/summary')).toBe('/note/[id]/summary');
    expect(routeShape('/settings/plan')).toBe('/settings/plan');
    expect(routeShape('/')).toBe('/');
  });

  test('a long hex token anywhere in the address is caught, not only under /share', () => {
    expect(routeShape('/unsubscribe/' + 'f'.repeat(40))).toBe('/unsubscribe/[token]');
  });

  test('the report type cannot be handed a whole row by accident', () => {
    /**
     * This is a type-level promise checked as text, because the compiler cannot be asked at run
     * time. `extra` is Record<string, string | number | boolean | null> -- so a transcript row, a
     * note object or a chat message is refused by `npm run typecheck` rather than by a reviewer
     * noticing. The failure being prevented is somebody writing `extra: note` in a hurry.
     */
    const source = fs.readFileSync(path.join(root, 'supabase/functions/_shared/sentry.ts'), 'utf8');
    expect(source).toContain('extra?: Record<string, string | number | boolean | null>');
  });

  test('the web monitor sends the route SHAPE and never window.location itself', () => {
    const source = fs.readFileSync(path.join(root, 'src/lib/monitoring.web.ts'), 'utf8');
    // The only mention of the address is the one wrapped in routeShape.
    const mentions = source.match(/window\.location\.pathname/g) ?? [];
    expect(mentions).toHaveLength(1);
    expect(source).toContain('routeShape(window.location.pathname)');
    // And never the whole address, which is what would carry a share token.
    expect(source).not.toMatch(/window\.location\.href/);
    expect(source).not.toMatch(/location\.search/);
  });
});

describe('the phone deliberately gets nothing, and says so honestly', () => {
  test('THIS FILE IS REALLY LOOKING AT THE PHONE VERSION', () => {
    /**
     * Guards every other test in this block from being a false pass.
     *
     * `monitoring.ts` and `monitoring.web.ts` offer the same three functions on purpose, and
     * `isWatching()` answers false on both when no DSN is set -- so if the test runner ever
     * resolved `../src/lib/monitoring` to the WEB file, every check below would still pass while
     * proving nothing about the phone. `routeShape` is exported only by the web version, so its
     * absence is what says which file is actually loaded.
     */
    expect('routeShape' in phone).toBe(false);
    expect('routeShape' in webMonitoring).toBe(true);
  });

  test('nothing is watched on a phone', () => {
    // Not an oversight: see the long note at the top of src/lib/monitoring.ts. A native package
    // imported at the top of a file has taken a screen down on both phones once already.
    expect(phone.isWatching()).toBe(false);
  });

  test('calling it on a phone does nothing and throws nothing', () => {
    expect(() => phone.startWatching()).not.toThrow();
    expect(() => phone.reportProblem('somewhere', 'something')).not.toThrow();
  });

  test('both versions offer the same three functions, so a caller cannot tell them apart', () => {
    // If the web version grew a function the phone version lacked, a screen calling it would
    // build fine and crash on a phone only -- which is the exact class of fault this project has
    // already been bitten by.
    //
    // Both sides are read as plain objects rather than reached into by a computed name: the
    // linter cannot follow a computed property on a namespace import, and it is right not to try.
    const web = { ...webMonitoring } as Record<string, unknown>;
    const native = { ...phone } as Record<string, unknown>;
    for (const name of ['startWatching', 'reportProblem', 'isWatching']) {
      expect(typeof native[name]).toBe('function');
      expect(typeof web[name]).toBe('function');
    }
  });
});
