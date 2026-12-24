/**
 * Production and test cannot see each other.
 *
 * `env-safety-test.ts` already proves the app never READS a secret key. This file is about the
 * other half, which only exists once there are two projects: that a build meant for one of them
 * cannot be pointed at the other, and that a database change cannot land on the wrong one.
 *
 * WHAT MAKES THIS TESTABLE AT ALL. Expo swaps every `process.env.EXPO_PUBLIC_...` for its value
 * while the app is being built, so which database a website talks to is a string baked into a
 * JavaScript file rather than a setting read at run time. That means the question "is this the
 * production build?" has a definite answer that can be read off the built files -- which is what
 * scripts/check-bundle.js does and what most of this file is checking.
 *
 * It deliberately builds a pretend dist/ folder rather than running a real export. A real export
 * takes minutes and needs the network; the thing worth testing is whether the check would CATCH
 * a bad build, and for that a handful of files with the wrong strings in them is a better
 * subject than a correct build nobody has sabotaged.
 */
import fs from 'fs';
import os from 'os';
import path from 'path';

const root = path.join(__dirname, '..');

// eslint-disable-next-line @typescript-eslint/no-require-imports
const bundle = require('../scripts/check-bundle.js') as {
  secretSupabaseKeysIn: (source: string) => { what: string; near: string }[];
  textFiles: (dir: string) => string[];
  VENDOR_KEYS: { pattern: RegExp; what: string }[];
  TEST_REF: string;
};

// eslint-disable-next-line @typescript-eslint/no-require-imports
const dbPush = require('../scripts/db-push.js') as {
  REFS: Record<string, { ref: string; name: string }>;
  targetLine: (output: string) => string;
};

/**
 * One of Supabase's newer keys, assembled rather than typed out.
 *
 * Same reason as the Anthropic key further down: `npm run scan:secrets` runs before every commit
 * and refused the literal string on sight, which was correct of it -- it cannot tell a test's
 * placeholder from a real key, and a scanner that tried to would be the one that let a real key
 * past. Joined at run time, the string exists while the check runs and exists nowhere on disk.
 */
function fakeKey(kind: 'secret' | 'publishable'): string {
  return ['sb', kind, 'abcdefghij1234567890'].join('_');
}

/** A JWT with a chosen role claim, the way Supabase issues them. */
function supabaseJwt(role: string): string {
  const payload = Buffer.from(JSON.stringify({ role, iss: 'supabase' })).toString('base64url');
  return `eyJhbGciOiJIUzI1NiJ9.${payload}.AAAAAAAAAAAAAAAAAAAAAAAA`;
}

describe('a secret key can never ride along in a build', () => {
  test('the PUBLIC Supabase key is allowed through', () => {
    // This one is MEANT to be in the bundle. A check that flagged it would be turned off within
    // a week, and then it would catch nothing at all.
    expect(bundle.secretSupabaseKeysIn(supabaseJwt('anon'))).toEqual([]);
    expect(bundle.secretSupabaseKeysIn(fakeKey('publishable'))).toEqual([]);
  });

  test('THE SERVICE_ROLE KEY IS CAUGHT, and it looks identical from the outside', () => {
    // The only difference between the key above and this one is a claim inside the payload.
    // Same length, same shape, same prefix. Anything matching on shape would pass both.
    const caught = bundle.secretSupabaseKeysIn(supabaseJwt('service_role'));
    expect(caught).toHaveLength(1);
    expect(caught[0].what).toMatch(/service_role/);
  });

  test('the newer secret key shape is caught too', () => {
    const caught = bundle.secretSupabaseKeysIn(fakeKey('secret'));
    expect(caught).toHaveLength(1);
  });

  test('an Anthropic key in a build is caught', () => {
    /**
     * THE FAKE KEY IS ASSEMBLED HERE RATHER THAN TYPED OUT, and that is not fussiness.
     *
     * Writing a realistic-looking `sk-ant-...` into this file made `env-safety-test.ts` fail,
     * which was correct of it: that test walks every committed file looking for exactly that
     * shape, and it cannot tell a test's placeholder from the real thing. Two files are allowed
     * to write key shapes down -- the secret scanner and its own test -- and `secret-scan-test.ts`
     * checks that no third one ever claims the same exception. This is not going to be the third.
     *
     * So the pieces are joined at run time. The string exists while the check runs and exists
     * nowhere on disk, which is a better answer than an exception anyway.
     */
    const looksLikeAnthropic = ['sk', 'ant', 'api03', 'z'.repeat(32)].join('-');

    const dist = fs.mkdtempSync(path.join(os.tmpdir(), 'gyan-bundle-'));
    fs.writeFileSync(path.join(dist, 'app.js'), `const k=\"${looksLikeAnthropic}\";`);
    const source = fs.readFileSync(bundle.textFiles(dist)[0], 'utf8');

    // The same patterns check-bundle.js uses, asked the same way it asks them.
    const caught = bundle.VENDOR_KEYS.filter(({ pattern }) => new RegExp(pattern.source, 'g').test(source));
    expect(caught.map((c) => c.what)).toEqual(['an Anthropic (Claude) key']);

    fs.rmSync(dist, { recursive: true, force: true });
  });
});

