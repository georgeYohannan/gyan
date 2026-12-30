// Reads the BUILT website and refuses to let the wrong one be deployed.
//
//   node scripts/check-bundle.js prod     the build in dist/ is the production one
//   node scripts/check-bundle.js test     the build in dist/ is the test one
//
// WHY IT READS dist/ AND NOT THE CONFIG. Expo swaps every `process.env.EXPO_PUBLIC_...` for its
// value at the moment the app is built -- playwright.config.ts says the same thing in its own
// comment: "Metro writes every EXPO_PUBLIC_ value into the bundle as it builds, from its own
// environment." So the database a build talks to is not a setting that can be changed later; it
// is a string baked into a JavaScript file. A check that read app.json or .env.local would be
// reading something that no longer decides anything.
//
// That is also why the website pipeline needs two builds of one commit rather than one build
// promoted twice: a build made against the test project is permanently a test-project build.
// This file is the thing that proves the second build is not the first one.
//
// THE FOUR THINGS THAT HAVE ACTUALLY GONE WRONG, each now a check below:
//
//   1. The builders-only plan switch shipped. Guarded since, and checked here in the file that
//      is served rather than in the config that made it.
//   2. Forcing that switch off ALSO stripped the Supabase settings, because it was done by
//      turning dotenv off entirely. The site then loaded and could not reach the database at
//      all -- a blank app with no error. docs/launch-checklist.md: "Check the built bundle
//      contains the project address BEFORE deploying."
//   3. The browser scripts build against a made-up address, https://fake.supabase.co, so that
//      a call escaping their fakes goes nowhere. A build made in that shell would deploy a
//      website pointed at nothing.
//   4. Nothing has ever shipped a secret key, and this is how it stays that way.
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const DIST = path.join(ROOT, 'dist');

/**
 * Reads a .env file into a plain object. Same shape as the one in db-push.js, deliberately
 * copied rather than shared: these two scripts are the last line of defence before a database
 * change and before a deploy, and a helper they both import is a single thing that can break
 * both at once.
 */
function readEnvFile(file) {
  if (!fs.existsSync(file)) return {};
  const values = {};
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    const match = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (match) values[match[1]] = match[2].replace(/^["']|["']$/g, '');
  }
  return values;
}

/**
 * `.env.local` first, then the real shell on top, so a value typed on the command line wins.
 *
 * FIXED 2026-12-30: the two lines below used to read `process.env` alone, and this file never
 * opened `.env.local` at all -- while its own error message told you to put the value there.
 * So `check-bundle.js prod` could not run: it died with "GYAN_SUPABASE_REF_PROD is not set"
 * and named the file it was refusing to read. That is step 7 of the deploy in docs/runbook.md,
 * the step marked STOP IF THIS FAILS, and the only thing standing between a production deploy
 * and a bundle wired to the test database.
 *
 * Worse, `check-bundle.js test` did not fail. It printed "There is no production address set,
 * so that half could not be checked" and exited 0, so half the check had been quietly skipped
 * on every test build ever made. The same bug was in `scripts/db-push.js`; both are fixed.
 */
const ENV = { ...readEnvFile(path.join(ROOT, '.env.local')), ...process.env };

const TEST_REF = ENV.GYAN_SUPABASE_REF_TEST || 'ofnspnobzesxmyqjxzad';
const PROD_REF = ENV.GYAN_SUPABASE_REF_PROD || '';

/** Every file in the build that could carry a string, including the server half. */
function textFiles(dir) {
  const found = [];
  if (!fs.existsSync(dir)) return found;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      found.push(...textFiles(full));
      continue;
    }
    if (/\.(js|mjs|cjs|json|html|map|txt|css)$/i.test(entry.name)) found.push(full);
  }
  return found;
}

