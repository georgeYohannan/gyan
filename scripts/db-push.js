// Applies the database files to ONE NAMED project, and makes you say which one.
//
//   node scripts/db-push.js test --check     what would go to gyan-test, changes nothing
//   node scripts/db-push.js test --go        apply it to gyan-test
//   node scripts/db-push.js prod --check     what would go to gyan-prod, changes nothing
//   node scripts/db-push.js prod --go        apply it to gyan-prod  (needs one more thing, below)
//
// WHY THIS EXISTS, and it is not tidiness.
//
// The Supabase command line is *linked* to exactly one project at a time. There is no argument
// on `supabase db push` that says which project -- it goes wherever the link points, and the
// link is invisible unless you go looking. docs/launch-checklist.md puts it plainly:
//
//     "Once a real production project exists, `npx supabase db push --remote` typed out of
//      habit still goes to the test one, and typed after a re-link still goes to production
//      when you meant the test one."
//
// Worse, Supabase LABELS the test project `production`, because that is the default name for a
// project's only environment. So the one line on screen that looks like a safety check reads
// `production` when you are pointed at the test project.
//
// This file makes the target part of the command instead. You cannot run it without naming
// test or prod, it re-links before it does anything, and it prints the target line it got back
// from Supabase -- the real one, not the one it hoped for.
//
// THE ONE EXTRA THING FOR PRODUCTION. `prod --go` refuses unless GYAN_I_MEAN_PRODUCTION=1 is
// set on that one command:
//
//     GYAN_I_MEAN_PRODUCTION=1 node scripts/db-push.js prod --go
//
// That is deliberately awkward. A database change cannot be undone by pointing at yesterday's
// build the way the website can -- it needs a restore, and a restore takes the whole project
// offline (see docs/runbook.md). So the website gets a one-command rollback and this gets a
// sentence you have to mean.
//
// WHAT IT NEEDS TO RUN WITHOUT ASKING QUESTIONS. Linking normally prompts for the database
// password. Set these and it does not:
//     SUPABASE_ACCESS_TOKEN   from https://supabase.com/dashboard/account/tokens
//     SUPABASE_DB_PASSWORD    the database password of the project being linked
// Keep both in .env.local, which is never committed.
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');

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
 * Everything this script reads settings from: `.env.local` first, then the real shell on top,
 * so a value typed on the command line always beats the file.
 *
 * THIS MUST BE BUILT BEFORE `REFS`, and that ordering is the whole point of it being here.
 */
const ENV = { ...readEnvFile(path.join(ROOT, '.env.local')), ...process.env };

/**
 * The two project references, and why one is in the code and one is not.
 *
 * The test project's reference is already written down in this repository in several places
 * (__tests__/web-headers-test.ts pins the content security policy to it, and the launch
 * checklist names it), so repeating it here hides nothing. A project reference is not a secret
 * in any case -- it is the first part of the project's public web address, which every visitor's
 * browser already knows.
 *
 * The production one is read from the environment anyway, so that this file does not have to be
 * edited -- and so that a copy of this repository with no .env.local simply cannot address
 * production at all.
 *
 * FIXED 2026-12-30: these two lines used to read `process.env` directly, at module load, while
 * `.env.local` was not opened until partway through main() -- AFTER the check that refuses to
 * run without a reference. So `GYAN_SUPABASE_REF_PROD` in that file was never once seen, and
 * `prod` could not be pushed at all: it died saying "There is no project reference for
 * gyan-prod" while the reference sat in the file it named. `test` hid the bug for eight days,
 * because it falls back to a hardcoded reference and therefore always worked.
 */
const REFS = {
  test: { ref: ENV.GYAN_SUPABASE_REF_TEST || 'ofnspnobzesxmyqjxzad', name: 'gyan-test' },
  prod: { ref: ENV.GYAN_SUPABASE_REF_PROD || '', name: 'gyan-prod' },
};

function run(args, env) {
  return spawnSync('npx', ['supabase', ...args], {
    cwd: ROOT,
    env,
    encoding: 'utf8',
    stdio: ['inherit', 'pipe', 'pipe'],
  });
}

/**
 * Pull the target line out of whatever Supabase printed.
 *
 * `migration list --remote` opens with a line of the shape
 *     Target: project gyan (ofnspnobzesxmyqjxzad) · production
 * and that line is the only trustworthy statement of where a push would land. It is read back
 * rather than assumed, because the whole point of this file is to not take the link on trust.
 */
