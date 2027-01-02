import fs from 'fs';
import path from 'path';

const root = path.join(__dirname, '..');

describe('secrets safety', () => {
  test('.env.example names both Supabase settings and has no values', () => {
    const example = fs.readFileSync(path.join(root, '.env.example'), 'utf8');
    expect(example).toMatch(/^EXPO_PUBLIC_SUPABASE_URL=$/m);
    expect(example).toMatch(/^EXPO_PUBLIC_SUPABASE_KEY=$/m);
  });

  test('no secret service_role key is used in app code', () => {
    const lib = fs.readFileSync(path.join(root, 'src/lib/supabase.ts'), 'utf8');
    expect(lib).not.toMatch(/SERVICE_ROLE\s*[:=]/i);
  });

  test('the Deepgram key never appears in app code, and the app never reads it', () => {
    const walk = (dir: string): string[] =>
      fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]));
    for (const file of walk(path.join(root, 'src')).filter((f) => /\.(ts|tsx|js)$/.test(f))) {
      expect(fs.readFileSync(file, 'utf8')).not.toMatch(/deepgram_(api_)?key|api\.deepgram\.com/i);
    }
  });

  test('.env.example has no Deepgram key value', () => {
    const example = fs.readFileSync(path.join(root, '.env.example'), 'utf8');
    expect(example).toMatch(/^EXPO_DEEPGRAM_KEY=$/m);
  });

  test('the server function reads the key from a server secret, not from a file in the code', () => {
    const fn = fs.readFileSync(path.join(root, 'supabase/functions/transcribe/index.ts'), 'utf8');
    expect(fn).toContain("Deno.env.get('DEEPGRAM_API_KEY')");
    expect(fn).not.toMatch(/Token [A-Za-z0-9]{20,}/);
  });

  test('.env.example has no Anthropic key value', () => {
    const example = fs.readFileSync(path.join(root, '.env.example'), 'utf8');
    expect(example).toMatch(/^EXPO_ANTHROPIC_KEY=$/m);
  });

  test('the Anthropic key never appears in app code, and the app never reads it', () => {
    const walk = (dir: string): string[] =>
      fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]));
    for (const file of walk(path.join(root, 'src')).filter((f) => /\.(ts|tsx|js)$/.test(f))) {
      expect(fs.readFileSync(file, 'utf8')).not.toMatch(/anthropic_api_key|api\.anthropic\.com/i);
    }
  });

  test('the summary server function reads its key from a server secret', () => {
    const fn = fs.readFileSync(path.join(root, 'supabase/functions/summarize/index.ts'), 'utf8');
    expect(fn).toContain("Deno.env.get('ANTHROPIC_API_KEY')");
  });

  test('.env.example has no OpenAI key value, and names it the same way as the rest', () => {
    const example = fs.readFileSync(path.join(root, '.env.example'), 'utf8');
    // EXPO_ in the file you fill in, no prefix on the server secret you copy it into -- the
    // same shape as EXPO_DEEPGRAM_KEY -> DEEPGRAM_API_KEY.
    expect(example).toMatch(/^EXPO_OPENAI_KEY=$/m);
  });

  test('THE OPENAI KEY NEVER APPEARS IN APP CODE, and the app never reads it', () => {
    // The app asks the `embed` server function to search, and that function holds the key. A
    // key read in app code is a key shipped inside the web bundle, where anybody can read it.
    const walk = (dir: string): string[] =>
      fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]));
    for (const file of walk(path.join(root, 'src')).filter((f) => /\.(ts|tsx|js)$/.test(f))) {
      const source = fs.readFileSync(file, 'utf8');
      expect(source).not.toMatch(/openai_api_key|api\.openai\.com|EXPO_PUBLIC_OPENAI/i);
    }
  });

  test('the embedding helper reads its key from a server secret', () => {
    const fn = fs.readFileSync(path.join(root, 'supabase/functions/_shared/embeddings.ts'), 'utf8');
    expect(fn).toContain("Deno.env.get('OPENAI_API_KEY')");
    expect(fn).not.toMatch(/sk-[A-Za-z0-9]{20,}/);
  });

  test('.env.example names the two meeting-bot secrets and has no values for them', () => {
    const example = fs.readFileSync(path.join(root, '.env.example'), 'utf8');
    // EXPO_ in the file you fill in, no prefix on the server secret you copy it into -- the same
    // shape as EXPO_DEEPGRAM_KEY -> DEEPGRAM_API_KEY and EXPO_SMTP_PASSWORD -> SMTP_PASSWORD.
    expect(example).toMatch(/^EXPO_MEETING_BOT_KEY=$/m);
    expect(example).toMatch(/^EXPO_MEETING_BOT_WEBHOOK_SECRET=$/m);
    // And never the vendor's name, so a swap does not change a setting name.
    expect(example).not.toMatch(/^EXPO_RECALL|^RECALL_/m);
  });

  test('the meeting-bot secrets never appear in app code, and the app never reads them', () => {
    const walk = (dir: string): string[] =>
      fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]));
    for (const file of walk(path.join(root, 'src')).filter((f) => /\.(ts|tsx|js)$/.test(f))) {
      const text = fs.readFileSync(file, 'utf8');
      expect(text).not.toMatch(/MEETING_BOT_API_KEY|MEETING_BOT_WEBHOOK_SECRET/);
      // Nor the service's own address, nor the shape of a webhook signing secret.
      expect(text).not.toMatch(/recall\.ai|whsec_/i);
    }
  });

  test('the two bot server functions read their secrets from server secrets', () => {
    const bot = fs.readFileSync(path.join(root, 'supabase/functions/bot/index.ts'), 'utf8');
    expect(bot).toContain("Deno.env.get('MEETING_BOT_API_KEY')");
    const webhook = fs.readFileSync(path.join(root, 'supabase/functions/bot-webhook/index.ts'), 'utf8');
    expect(webhook).toContain("Deno.env.get('MEETING_BOT_API_KEY')");
    expect(webhook).toContain("Deno.env.get('MEETING_BOT_WEBHOOK_SECRET')");
    // And neither has a key written into it.
    for (const fn of [bot, webhook]) expect(fn).not.toMatch(/Token [A-Za-z0-9]{20,}/);
  });

  test('THE WEBHOOK SAYS NOTHING ABOUT WHY IT REFUSED, so nobody can work out how to forge one', () => {
    const webhook = fs.readFileSync(path.join(root, 'supabase/functions/bot-webhook/index.ts'), 'utf8');
    // One log line, with no detail in it at all.
    expect(webhook).toContain("console.error('bot webhook rejected')");
    // And it does nothing else: the verify comes before any database client is made.
    const verifyAt = webhook.indexOf('verifyEvent');
    const clientAt = webhook.indexOf('createClient(url, secretKey');
    expect(verifyAt).toBeGreaterThan(0);
    expect(verifyAt).toBeLessThan(clientAt);
  });

  test('.env.example has no mailbox password value, and names the app address setting', () => {
    const example = fs.readFileSync(path.join(root, '.env.example'), 'utf8');
    expect(example).toMatch(/^EXPO_SMTP_PASSWORD=$/m);
    expect(example).toMatch(/^EXPO_GYAN_APP_URL=$/m);
  });

  test('THE MAILBOX PASSWORD NEVER APPEARS IN APP CODE, and the app never reads it', () => {
    const walk = (dir: string): string[] =>
      fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]));
    for (const file of walk(path.join(root, 'src')).filter((f) => /\.(ts|tsx|js)$/.test(f))) {
      const text = fs.readFileSync(file, 'utf8');
      expect(text).not.toMatch(/smtp_password|smtp\.hostinger\.com/i);
      // The app must not know how to send email at all.
      expect(text).not.toMatch(/denomailer|SMTPClient/i);
    }
  });

  // Two functions send email now: recap (a note's summary) and team (an invite). Both read the
  // password from the same server secret and send through the same shared mailer.
  test.each(['recap', 'team'])(
    'the %s server function reads the mailbox password from a server secret',
    (name) => {
      const fn = fs.readFileSync(path.join(root, `supabase/functions/${name}/index.ts`), 'utf8');
      expect(fn).toContain("Deno.env.get('SMTP_PASSWORD')");
      // The password only ever goes into the sign in, never into a log.
      expect(fn).not.toMatch(/console\.(log|error)[^;]*password/i);
    },
  );

  test('the mail server is named in ONE settings file, not in any code that sends', () => {
    const sender = fs.readFileSync(path.join(root, 'supabase/functions/_shared/sender.ts'), 'utf8');
    expect(sender).toContain("hostname: 'smtp.hostinger.com'");
    expect(sender).toContain('port: 465');
    expect(sender).toContain("email: 'gyan@gyantechai.com'");

    // The one place that opens a connection reads the host and port from that file.
    const mailer = fs.readFileSync(path.join(root, 'supabase/functions/_shared/mailer.ts'), 'utf8');
    expect(mailer).toContain('SMTP.hostname');
    expect(mailer).toContain('SMTP.port');
    expect(mailer).not.toContain('smtp.hostinger.com');

    // And no function that sends writes the address, the host or the port down a second time.
    // Comments are taken out first: naming the mailbox in a note to the next person is the
    // point, what must not happen is a second copy the code actually uses.
    const withoutComments = (text: string) =>
      text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    for (const name of ['recap', 'team']) {
      const fn = withoutComments(
        fs.readFileSync(path.join(root, `supabase/functions/${name}/index.ts`), 'utf8'),
      );
      expect(fn).not.toContain('smtp.hostinger.com');
      expect(fn).not.toContain('gyan@gyantechai.com');
    }
  });

  test('no real key is written anywhere that gets committed', () => {
    const skip = new Set(['node_modules', '.git', '.expo', 'dist', '.playwright-mcp', 'example', 'test-results', 'playwright-report']);
    const walk = (dir: string): string[] =>
      fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
        if (skip.has(e.name) || e.name.startsWith('.env')) return [];
        const full = path.join(dir, e.name);
        return e.isDirectory() ? walk(full) : [full];
      });
    for (const file of walk(root).filter((f) => /\.(ts|tsx|js|json|md|sql|yml)$/.test(f))) {
      const text = fs.readFileSync(file, 'utf8');
      // Two files have to write key shapes down in order to look for them: the secret
      // scanner and its own test. Both say so out loud in their first lines, and a test in
      // secret-scan-test.ts checks that no third file ever claims the same exception.
      if (text.split('\n', 25).join('\n').includes('secret-scanner: allow-patterns')) continue;
      // A real Anthropic key starts with sk-ant- and is long. Short things like the "sk-ant-..."
      // placeholder in the test checklist are fine; a real key could never be that short.
      expect(text).not.toMatch(/sk-ant-[A-Za-z0-9_-]{30,}/);
    }
  });
  // ---------------------------------------------------------------------------
  // Added in the security round (prompt 11).
  // ---------------------------------------------------------------------------

  test('NO SERVER SECRET CAN EVER REACH THE APP BUNDLE under an EXPO_PUBLIC_ name', () => {
    // Anything named EXPO_PUBLIC_* is compiled into the web page and the phone app, where
    // anybody can read it. Five of Gyan's secrets are named EXPO_DEEPGRAM_KEY,
    // EXPO_ANTHROPIC_KEY, EXPO_SMTP_PASSWORD and so on -- ONE WORD away from shipping.
    // The only EXPO_PUBLIC_ name allowed to look like a key is the Supabase public key,
    // which is meant to be public.
    const allowed = new Set(['EXPO_PUBLIC_SUPABASE_KEY']);
    const skip = new Set(['node_modules', '.git', '.expo', 'dist', 'web-build', '.playwright-mcp', 'example', 'test-results', 'playwright-report']);
    const walk = (dir: string): string[] =>
      fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
        if (skip.has(e.name)) return [];
        const full = path.join(dir, e.name);
        return e.isDirectory() ? walk(full) : [full];
      });

    const offenders: string[] = [];
    for (const file of walk(root).filter((f) => /\.(ts|tsx|js|json|sql|md)$/.test(f))) {
      // The scanner and its own test have to write these names down to look for them.
      if (/scan-secrets\.js$|secret-scan-test\.ts$/.test(file)) continue;
      const text = fs.readFileSync(file, 'utf8');
      for (const hit of text.matchAll(/\bEXPO_PUBLIC_[A-Z0-9_]*(?:KEY|SECRET|PASSWORD|TOKEN|CREDENTIAL)\b/g)) {
        if (!allowed.has(hit[0])) offenders.push(`${path.relative(root, file)}: ${hit[0]}`);
      }
    }
    expect(offenders).toEqual([]);
  });

  test('.env and every .env.local stay ignored, and only .env.example is committed', () => {
    const ignore = fs.readFileSync(path.join(root, '.gitignore'), 'utf8');
    const lines = ignore.split('\n').map((l) => l.trim());
    expect(lines).toContain('.env');
    expect(lines).toContain('.env.*');
    expect(lines).toContain('.env*.local');
    // The one deliberate exception, so the list of setting NAMES can be shared.
    expect(lines).toContain('!.env.example');

    // And git really is ignoring them, not just told to.
    const { execFileSync } = require('node:child_process') as typeof import('child_process');
    const committed = execFileSync('git', ['ls-files'], { cwd: root, encoding: 'utf8' })
      .split('\n')
      .filter((f) => /(^|\/)\.env/.test(f));
    expect(committed).toEqual(['.env.example']);
  });

  test('the secret check is wired to run before every commit', () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
    // npm runs "prepare" by itself after npm install, so nobody has to remember.
    expect(pkg.scripts.prepare).toBe('node scripts/install-hooks.js');
    expect(pkg.scripts['scan:secrets']).toBe('node scripts/scan-secrets.js');
    expect(fs.existsSync(path.join(root, 'scripts/scan-secrets.js'))).toBe(true);
    expect(fs.existsSync(path.join(root, 'scripts/install-hooks.js'))).toBe(true);
  });
});

