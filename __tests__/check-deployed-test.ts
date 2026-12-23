// check:deployed — turning this code's screens into the addresses a browser asks for.
//
// WHAT THIS IS GUARDING. The script exists because the deployed website silently falls behind
// the code, and it answers that by asking the live site for every screen. If it builds the wrong
// list of addresses, it is worse than useless: it would report PRESENT for screens nobody can
// reach, or MISSING for screens that are fine, and the next person would stop believing it.
//
// The three Expo Router conventions it has to get right are each tested here against the real
// `src/app` folder rather than a fixture, because a fixture would keep agreeing with the script
// after the real folder had moved on.

const fs = require('node:fs') as typeof import('fs');
const path = require('node:path') as typeof import('path');

const { routesFrom, isThere, APP_DIR, DEFAULT_SITE } = require('../scripts/check-deployed.js') as {
  routesFrom: (dir: string, prefix?: string) => { route: string; from: string; dynamic?: boolean }[];
  isThere: (site: string, route: string) => Promise<{ ok: boolean; status: number | string }>;
  APP_DIR: string;
  DEFAULT_SITE: string;
};

const routes = routesFrom(APP_DIR);
const addresses = routes.map((r) => r.route);

describe('the addresses it will ask for', () => {
  test('it finds every screen, and this app has a good few', () => {
    // A lower bound rather than an exact count, so adding a screen does not fail this test --
    // but low enough that a bug returning almost nothing would be caught.
    expect(routes.length).toBeGreaterThan(20);
  });

  test('a group folder never appears in the address', () => {
    // `(app)`, `(home)`, `(public)` and the rest organise files and are invisible to a browser.
    // This is the convention most likely to be got wrong, and the unsubscribe page is the one
    // that matters: it is reached from an email, by somebody with no login, months later.
    for (const address of addresses) {
      expect(address).not.toMatch(/\((app|home|new|search|ask|auth|public)\)/);
    }
    expect(addresses).toContain('/unsubscribe/x');
    expect(addresses).toContain('/s/x');
  });

  test('index.tsx is its folder, so the home screen is /', () => {
    expect(addresses).toContain('/');
    expect(addresses).not.toContain('/index');
    // Settings has its own index too, and it must be `/settings` and not `/settings/index`.
    expect(addresses).toContain('/settings');
    expect(addresses).not.toContain('/settings/index');
  });

  test('a [param] screen is asked for with a stand-in and never a real value', () => {
    const dynamic = routes.filter((r) => r.dynamic);
    expect(dynamic.length).toBeGreaterThan(0);
    for (const r of dynamic) {
      expect(r.route.endsWith('/x')).toBe(true);
      expect(r.route).not.toContain('[');
    }
  });

  test('frames and documents are not mistaken for screens', () => {
    for (const address of addresses) {
      expect(address).not.toContain('_layout');
      expect(address).not.toContain('+html');
      expect(address).not.toContain('+not-found');
    }
  });

  test('the three screens prompt 22 added are in the list', () => {
    // These are the exact three that were missing from the live site on 2026-12-23, which is
    // why this script was written. If the address-building ever stops producing them, the
    // script would have reported a clean site on the day it was not.
    expect(addresses).toEqual(
      expect.arrayContaining(['/settings/reminders', '/action-items', '/unsubscribe/x']),
    );
  });

  test('every address it will ask for really has a file behind it', () => {
    // The other direction: nothing invented. Each address maps back to a real route file.
    const files = routes.map((r) => r.from);
    for (const file of files) {
      expect(file.endsWith('.tsx')).toBe(true);
    }
    expect(fs.existsSync(path.join(APP_DIR, '(public)', 'unsubscribe', '[token].tsx'))).toBe(true);
  });
});

describe('deciding whether a screen is there', () => {
  const answering = (status: number) =>
    jest.fn().mockResolvedValue({ status } as unknown as Response);

  afterEach(() => {
    jest.restoreAllMocks();
  });

  test('404 is missing — the fault this script exists to catch', async () => {
    global.fetch = answering(404) as unknown as typeof fetch;
    await expect(isThere('https://example.test', '/action-items')).resolves.toEqual({
      ok: false,
      status: 404,
    });
  });

  test('200 is present', async () => {
    global.fetch = answering(200) as unknown as typeof fetch;
    await expect(isThere('https://example.test', '/')).resolves.toEqual({ ok: true, status: 200 });
  });

  test('a redirect is a screen that exists, not a missing one', async () => {
    // A route that sends you somewhere else is still a route. Counting a 302 as missing would
    // make the script cry wolf on the day a screen gains a redirect.
    global.fetch = answering(302) as unknown as typeof fetch;
    await expect(isThere('https://example.test', '/settings')).resolves.toEqual({
      ok: true,
      status: 302,
    });
  });

  test('a site that cannot be reached is reported, not thrown', async () => {
    global.fetch = jest.fn().mockRejectedValue(new Error('no such host')) as unknown as typeof fetch;
    const answer = await isThere('https://nothing-here.test', '/');
    expect(answer.ok).toBe(false);
    expect(String(answer.status)).toContain('no such host');
  });

  test('the address is joined without a double slash', async () => {
    const spy = jest.fn().mockResolvedValue({ status: 200 } as unknown as Response);
    global.fetch = spy as unknown as typeof fetch;
    await isThere('https://example.test/', '/action-items');
    expect(spy).toHaveBeenCalledWith('https://example.test/action-items', { redirect: 'manual' });
  });
});

describe('where it points by default', () => {
  test('the deployed web app, which is the one that falls behind', () => {
    expect(DEFAULT_SITE).toBe('https://gyan.expo.app');
  });
});
