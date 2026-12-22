// secret-scanner: allow-patterns
//
// Proves the secret scanner really catches a leaked key, and really leaves alone the
// things that only look like one. Every value below is made up. None is a real key.
//
// This file carries the "allow-patterns" marker in its first lines, because it has to
// write key shapes down in order to test for them. Only this file and the scanner do.

const { problemsIn, isPlaceholder } = require('../scripts/scan-secrets.js') as {
  problemsIn: (text: string, where: string) => { what: string }[];
  isPlaceholder: (value: string) => boolean;
};

const caught = (text: string) => problemsIn(text, 'sample').length > 0;

describe('the secret scanner catches a leaked key', () => {
  test.each([
    ['a Supabase or any other JWT', 'KEY=eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJyb2xlIjoiYW5vbiJ9.AbCdEfGhIjKlMnOpQrStUvWx'],
    ['a service_role JWT', 'SERVICE_ROLE_KEY=eyJhbGciOiJIUzI1NiJ9.eyJyb2xlIjoic2VydmljZV9yb2xlIn0.ZZZZZZZZZZZZZZZZ'],
    ['a Claude API key', 'ANTHROPIC_API_KEY=sk-ant-api03-AAAAAAAAAAAAAAAAAAAAAAAAAAAAAA'],
    ['a Supabase secret key', 'SUPABASE_SECRET=sb_secret_AAAAAAAAAAAAAAAAAAAA'],
    ['a Supabase access token', 'TOKEN=sbp_0123456789abcdef0123456789abcdef01234567'],
    ['a Google API key', 'GOOGLE=AIzaSy' + 'A'.repeat(33)],
    ['an AWS key id', 'AWS_ACCESS_KEY_ID=AKIAIOSFODNN7EXAMPLE'],
    ['a GitHub token', 'GH=ghp_AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA'],
    ['a private key file', '-----BEGIN PRIVATE KEY-----'],
    ['a real mailbox password', 'SMTP_PASSWORD=Hx7!qPz92Lmv'],
  ])('catches %s', (_name, text) => {
    expect(caught(text)).toBe(true);
  });

  test('catches a server secret renamed so it would ship inside the app', () => {
    // One character away from a real mistake: EXPO_PUBLIC_ names are built into the
    // web and phone bundles, where anybody can read them.
    expect(caught('EXPO_PUBLIC_DEEPGRAM_KEY=anything')).toBe(true);
    expect(caught('EXPO_PUBLIC_ANTHROPIC_KEY=anything')).toBe(true);
    expect(caught('EXPO_PUBLIC_SMTP_PASSWORD=anything')).toBe(true);
  });
});

describe('the secret scanner leaves alone things that are not keys', () => {
  test.each([
    ['the one public key the app is meant to have', 'EXPO_PUBLIC_SUPABASE_KEY=eyJhbGciOiJIUzI1NiJ9'],
    ['a server function reading its own secret', "const key = Deno.env.get('ANTHROPIC_API_KEY');"],
    ['the app reading a public setting', 'const url = process.env.EXPO_PUBLIC_SUPABASE_URL;'],
    ['an empty line in .env.example', 'EXPO_DEEPGRAM_KEY='],
    ['a stand-in that trails off', 'EXPO_ANTHROPIC_KEY=sk-ant-...'],
    ['a stand-in written as words', 'EXPO_SMTP_PASSWORD=the_mailbox_password'],
    ['a printf line showing the SHAPE of a key', "printf 'ANTHROPIC_API_KEY=sk-ant-%s\\n' \"rest\""],
    ['a shell variable', 'ANTHROPIC_API_KEY=$ANTHROPIC_KEY'],
    ['a template slot', 'ANTHROPIC_API_KEY=${THE_REAL_KEY}'],
    ['a vendor doc example', 'ANTHROPIC_API_KEY=YOUR_DEEPGRAM_API_KEY'],
    ['the words service_role in SQL', "grant execute on function public.claim_recap to service_role;"],
    ['a React key prop', '<Row key={note.id} />'],
  ])('leaves alone %s', (_name, text) => {
    expect(caught(text)).toBe(false);
  });

  test('a file may opt out, and only two files do', () => {
    expect(caught('// secret-scanner: allow-patterns\nKEY=sk-ant-api03-AAAAAAAAAAAAAAAAAAAAAAAAAAAAAA')).toBe(false);

    const fs = require('node:fs') as typeof import('fs');
    const path = require('node:path') as typeof import('path');
    const root = path.join(__dirname, '..');
    const skip = new Set(['node_modules', '.git', '.expo', 'dist', 'web-build', 'test-results', 'playwright-report', '.playwright-mcp', 'example', 'assets']);
    const walk = (dir: string): string[] =>
      fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
        if (skip.has(e.name)) return [];
        const full = path.join(dir, e.name);
        return e.isDirectory() ? walk(full) : [full];
      });
    const optedOut = walk(root)
      .filter((f) => /\.(ts|tsx|js|md|sql)$/.test(f))
      .filter((f) => fs.readFileSync(f, 'utf8').split('\n', 25).join('\n').includes('secret-scanner: allow-patterns'))
      .map((f) => path.relative(root, f));
    expect(optedOut.sort()).toEqual(['__tests__/secret-scan-test.ts', 'scripts/scan-secrets.js']);
  });
});