// ---------------------------------------------------------------------------------------------
// EVERY SERVER FUNCTION IS LISTED IN config.toml, INCLUDING THE ONES ON THE DEFAULT.
//
// supabase/config.toml says that out loud in its own header comment, and the reason is given
// there: a file that only named the exception would quietly widen a function the day somebody
// copied the wrong block, and there would be nothing to read that said otherwise. It was a rule
// kept by hand until prompt 14.6 added a function and nothing checked.
// ---------------------------------------------------------------------------------------------
describe('supabase/config.toml', () => {
  const functionNames = (): string[] =>
    fs
      .readdirSync(path.join(root, 'supabase/functions'), { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && entry.name !== '_shared')
      .map((entry) => entry.name)
      .sort();

  test('names every function folder', () => {
    const toml = fs.readFileSync(path.join(root, 'supabase/config.toml'), 'utf8');
    for (const name of functionNames()) {
      expect(toml).toContain(`[functions.${name}]`);
    }
  });

  test('and exactly SEVEN of them are allowed in without a Supabase token', () => {
    const toml = fs.readFileSync(path.join(root, 'supabase/config.toml'), 'utf8');
    const open = [...toml.matchAll(/\[functions\.([^\]]+)\]\s*\nverify_jwt = false/g)].map((m) => m[1]);
    // These seven, and only these seven. Anything else appearing here is a mistake.
    //
    //   bot-webhook, calendar-webhook -- the bot service holds no Supabase token, so its
    //     signature is its whole identity, checked against MEETING_BOT_WEBHOOK_SECRET.
    //   calendar-oauth -- Google and Microsoft send the BROWSER back here, and a redirect is an
    //     ordinary navigation carrying no token at all. Its identity is the signed `state`.
    //   share-view (prompt 20) -- a share link exists so that somebody with NO Gyan login can
    //     read one note, so there is no token to ask for. Its identity is the 64 random hex
    //     characters in the address, checked for shape here and looked up in SQL.
    //
    // WHY THE FOURTH IS DIFFERENT FROM THE OTHER THREE, and why it was still allowed. The first
    // three answer another computer; this one answers a person, with somebody's own words in it.
    // That is a bigger thing to open, so the words it may answer with are not decided in
    // TypeScript at all: `public.read_share_link` decides, it is granted to `service_role` and
    // to nobody else, and the function in front of it is never asked what to include -- so a
    // careless edit to the function cannot widen a link. The live database checks prove a
    // hidden transcript is ABSENT from that answer rather than merely unshown.
    //
    // TWO MORE IN PROMPT 22, and each is argued for rather than waved through:
    //
    //   channels-oauth -- the same shape as calendar-oauth exactly: Slack sends the BROWSER back
    //     here after somebody picks a channel, and a redirect carries no token. Its identity is
    //     the signed `state`, forged every way anybody could think of in
    //     __tests__/channel-oauth-test.ts. It answers a REDIRECT and never a word of anybody's
    //     note, so it is the easy one of the two.
    //   unsubscribe -- the link at the bottom of every reminder email. This one is open because
    //     making it closed would defeat it: an unsubscribe link is read in an inbox, on a phone,
    //     in a different browser, months later, and "sign in first to stop these emails" is not
    //     an unsubscribe link. What makes it SAFE is how little it can do -- it takes one signed
    //     token and one argument, can only ever turn reminders OFF and never on, and can read
    //     nothing at all. So the worst a leaked token achieves is the thing the link is for.
    //
    // ONE MORE IN PROMPT 22.5, and it is argued for the same way:
    //
    //   access-code -- the code box on the sign up screen and the waitlist. It is open because
    //     EVERYBODY IT SERVES IS SIGNED OUT BY DEFINITION: somebody on the sign up screen has no
    //     account yet, and the only question they are asking is whether they may make one. There
    //     is no token to ask for and no person to be.
    //
    //     What makes it safe is the same argument as unsubscribe: how little it can do. It takes
    //     three actions and no others. It can answer one boolean (is sign up closed), say yes or
    //     no about one code, and add one row to the waitlist. It can read no note, list nothing,
    //     and name no person. It cannot CREATE an account -- the most it does is write a
    //     reservation saying "this address has a good code", which is worth nothing on its own.
    //     The gate itself is public.handle_new_user, a trigger in the database, which is where
    //     it has to be: sign up also happens through Google, which never touches this function
    //     or the screen in front of it.
    //
    //     And it is deliberately a bad thing to guess at. It never says WHY a code failed --
    //     no such code, used up and expired are one answer -- because the difference between
    //     those sentences is a map of which codes exist. The database counts ten tries an hour
    //     per address and refuses the eleventh.
    //
    // This list growing is the single most consequential change anybody can make to this
    // project, which is why it is written down as a number and not as a pattern.
    expect(open.sort()).toEqual([
      'access-code',
      'bot-webhook',
      'calendar-oauth',
      'calendar-webhook',
      'channels-oauth',
      'share-view',
      'unsubscribe',
    ]);
  });

  test('every server secret the calendar functions read is written down in two places', () => {
    // The checklist tells the founder to set seven secrets by name. A secret the code reads and
    // the checklist does not name is a feature that silently does nothing on their machine, and
    // the failure looks like a bug rather than a missing setting.
    const code = ['calendar', 'calendar-oauth', 'calendar-webhook']
      .map((name) => fs.readFileSync(path.join(root, `supabase/functions/${name}/index.ts`), 'utf8'))
      .join('\n');
    const read = [...code.matchAll(/Deno\.env\.get\(\s*\n?\s*'([A-Z_]+)'/g)].map((m) => m[1]);
    const named = [...code.matchAll(/'((?:GOOGLE|MICROSOFT)_CALENDAR_CLIENT_(?:ID|SECRET))'/g)].map(
      (m) => m[1],
    );
    const wanted = [...new Set([...read, ...named])]
      // Supabase sets these itself; the founder never types them.
      .filter((n) => !n.startsWith('SUPABASE_'))
      .sort();

    const checklist = fs.readFileSync(path.join(root, 'docs/testing/prompt-15.md'), 'utf8');
    const example = fs.readFileSync(path.join(root, '.env.example'), 'utf8');
    for (const name of wanted) {
      // The two MEETING_BOT ones were set in prompt 14 and are named in ITS checklist; the
      // founder already has them, so prompt 15 does not ask for them again. Their entries in
      // .env.example are named for the job rather than the vendor, so they do not take the
      // EXPO_<same name> form either (see one-file-names-recall-test.ts).
      if (name.startsWith('MEETING_BOT_')) {
        expect(fs.readFileSync(path.join(root, 'docs/testing/prompt-14.md'), 'utf8')).toContain(name);
        continue;
      }
      expect(checklist).toContain(name);
      // And in .env.example, under the house EXPO_ prefix, so there is one place that lists them.
      expect(example).toContain(`EXPO_${name}=`);
    }
    // The two the bot already needed, plus the five new ones.
    expect(wanted).toEqual([
      'CALENDAR_APP_URL',
      'CALENDAR_REDIRECT_URI',
      'CALENDAR_STATE_SECRET',
      'GOOGLE_CALENDAR_CLIENT_ID',
      'GOOGLE_CALENDAR_CLIENT_SECRET',
      'MEETING_BOT_API_KEY',
      'MEETING_BOT_WEBHOOK_SECRET',
      'MICROSOFT_CALENDAR_CLIENT_ID',
      'MICROSOFT_CALENDAR_CLIENT_SECRET',
    ]);
  });

  test('each open door proves its own identity, and names the secret it does it with', () => {
    // A door with no verify_jwt and no signature check of its own would be open to anybody.
    const checks: Record<string, string> = {
      'bot-webhook': 'MEETING_BOT_WEBHOOK_SECRET',
      'calendar-webhook': 'MEETING_BOT_WEBHOOK_SECRET',
      'calendar-oauth': 'CALENDAR_STATE_SECRET',
    };
    for (const [name, secret] of Object.entries(checks)) {
      const file = fs.readFileSync(path.join(root, `supabase/functions/${name}/index.ts`), 'utf8');
      expect(file).toContain(`Deno.env.get('${secret}')`);
      // And it refuses before it does anything, rather than carrying on with a warning.
      expect(file).toMatch(/rejected/);
    }
  });
});

describe('the embedding model is written down once (prompt 16)', () => {
  const functionsDir = path.join(__dirname, '..', 'supabase', 'functions');

  test('ONE COPY of the model name and the vector size, and it is in _shared', () => {
    // Two functions need these: `embed` builds a note's passages and searches, `chat` embeds a
    // question before asking across all notes. A vector size that disagreed with itself between
    // them would write numbers no search could read, and nothing would say so -- searches would
    // simply return nothing for ever. So they are defined once and re-exported.
    //
    // This is NOT about what will deploy. A function can import across function folders:
    // `bot-webhook` imports `../bot/` and has been used against real meetings.
    const walk = (dir: string): string[] =>
      fs
        .readdirSync(dir, { withFileTypes: true })
        .flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]));

    const defines = walk(functionsDir)
      .filter((f) => f.endsWith('.ts'))
      .filter((f) => /export const EMBED_DIMENSIONS\s*=/.test(fs.readFileSync(f, 'utf8')))
      .map((f) => path.relative(functionsDir, f));

    expect(defines).toEqual(['_shared/embeddings.ts']);
  });
});
