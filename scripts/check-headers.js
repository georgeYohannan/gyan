// Asks the LIVE website whether the security headers actually arrived.
//
//   node scripts/check-headers.js https://gyan.gyantechai.com
//   node scripts/check-headers.js https://gyan--next.expo.app
//
// WHY THIS EXISTS, when there is already a test for the headers. __tests__/web-headers-test.ts
// runs app.config.js the way Expo does and checks what it produces. That proves the config is
// right. It cannot prove the headers reach a browser, because between the config and the browser
// there is a bundler, a host, and a content delivery network, and any of the three could drop
// them. docs/security/audit-2.md asked for the headers from prompt 11 to be confirmed on the
// live site, and this is the difference between reading a lock and turning the handle.
//
// WHERE IT GETS ITS EXPECTATIONS. From app.config.js, by running it -- not from a list typed out
// here. A second copy of the policy would drift from the first, and then this script would be
// confirming last month's intentions. So the question it asks is always "does the live site send
// what this code says it should", and the answer stays true as the code changes.
//
// WHAT IT CANNOT TELL YOU. That the site is the CURRENT build. Headers come from the host's
// configuration for the deployment, so a stale deployment can have perfect headers. Use
// scripts/check-deployed.js and scripts/check-bundle.js for that question.
const path = require('path');

const ROOT = path.join(__dirname, '..');

/**
 * What app.config.js says the live site should send.
 *
 * Built exactly as __tests__/web-headers-test.ts builds it, and for the same reason: running the
 * file is the only way to know the headers are still wired to Expo at all. A version that
 * matched text in the file would pass just as happily if the plugin had been unhooked.
 */
function expectedHeaders(supabaseUrl) {
  const before = { env: process.env.NODE_ENV, url: process.env.EXPO_PUBLIC_SUPABASE_URL };
  process.env.NODE_ENV = 'production';
  process.env.EXPO_PUBLIC_SUPABASE_URL = supabaseUrl;
  for (const key of Object.keys(require.cache)) {
    if (key.includes('app.config.js') || key.includes('app.json')) delete require.cache[key];
  }
  const makeConfig = require(path.join(ROOT, 'app.config.js'));
  const base = require(path.join(ROOT, 'app.json')).expo;
  const config = makeConfig({ config: base });
  process.env.NODE_ENV = before.env;
  process.env.EXPO_PUBLIC_SUPABASE_URL = before.url;

  const router = config.plugins.find((p) => Array.isArray(p) && p[0] === 'expo-router');
  return router[1].headers;
}

function directives(policy) {
  const found = {};
  for (const part of (policy || '').split(';')) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const space = trimmed.indexOf(' ');
    if (space === -1) found[trimmed] = '';
    else found[trimmed.slice(0, space)] = trimmed.slice(space + 1).trim();
  }
  return found;
}