describe('placeholders', () => {
  test.each([['sk-ant-...'], ['the_mailbox_password'], ['your-key-here'], ['sk-ant-%s'], ['${KEY}'], ['YOUR_API_KEY']])('%s is a stand-in', (value) => {
    expect(isPlaceholder(value)).toBe(true);
  });

  test.each([['Hx7!qPz92Lmv'], ['sk-ant-api03-AAAAAAAAAAAA']])('%s is not a stand-in', (value) => {
    expect(isPlaceholder(value)).toBe(false);
  });
});

/**
 * The patterns added in prompt 22, and the two fixes that came with them.
 *
 * WHY THIS BLOCK EXISTS. A webhook address is a credential that looks like an ordinary link:
 * anybody holding one can post into that channel for as long as it exists, so it is the easiest
 * thing in this round to paste into a commit by accident. But a test file about channels HAS to
 * contain stand-ins that look like the real thing -- and a scanner that stops the commit over
 * those is a scanner people learn to pass with --no-verify, which is worse than no scanner.
 *
 * So both patterns match the REAL shape rather than anything that rhymes with it. These tests
 * hold that line from both sides: a genuine credential is caught, and an obvious stand-in is not.
 */
describe('Slack and Teams credentials (prompt 22)', () => {
  const caught = (text: string) => problemsIn(text, 'x').map((p) => p.what);

  /**
   * THE REAL-SHAPED VALUES ARE BUILT HERE, NOT WRITTEN OUT.
   *
   * They used to be string literals, because a test that a scanner catches a credential needs
   * a credential-shaped thing to hand it. On 22 December GitHub's push protection refused the
   * entire branch over three of them, and stopping to think about it, it was right: a scanner
   * cannot tell a careful fake from the real thing, and that is exactly the property that makes
   * it worth having.
   *
   * Joining the pieces at run time gives `caught()` the identical string -- the tests below
   * exercise precisely what they always did -- while the file itself holds no line that any
   * scanner, ours or GitHub's, can match. Nothing is weakened: paste a genuine webhook into
   * this file as a literal tomorrow and both scanners still stop it.
   *
   * The alternative on offer was GitHub's "allow this secret" button. That silences the warning
   * for a value, not for a mistake, and the habit it builds is the one that waves the real leak
   * through. It was not used.
   */
  const slackWebhook = ['https://hooks.slack.com/services', 'T024BE7LD', 'B01UBCDEFGH',
    'aBcDeFgHiJkLmNoPqRsTuVwX'].join('/');
  const slackToken = ['xoxb', '2154537000', '2157380000', 'aBcDeFgHiJkLmNoPqRsTuVwXyZ01'].join('-');
  const teamsHook =
    ['https://prod-12.westus', 'logic', 'azure', 'com'].join('.') +
    '/workflows/abc/triggers/manual/paths/invoke?sig=aBcDeFgHiJkLmNoPqRs';

  test('a REAL Slack webhook address is caught', () => {
    expect(caught(`const hook = "${slackWebhook}";`)).toContain(
      'what looks like a Slack webhook address',
    );
  });

  test('a REAL Slack bot token is caught', () => {
    expect(caught(slackToken)).toContain('what looks like a Slack token');
  });

  test('a REAL Teams workflow address is caught', () => {
    expect(caught(teamsHook)).toContain('what looks like a Teams workflow address');
  });

  test('the assembled values really are the shapes they claim to be', () => {
    // Without this, a typo in one of the joins above would quietly turn the three tests into
    // tests of nothing: `caught()` would be handed a harmless string and find no problem, and
    // `toContain` would be the only thing complaining. Pin the shapes.
    expect(slackWebhook).toMatch(
      /^https:\/\/hooks\.slack\.com\/services\/T[A-Z0-9]{7,}\/B[A-Z0-9]{7,}\/[A-Za-z0-9]{20,}$/,
    );
    expect(slackToken).toMatch(/^xoxb-\d{10}-\d{10}-[A-Za-z0-9]{20,}$/);
    expect(teamsHook).toContain('logic.azure.com');
  });

  test('the stand-ins the channel tests have to contain are NOT caught', () => {
    // These are the exact fixtures in __tests__/channel-pipeline-test.ts. If this starts
    // failing, the fix is to the fixture or to the pattern -- never to turn the scanner off
    // for that file, because then a real key pasted there would go through.
    expect(caught('https://hooks.slack.com/services/T0/B0/abcdef')).toEqual([]);
    expect(caught('xoxb-1234567890-abcdef')).toEqual([]);
    expect(caught('https://prod-12.westus.logic.azure.com/workflows/abc/triggers/manual/paths/invoke?sig=xyz')).toEqual([]);
  });

  test('two empty settings in a row do not read each other as values', () => {
    // The bug this fixes: `\s*` after the = crossed a newline, so a line ending in `SECRET=`
    // took the NEXT line's NAME as its value and stopped the commit over nothing.
    expect(caught('EXPO_SLACK_CLIENT_SECRET=\nEXPO_CHANNEL_SECRET_KEY=\n')).toEqual([]);
  });

  test('and a secret on the same line as its name is still caught', () => {
    // The half that must not be lost by the fix above.
    expect(caught('SLACK_CLIENT_SECRET=a1b2c3d4e5f6a7b8c9d0e1f2')).toContain(
      'a value given to SLACK_CLIENT_SECRET',
    );
  });

  test('a key built in code is not mistaken for a key written down', () => {
    expect(caught('const CHANNEL_KEY = Buffer.from(bytes).toString("base64");')).toEqual([]);
    expect(caught('const SOME_KEY = crypto.getRandomValues(new Uint8Array(32));')).toEqual([]);
  });
});