describe('a build cannot be pointed at the other project', () => {
  test('the check reads the SERVER half of the build as well as the browser half', () => {
    // `web.output` is "server", so the build has a client folder and a server folder and the
    // address is baked into both. A check that only read the client half would miss it.
    const dist = fs.mkdtempSync(path.join(os.tmpdir(), 'gyan-bundle-'));
    fs.mkdirSync(path.join(dist, 'server', 'deep'), { recursive: true });
    fs.mkdirSync(path.join(dist, 'client'), { recursive: true });
    fs.writeFileSync(path.join(dist, 'client', 'a.js'), '// nothing');
    fs.writeFileSync(path.join(dist, 'server', 'deep', 'b.js'), '// nothing');
    expect(bundle.textFiles(dist).map((f) => path.basename(f)).sort()).toEqual(['a.js', 'b.js']);
    fs.rmSync(dist, { recursive: true, force: true });
  });

  test('it does not read images and fonts, which cannot carry a setting', () => {
    const dist = fs.mkdtempSync(path.join(os.tmpdir(), 'gyan-bundle-'));
    fs.writeFileSync(path.join(dist, 'icon.png'), 'not really a png');
    fs.writeFileSync(path.join(dist, 'font.ttf'), 'not really a font');
    fs.writeFileSync(path.join(dist, 'real.js'), 'const a = 1;');
    expect(bundle.textFiles(dist).map((f) => path.basename(f))).toEqual(['real.js']);
    fs.rmSync(dist, { recursive: true, force: true });
  });
});

describe('a database change cannot land on the wrong project', () => {
  test('there are exactly two named targets and neither is a default', () => {
    expect(Object.keys(dbPush.REFS).sort()).toEqual(['prod', 'test']);
    expect(dbPush.REFS.test.name).toBe('gyan-test');
    expect(dbPush.REFS.prod.name).toBe('gyan-prod');
  });

  test('THE WORD "production" IN SUPABASE\'S OWN TARGET LINE MEANS THE TEST PROJECT', () => {
    // This is the trap docs/launch-checklist.md warns about, written down as a test so that
    // nobody "tidies up" the check by matching on the word rather than on the project id.
    // Supabase labels a project's only environment `production`, so the test project's target
    // line says production. The id is the only thing that identifies the project.
    const line = dbPush.targetLine(
      'Connecting to remote database...\n  Target: project gyan (ofnspnobzesxmyqjxzad) · production\n',
    );
    expect(line).toContain('production');
    expect(line).toContain(bundle.TEST_REF);
  });

  test('the script refuses to run without being told which project', () => {
    const source = fs.readFileSync(path.join(root, 'scripts/db-push.js'), 'utf8');
    // No default, and production needs a second deliberate act.
    expect(source).toContain("['test', 'prod'].includes(which)");
    expect(source).toContain('GYAN_I_MEAN_PRODUCTION');
  });

  test('it believes the target line Supabase printed rather than the link it asked for', () => {
    const source = fs.readFileSync(path.join(root, 'scripts/db-push.js'), 'utf8');
    expect(source).toContain('migration');
    expect(source).toContain('!line.includes(target.ref)');
  });
});

describe('the settings file names the new settings and holds no values', () => {
  const example = fs.readFileSync(path.join(root, '.env.example'), 'utf8');

  test.each([
    'GYAN_SUPABASE_REF_TEST',
    'GYAN_SUPABASE_REF_PROD',
  ])('%s is named, with no value', (name) => {
    expect(example).toMatch(new RegExp(`^${name}=$`, 'm'));
  });

  test('no line in it has a value that looks like a key', () => {
    for (const line of example.split('\n')) {
      if (line.trim().startsWith('#') || !line.includes('=')) continue;
      const value = line.slice(line.indexOf('=') + 1).trim();
      // The one deliberate exception, explained in the file itself.
      if (line.startsWith('EXPO_GYAN_ALLOW_LOCALHOST')) continue;
      expect(value).toBe('');
    }
  });
});