function targetLine(output) {
  for (const line of (output || '').split('\n')) {
    if (/^\s*Target:/.test(line)) return line.trim();
  }
  return '';
}

function die(message) {
  console.error('');
  console.error(message);
  console.error('');
  process.exit(1);
}

async function main() {
  const which = process.argv[2];
  const mode = process.argv[3];

  if (!['test', 'prod'].includes(which) || !['--check', '--go'].includes(mode)) {
    die(
      [
        'Say which project, and whether you mean it.',
        '',
        '  node scripts/db-push.js test --check     what would go to gyan-test, changes nothing',
        '  node scripts/db-push.js test --go        apply it to gyan-test',
        '  node scripts/db-push.js prod --check     what would go to gyan-prod, changes nothing',
        '  GYAN_I_MEAN_PRODUCTION=1 node scripts/db-push.js prod --go',
        '',
        'There is no default on purpose. See the top of this file.',
      ].join('\n'),
    );
  }

  const target = REFS[which];
  if (!target.ref) {
    die(
      [
        `There is no project reference for ${target.name}.`,
        '',
        which === 'prod'
          ? 'Add GYAN_SUPABASE_REF_PROD to .env.local. It is the string in the project\'s web\naddress: https://<this-part>.supabase.co'
          : 'Add GYAN_SUPABASE_REF_TEST to .env.local.',
      ].join('\n'),
    );
  }

  const env = ENV;

  console.log('');
  console.log(`Pointing the command line at ${target.name} (${target.ref})...`);

  const linked = run(['link', '--project-ref', target.ref], env);
  if (linked.status !== 0) {
    die(
      [
        `Could not link to ${target.name}.`,
        '',
        (linked.stderr || linked.stdout || '').trim(),
        '',
        'If it asked for a password, put SUPABASE_ACCESS_TOKEN and SUPABASE_DB_PASSWORD in',
        '.env.local. See the top of this file.',
      ].join('\n'),
    );
  }

  // Ask Supabase where it thinks it is pointed, and believe that rather than the link command.
  const listed = run(['migration', 'list', '--remote'], env);
  const line = targetLine(listed.stdout) || targetLine(listed.stderr);

  console.log('');
  console.log('  ' + '-'.repeat(68));
  console.log(`  ${line || '(Supabase printed no Target line -- stop and find out why)'}`);
  console.log('  ' + '-'.repeat(68));
  console.log('');

  if (!line) die('Stopping. Without that line there is nothing saying where a push would go.');

  if (!line.includes(target.ref)) {
    die(
      [
        `STOP. You asked for ${target.name} (${target.ref}) and Supabase says it is pointed`,
        'somewhere else. Nothing has been pushed.',
        '',
        'Do not re-run this until you know why.',
      ].join('\n'),
    );
  }

  // The word `production` in that line is Supabase's name for a project's only environment. It
  // says nothing about whether this is Gyan's production project, and reading it as if it did
  // is exactly the mistake this file exists to prevent.
  if (which === 'test') {
    console.log('  Reading that line: the word "production" there is Supabase\'s name for a');
    console.log('  project\'s only environment. This IS the test project. That is the trap.');
    console.log('');
  }

  console.log(listed.stdout.trim());
  console.log('');

  if (mode === '--check') {
    console.log(`Nothing was pushed. That is what --check means.`);
    console.log(`When you want it applied:  node scripts/db-push.js ${which} --go`);
    console.log('');
    return;
  }

  if (which === 'prod' && process.env.GYAN_I_MEAN_PRODUCTION !== '1') {
    die(
      [
        'Refusing to push to gyan-prod.',
        '',
        'A database change cannot be rolled back by pointing at yesterday\'s build the way the',
        'website can. It needs a restore, and a restore takes the whole project offline.',
        '',
        'If you have read the list above and you mean it:',
        '',
        '  GYAN_I_MEAN_PRODUCTION=1 node scripts/db-push.js prod --go',
        '',
        'Before you do: confirm today\'s backup exists. docs/runbook.md says how.',
      ].join('\n'),
    );
  }

  console.log(`Applying the database files to ${target.name}...`);
  console.log('');
  const pushed = spawnSync('npx', ['supabase', 'db', 'push', '--remote'], {
    cwd: ROOT,
    env,
    stdio: 'inherit',
  });
  process.exit(pushed.status ?? 1);
}

if (require.main === module) main();

module.exports = { REFS, targetLine };