/**
 * Is this a Supabase key that must never leave a server?
 *
 * Supabase has two shapes of key and both are in use in the wild, so both are looked for:
 *
 *   - The older ones are JWTs, and the ONLY difference between the harmless one and the
 *     dangerous one is a claim inside the payload: "role":"anon" may ship, "role":"service_role"
 *     may never. They look identical otherwise, which is exactly why this decodes the middle
 *     section rather than matching on shape.
 *   - The newer ones say what they are: sb_publishable_... may ship, sb_secret_... may not.
 */
function secretSupabaseKeysIn(source) {
  const found = [];

  for (const match of source.matchAll(/\bsb_secret_[A-Za-z0-9_-]{10,}/g)) {
    found.push({ what: 'a Supabase secret key (sb_secret_...)', near: match[0].slice(0, 22) });
  }

  for (const match of source.matchAll(/\beyJ[A-Za-z0-9_-]{10,}\.([A-Za-z0-9_-]{10,})\.[A-Za-z0-9_-]{10,}/g)) {
    let payload = '';
    try {
      payload = Buffer.from(match[1].replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8');
    } catch {
      continue;
    }
    if (/"role"\s*:\s*"service_role"/.test(payload)) {
      found.push({ what: 'a Supabase service_role key (the one that bypasses every rule)', near: match[0].slice(0, 24) });
    }
  }

  return found;
}

/**
 * Vendor keys, by the prefix each vendor gives them.
 *
 * Deepgram's are forty hex characters with no prefix, which is indistinguishable from a build
 * hash, so it is deliberately NOT looked for here -- a check that cried wolf on every deploy
 * would be turned off within a week. __tests__/env-safety-test.ts covers Deepgram by proving
 * the app never reads it in the first place, which is the stronger guarantee.
 */
const VENDOR_KEYS = [
  { pattern: /\bsk-ant-[A-Za-z0-9_-]{20,}/g, what: 'an Anthropic (Claude) key' },
  { pattern: /\bsk-proj-[A-Za-z0-9_-]{20,}/g, what: 'an OpenAI project key' },
  { pattern: /\bwhsec_[A-Za-z0-9_-]{16,}/g, what: 'a webhook signing secret' },
];

function main() {
  const which = process.argv[2];
  if (!['prod', 'test'].includes(which)) {
    console.error('');
    console.error('Say which build this is meant to be:');
    console.error('');
    console.error('  node scripts/check-bundle.js prod');
    console.error('  node scripts/check-bundle.js test');
    console.error('');
    process.exit(1);
  }

  if (!fs.existsSync(DIST)) {
    console.error('');
    console.error('There is no dist/ folder. Build the website first:');
    console.error('');
    console.error('  npx expo export -p web');
    console.error('');
    process.exit(1);
  }

  const expected = which === 'prod' ? PROD_REF : TEST_REF;
  const forbidden = which === 'prod' ? TEST_REF : PROD_REF;

  if (which === 'prod' && !PROD_REF) {
    console.error('');
    console.error('GYAN_SUPABASE_REF_PROD is not set, so there is nothing to check a production');
    console.error('build against. Add it to .env.local. It is the string in the project address:');
    console.error('https://<this-part>.supabase.co');
    console.error('');
    process.exit(1);
  }

  const files = textFiles(DIST);
  const problems = [];
  const notes = [];

  let expectedIn = 0;
  let forbiddenIn = [];
  let fakeIn = [];
  let switchOn = [];
  let switchOff = 0;

  for (const file of files) {
    const source = fs.readFileSync(file, 'utf8');
    const shown = path.relative(ROOT, file);

    if (expected && source.includes(expected)) expectedIn += 1;
    if (forbidden && source.includes(forbidden)) forbiddenIn.push(shown);
    if (source.includes('fake.supabase.co')) fakeIn.push(shown);

    // testToolsOn() compiles to a function that returns a constant. Minified, `false` is `!1`.
    if (/testToolsOn\s*=\s*function\s*\(\s*\)\s*\{\s*return\s*(!1|false)\s*\}/.test(source)) switchOff += 1;
    if (/testToolsOn\s*=\s*function\s*\(\s*\)\s*\{\s*return\s*(!0|true)\s*\}/.test(source)) switchOn.push(shown);

    for (const { what, near } of secretSupabaseKeysIn(source)) {
      problems.push(`${what} is in the build  (${shown}, near ${near}...)`);
    }
    for (const { pattern, what } of VENDOR_KEYS) {
      for (const match of source.matchAll(pattern)) {
        problems.push(`${what} is in the build  (${shown}, near ${match[0].slice(0, 14)}...)`);
      }
    }
  }

  console.log('');
  console.log(`Reading the built website in dist/  (${files.length} files)`);
  console.log(`Checking it is the ${which === 'prod' ? 'PRODUCTION' : 'TEST'} build.`);
  console.log('');

  // 1. It can reach the right database.
  if (expectedIn > 0) {
    console.log(`  OK       the ${which} project address is in the build (${expectedIn} file${expectedIn === 1 ? '' : 's'})`);
  } else {
    problems.push(
      `the ${which} project address (${expected}) is NOT in the build -- this website would load and\n` +
        `           never reach a database. Building with dotenv turned off has done this before.`,
    );
    console.log(`  MISSING  the ${which} project address`);
  }

  // 2. It cannot reach the other one.
  if (forbidden && forbiddenIn.length > 0) {
    problems.push(
      `the ${which === 'prod' ? 'TEST' : 'PRODUCTION'} project address (${forbidden}) is in a ${which} build:\n` +
        forbiddenIn.map((f) => `             ${f}`).join('\n'),
    );
    console.log(`  WRONG    the other project's address is in here`);
  } else if (forbidden) {
    console.log(`  OK       the other project's address is nowhere in the build`);
  } else {
    notes.push(`There is no ${which === 'prod' ? 'test' : 'production'} address set, so that half could not be checked.`);
  }

  // 3. Not the browser scripts' made-up address.
  if (fakeIn.length > 0) {
    problems.push(
      'the browser scripts\' made-up address (fake.supabase.co) is in the build. This was built\n' +
        '           in the test harness\'s shell and points at nothing.',
    );
    console.log('  WRONG    built against fake.supabase.co');
  } else {
    console.log('  OK       not built against the browser scripts\' made-up address');
  }

  // 4. The builders-only switch.
  if (switchOn.length > 0) {
    problems.push(
      'the builders-only plan switch is ON in this build:\n' + switchOn.map((f) => `             ${f}`).join('\n'),
    );
    console.log('  WRONG    the builders-only plan switch is ON');
  } else if (switchOff > 0) {
    console.log('  OK       the builders-only plan switch is compiled out');
  } else {
    notes.push(
      'The builders-only switch could not be found in either state. That is not a failure --\n' +
        '  the bundler may have removed the function entirely, which is the safest outcome --\n' +
        '  but it means this particular check proved nothing. Search dist/ for "testToolsOn".',
    );
    console.log('  ?        the builders-only switch was not found in either state (see below)');
  }

  // 5. Secrets.
  if (problems.some((p) => /key|secret/.test(p))) {
    console.log('  WRONG    a secret key is in the build');
  } else {
    console.log('  OK       no service_role key and no vendor key in the build');
  }

  console.log('');

  if (notes.length > 0) {
    for (const note of notes) console.log(`  Note: ${note}`);
    console.log('');
  }

  if (problems.length === 0) {
    console.log(`This build is the ${which} one. Safe to deploy${which === 'prod' ? ' to production.' : '.'}`);
    console.log('');
    process.exit(0);
  }

  console.log(`DO NOT DEPLOY THIS BUILD. ${problems.length} problem${problems.length === 1 ? '' : 's'}:`);
  console.log('');
  for (const problem of problems) console.log(`  - ${problem}`);
  console.log('');
  console.log('Build it again with the right settings on the command itself, the way');
  console.log('docs/runbook.md sets out. Nothing has been deployed.');
  console.log('');
  process.exit(1);
}

if (require.main === module) main();

module.exports = { secretSupabaseKeysIn, textFiles, VENDOR_KEYS, TEST_REF };