async function main() {
  const site = (process.argv[2] || process.env.GYAN_SITE_URL || '').replace(/\/+$/, '');
  const supabaseUrl = process.argv[3] || process.env.EXPO_PUBLIC_SUPABASE_URL || '';

  if (!site) {
    console.error('');
    console.error('Say which address to check:');
    console.error('');
    console.error('  node scripts/check-headers.js https://gyan.gyantechai.com');
    console.error('');
    process.exit(1);
  }
  if (!supabaseUrl) {
    console.error('');
    console.error('This needs to know which Supabase project the site is meant to talk to, because');
    console.error('the policy pins the site to exactly one and that is its most useful line.');
    console.error('');
    console.error('  node scripts/check-headers.js https://gyan.gyantechai.com https://<ref>.supabase.co');
    console.error('');
    process.exit(1);
  }

  const expected = expectedHeaders(supabaseUrl);
  const expectedHost = new URL(supabaseUrl).host;

  console.log('');
  console.log(`Asking ${site} for its headers.`);
  console.log(`Expecting a site pinned to ${expectedHost}.`);
  console.log('');

  let response;
  try {
    response = await fetch(`${site}/`, { redirect: 'manual' });
  } catch (error) {
    console.error(`Could not reach ${site}: ${error.message}`);
    console.error('');
    process.exit(1);
  }

  const got = (name) => response.headers.get(name) ?? '';
  const problems = [];
  const report = [];
  const notes = [];

  function check(label, ok, detail) {
    report.push({ label, ok, detail });
    if (!ok) problems.push(`${label} -- ${detail}`);
  }

  // The simple ones: the live value must be exactly what the config produces.
  // X-Frame-Options is NOT in this list -- see below, it needs the policy read first.
  for (const name of [
    'X-Content-Type-Options',
    'Referrer-Policy',
    'Cross-Origin-Opener-Policy',
  ]) {
    const live = got(name);
    check(name, live === expected[name], live === '' ? 'not sent at all' : `sent "${live}", expected "${expected[name]}"`);
  }

  // Permissions-Policy: the host may add to it, so each switch is checked rather than the whole
  // string. The microphone is deliberately ON -- recording is the product.
  const permissions = got('Permissions-Policy');
  for (const required of ['camera=()', 'geolocation=()', 'payment=()', 'microphone=(self)']) {
    check(
      `Permissions-Policy ${required}`,
      permissions.includes(required),
      permissions === '' ? 'no Permissions-Policy at all' : `not in "${permissions}"`,
    );
  }

  // HSTS. Expo Hosting adds its own, which may be stronger than ours (it adds `preload`), so
  // this checks the promise rather than the exact text.
  const hsts = got('Strict-Transport-Security');
  const maxAge = /max-age=(\d+)/.exec(hsts);
  check(
    'Strict-Transport-Security',
    Boolean(maxAge) && Number(maxAge[1]) >= 31536000,
    hsts === '' ? 'not sent at all' : `sent "${hsts}", wanted max-age of a year or more`,
  );

  // The policy itself, line by line.
  const live = directives(got('Content-Security-Policy'));
  const want = directives(expected['Content-Security-Policy']);

  if (Object.keys(live).length === 0) {
    check('Content-Security-Policy', false, 'not sent at all -- this is the big one');
  } else {
    // The lines that carry most of the value and that nothing is allowed to weaken.
    for (const name of ['default-src', 'object-src', 'base-uri', 'form-action', 'frame-ancestors', 'frame-src']) {
      check(`CSP ${name}`, live[name] === want[name], `sent "${live[name] ?? '(absent)'}", expected "${want[name]}"`);
    }

    // connect-src is the line the whole policy leans on: two of the other lines say
    // 'unsafe-inline', and the stated reason that is acceptable is that an injected script would
    // have nowhere to send what it took. A wildcard here cancels that argument, because anybody
    // can make a free Supabase project and get an address at that domain.
    const connect = live['connect-src'] ?? '';
    check('CSP connect-src names our project', connect.includes(expectedHost), `"${connect}" does not mention ${expectedHost}`);
    check(
      'CSP connect-src has NO wildcard',
      !/\*\.supabase\.co/.test(connect),
      `"${connect}" allows every Supabase project in the world, which undoes the policy`,
    );

    // 'unsafe-eval' belongs to the development bundler and must never be on the live site.
    check(
      'CSP script-src has NO unsafe-eval',
      !/unsafe-eval/.test(live['script-src'] ?? ''),
      `script-src is "${live['script-src']}"`,
    );
  }

  /**
   * X-Frame-Options, and why the live site does not send one.
   *
   * Checked against gyan.expo.app on 2026-12-23: app.config.js sets `X-Frame-Options: DENY`, the
   * live site sends no such header, and the policy carries `frame-ancestors 'none'`. That is not
   * the header going missing -- it is the host doing what its own documentation says it does:
   *
   *     "If your API routes respond with custom X-Frame-Options headers, these headers will
   *      automatically be converted to Content-Security-Policy directives in your response."
   *
   * So the protection is present in the stronger of the two forms. `frame-ancestors` is what
   * current browsers obey; X-Frame-Options exists for old ones, which is exactly what the comment
   * in app.config.js says it is there for.
   *
   * This is therefore checked as ONE question with two acceptable answers, rather than as a
   * missing header. The thing that would be a real failure -- no header AND no frame-ancestors --
   * still fails. A check that reported this as broken on every single deploy would be switched
   * off inside a week, and then it would catch the real version too.
   */
  const frameOptions = got('X-Frame-Options');
  const frameAncestors = live['frame-ancestors'] ?? '';
  if (frameOptions === expected['X-Frame-Options']) {
    report.push({ label: 'X-Frame-Options', ok: true, detail: '' });
  } else if (frameAncestors === "'none'") {
    report.push({
      label: "X-Frame-Options (folded into the policy as frame-ancestors 'none')",
      ok: true,
      detail: '',
    });
    notes.push(
      'The host does not send X-Frame-Options. It converts it into the policy instead, which\n' +
        "  its own documentation says it does, and frame-ancestors 'none' is there and is the\n" +
        '  stronger of the two. Gyan cannot be put inside another website. Nothing to fix.',
    );
  } else {
    check(
      'Gyan cannot be framed',
      false,
      'neither X-Frame-Options nor frame-ancestors \'none\' is present. Gyan could be put ' +
        'inside another website.',
    );
  }

  for (const { label, ok, detail } of report) {
    console.log(`  ${ok ? 'OK     ' : 'MISSING'}  ${label}`);
    if (!ok) console.log(`            ${detail}`);
  }

  if (notes.length > 0) {
    console.log('');
    for (const note of notes) console.log(`  Note: ${note}`);
  }

  // Does http:// become https://? Checked last because it is a second request.
  console.log('');
  let redirectOk = false;
  let redirectDetail = '';
  try {
    const plain = await fetch(`${site.replace(/^https:/, 'http:')}/`, { redirect: 'manual' });
    const location = plain.headers.get('location') ?? '';
    redirectOk = plain.status >= 300 && plain.status < 400 && location.startsWith('https://');
    redirectDetail = `answered ${plain.status}${location ? `, sending to ${location}` : ', with nowhere to go'}`;
  } catch (error) {
    // A host that refuses plain http outright is at least as good as one that redirects.
    redirectOk = true;
    redirectDetail = `plain http refused outright (${error.message}), which is fine`;
  }
  console.log(`  ${redirectOk ? 'OK     ' : 'MISSING'}  http:// goes to https://`);
  console.log(`            ${redirectDetail}`);
  if (!redirectOk) problems.push(`http:// does not redirect to https:// -- ${redirectDetail}`);

  console.log('');
  if (problems.length === 0) {
    console.log('Every header from prompt 11 is on the live site, and the policy is pinned to');
    console.log(`${expectedHost} and nothing else.`);
    console.log('');
    console.log('This does not say the site is the CURRENT build. Use npm run check:deployed for that.');
    console.log('');
    process.exit(0);
  }

  console.log(`${problems.length} problem${problems.length === 1 ? '' : 's'} on the live site:`);
  console.log('');
  for (const problem of problems) console.log(`  - ${problem}`);
  console.log('');
  process.exit(1);
}

if (require.main === module) main();

module.exports = { expectedHeaders, directives };
