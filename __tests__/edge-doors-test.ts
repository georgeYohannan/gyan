/** @jest-environment node */
/**
 * Talks to the real Supabase TEST project (never the live one), and proves that the edge
 * functions refuse the people they are supposed to refuse.
 *
 * `supabase-rls-test.ts` proves the DATABASE keeps one person out of another's rows. This proves
 * the same thing one layer up, at the functions: the six doors that answer with no Supabase login
 * reject a forged caller, and the doors that need our own secret key reject the public one. It is
 * the automated half of the by-hand check in docs/testing/prompt-23.md -- written as a test on
 * 2026-12-23 after a manual reconnaissance pass found every one of these shut, so that they stay
 * shut on the day somebody changes a guard.
 *
 * NOTHING HERE SENDS REAL DATA, and nothing here should ever succeed. Every token is made up and
 * every signature is wrong on purpose. A green run means every attempt was turned away.
 *
 * Needs the same .env.local as supabase-rls-test.ts (EXPO_PUBLIC_SUPABASE_URL, _KEY). Without
 * them these tests skip, unless GYAN_REQUIRE_LIVE_RLS=1, which turns a skip into a failure.
 */
import fs from 'fs';
import https from 'https';
import path from 'path';

const pool = new https.Agent({ keepAlive: true });
afterAll(() => pool.destroy());

const realFetch: typeof fetch = (input, init) =>
  new Promise((resolve, reject) => {
    const target = typeof input === 'string' ? input : input instanceof URL ? input.href : (input as Request).url;
    const headers: Record<string, string> = {};
    new Headers(init?.headers).forEach((value, name) => (headers[name] = value));
    const req = https.request(target, { agent: pool, method: init?.method ?? 'GET', headers }, (res) => {
      const chunks: Buffer[] = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const responseHeaders = new Headers();
        for (const [k, v] of Object.entries(res.headers)) if (v !== undefined) responseHeaders.set(k, String(v));
        const status = res.statusCode ?? 0;
        const noBody = status === 204 || status === 304;
        resolve(new Response(noBody ? null : Buffer.concat(chunks), { status, headers: responseHeaders }));
      });
    });
    req.on('error', reject);
    if (init?.body) req.write(init.body as string);
    req.end();
  });

function readEnv(): Record<string, string | undefined> {
  const values: Record<string, string | undefined> = { ...process.env };
  const file = path.join(__dirname, '..', '.env.local');
  if (fs.existsSync(file)) {
    for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
      if (m && values[m[1]] === undefined) values[m[1]] = m[2].replace(/^["']|["']$/g, '');
    }
  }
  return values;
}

const env = readEnv();
const url = env.EXPO_PUBLIC_SUPABASE_URL;
const key = env.EXPO_PUBLIC_SUPABASE_KEY;
const ready = !!(url && key);
const strict = process.env.GYAN_REQUIRE_LIVE_RLS === '1';

if (!ready) {
  const why = 'THE EDGE-DOOR CHECKS DID NOT RUN. Missing EXPO_PUBLIC_SUPABASE_URL or _KEY in .env.local.';
  if (strict) throw new Error(why);
  // eslint-disable-next-line no-console
  console.warn(`\n${'='.repeat(78)}\n${why}\n${'='.repeat(78)}\n`);
}
const maybe = ready ? describe : describe.skip;

const FN = `${(url ?? '').replace(/\/+$/, '')}/functions/v1`;
const REST = `${(url ?? '').replace(/\/+$/, '')}/rest/v1`;

async function post(fn: string, body: unknown, headers: Record<string, string> = {}) {
  return realFetch(`${FN}/${fn}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
    redirect: 'manual',
  });
}

maybe('the six doors that answer without a login turn away a forged caller', () => {
  test('bot-webhook refuses an event with no signature, and one with a wrong signature', async () => {
    const none = await post('bot-webhook', { event: 'bot.done', data: { bot: { id: 'fake' } } });
    expect(none.status).toBe(401);

    const wrong = await post(
      'bot-webhook',
      { event: 'bot.done', data: { bot: { id: 'fake' } } },
      {
        'svix-id': 'msg_fake',
        'svix-timestamp': String(Math.floor(Date.now() / 1000)),
        'svix-signature': 'v1,ZmFrZQ==',
      },
    );
    expect(wrong.status).toBe(401);
  });

  test('calendar-webhook refuses an unsigned event', async () => {
    const res = await post('calendar-webhook', { event: 'calendar.update', data: {} });
    expect(res.status).toBe(401);
  });

  test('calendar-oauth sends a forged state to "rejected" rather than trusting it', async () => {
    const res = await realFetch(`${FN}/calendar-oauth?code=fake&state=bm90LXJlYWw`, { redirect: 'manual' });
    expect(res.status).toBe(302);
    expect(res.headers.get('location') ?? '').toMatch(/calendar=rejected/);
  });

  test('channels-oauth sends a forged state to "rejected" rather than trusting it', async () => {
    const res = await realFetch(`${FN}/channels-oauth?code=fake&state=bm90LXJlYWw`, { redirect: 'manual' });
    expect(res.status).toBe(302);
    expect(res.headers.get('location') ?? '').toMatch(/channel=rejected/);
  });

  test('unsubscribe refuses a forged token, and does so without saying whose it is', async () => {
    const res = await post('unsubscribe', { token: 'not-a-real-token' });
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.ok).toBe(false);
    expect(body.error).toBe('bad_token');
  });

  test('share-view answers a random 64-hex token with not_found, not with somebody\'s note', async () => {
    const res = await post('share-view', { token: 'a'.repeat(64) });
    // It answers 200 with a refusal body on purpose: a share link is read by a stranger, and a
    // 404 would tell them whether a link EXISTS. The body must carry no note.
    const body = await res.json();
    expect(body.ok).toBe(false);
    expect(body.reason).toBe('not_found');
    expect(JSON.stringify(body)).not.toMatch(/transcript|summary|action_item/i);
  });
});

maybe('the doors that need a login refuse one with none', () => {
  const needLogin = ['export', 'team', 'channels', 'follow-up', 'reminders', 'retention', 'account', 'summarize', 'chat'];
  test.each(needLogin)('%s answers 401 with no authorization header', async (fn) => {
    const res = await post(fn, { action: 'list' });
    expect(res.status).toBe(401);
  });
});

maybe('the internal-only doors refuse the public key', () => {
  // `reminders` and `retention` run the two sweeps. They open only to our own secret key. The
  // publishable key is printed into every phone's bundle, so it is the one an attacker has --
  // and it must buy nothing. (The recon pass confirmed 403 with the publishable key as bearer.)
  test.each(['reminders', 'retention'])('%s refuses the publishable key as a bearer token', async (fn) => {
    const res = await post(fn, { kind: 'due_soon' }, { Authorization: `Bearer ${key}`, apikey: key! });
    expect(res.status).toBe(403);
    const body = await res.json();
    expect(body.error).toBe('not_allowed');
  });
});

maybe('the REST surface hands the public key nothing of anybody\'s', () => {
  // Every table that holds somebody's work must refuse the anon role outright -- a grant error,
  // not an empty list, so a missing RLS policy can never read as "no rows". `plans` is the one
  // table a signed-in person may read, and even it must refuse someone with only the anon key.
  const shut = ['meetings', 'profiles', 'accounts', 'integrations', 'audit_log', 'security_settings', 'plans'];
  test.each(shut)('select * from %s is refused for the anon role', async (table) => {
    const res = await realFetch(`${REST}/${table}?select=*&limit=2`, { headers: { apikey: key! } });
    expect(res.status).toBe(401);
    const body = await res.json();
    expect(body.code).toBe('42501');
    expect(body.message).toMatch(/permission denied/);
  });
});

// --- IDOR: a valid login, somebody else's note id ---------------------------------------------
// The classic one. Every function above derives the ACCOUNT from the caller's own token, but
// several also take a `meeting_id` in the body. The question a penetration test asks is whether
// passing another account's note id reaches that note. It must not: each function reads the note
// through the caller's own login, so row-level security hides it, and the function refuses.
//
// Proved live on 2026-12-23 with B (an outsider) against a real note of A's, read as A so no
// data is seeded. If A has no notes in the test project, the cross-account half cannot run and
// says so rather than passing quietly.
const idorReady = !!(url && key && env.TEST_USER_A_EMAIL && env.TEST_USER_A_PASSWORD && env.TEST_USER_B_EMAIL && env.TEST_USER_B_PASSWORD);
const maybeIdor = idorReady ? describe : describe.skip;

maybeIdor('a signed-in outsider cannot reach another account\'s note by its id', () => {
  let bToken = '';
  let aNote = '';
  let aAccount = '';

  async function token(email: string, password: string): Promise<string> {
    const res = await realFetch(`${(url ?? '').replace(/\/+$/, '')}/auth/v1/token?grant_type=password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: key! },
      body: JSON.stringify({ email, password }),
    });
    const body = await res.json();
    if (!body.access_token) throw new Error(`${email} could not log in: ${body.error_description ?? body.msg ?? res.status}`);
    return body.access_token;
  }

  async function asUser<T>(tok: string, pathAndQuery: string): Promise<T> {
    const res = await realFetch(`${REST}/${pathAndQuery}`, { headers: { apikey: key!, Authorization: `Bearer ${tok}` } });
    return (await res.json()) as T;
  }

  async function callAs(tok: string, fn: string, body: unknown) {
    const res = await post(fn, body, { Authorization: `Bearer ${tok}`, apikey: key! });
    let parsed: Record<string, unknown> | null = null;
    try { parsed = await res.json(); } catch { parsed = null; }
    return { status: res.status, body: parsed };
  }

  // THE POSITIVE CONTROL NEEDS A TEAMMATE OF A'S, and getting one has a history.
  //
  // The boundary must let a teammate through, or it is not a boundary, it is a wall. Only a
  // SECOND PERSON ON A'S ACCOUNT proves that: A reading A's own note would pass just as well
  // under a policy of "only the owner", which would break note sharing for every customer on a
  // team while this suite stayed green.
  //
  // It used to borrow TEST_USER_C. On 2027-01-02 the founder took C off the team while testing
  // -- the app doing exactly what it is for -- and this suite failed with a deep-equality diff
  // on a list of note ids, which reads like row-level security has broken. It had not. So the
  // suite now keeps a teammate of its OWN, and puts it back on the team itself when it finds it
  // missing, rather than depending on how the founder has arranged their real people.
  //
  // WHAT IT CANNOT DO, said plainly, because it shapes everything below: it cannot create that
  // login unaided. `/auth/v1/settings` on the test project reports `mailer_autoconfirm: false`,
  // so a sign-up returns a user with NO SESSION until somebody opens the confirmation email.
  // Confirming one without that click needs the service key, which is not in .env.local and
  // should not be. So the account is made once, by hand, and from then on this file keeps its
  // MEMBERSHIP right by itself -- which is the half that actually broke.
  //
  // Set-up, once, ever: sign up TEST_TEAMMATE_EMAIL with TEST_TEAMMATE_PASSWORD and open the
  // confirmation email. Until that is done it falls back to TEST_USER_C and says so, because a
  // control that works today must not be taken away to make room for a better one.
  const teammateEmail = env.TEST_TEAMMATE_EMAIL;
  const teammatePassword = env.TEST_TEAMMATE_PASSWORD ?? env.TEST_USER_C_PASSWORD;
  const cReady = !!(env.TEST_USER_C_EMAIL && env.TEST_USER_C_PASSWORD);
  let cToken = '';
  // Which login ended up being the teammate, and whether it is on A's account. Reported by a
  // test of its own, so a run is never a mystery about which control it used.
  let mateWho = '';
  let cOnATeam = false;
  let repaired = false;

  /** Is this login on A's account right now? Asked of the login itself, not of A's member list. */
  async function onATeam(tok: string): Promise<boolean> {
    if (!aAccount) return false;
    const plan = await asUser<{ account_id: string }[]>(tok, 'rpc/get_plan_and_usage');
    return plan[0]?.account_id === aAccount;
  }

  /**
   * Put the teammate back on A's account, through the real invite flow.
   *
   * Not by writing a row: `public.account_members` has a read policy and no insert policy, so
   * nothing but a `security definer` function can add one, and `claim_invite` is server-only.
   * The only door open to a test holding ordinary logins is the one a customer uses -- the team
   * edge function to invite, `accept_invite` to join -- which is the right door anyway, since a
   * repair that went round the feature would stop proving the feature works.
   *
   * THIS SENDS A REAL EMAIL, to the teammate address, and that is why it only runs when the
   * teammate is actually off the team. A normal run sends nothing. The token is read back from
   * `public.invites` as A rather than out of the inbox; A can see their own invites, and this
   * suite cannot read email.
   */
  async function putBackOnTheTeam(aToken: string, mateToken: string, email: string): Promise<boolean> {
    const invited = await post('team', { email }, { Authorization: `Bearer ${aToken}`, apikey: key! });
    if (!invited.ok) return false;
    const pending = await asUser<{ token: string }[]>(
      aToken,
      `invites?select=token&email=eq.${encodeURIComponent(email)}&status=eq.pending`,
    );
    const inviteToken = pending[0]?.token;
    if (!inviteToken) return false;
    const res = await realFetch(`${REST}/rpc/accept_invite`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: key!, Authorization: `Bearer ${mateToken}` },
      body: JSON.stringify({ p_token: inviteToken }),
    });
    return res.ok;
  }

  beforeAll(async () => {
    const aToken = await token(env.TEST_USER_A_EMAIL!, env.TEST_USER_A_PASSWORD!);
    bToken = await token(env.TEST_USER_B_EMAIL!, env.TEST_USER_B_PASSWORD!);
    const mine = await asUser<{ id: string; account_id: string }[]>(aToken, 'meetings?select=id,account_id&limit=1');
    aNote = mine[0]?.id ?? '';
    aAccount = mine[0]?.account_id ?? '';

    // 1. The suite's own teammate, if it has been made and confirmed. Signing in is how we find
    //    out: an unconfirmed account answers with no token, which is not a failure, just a "not
    //    set up yet".
    if (teammateEmail && teammatePassword) {
      try {
        cToken = await token(teammateEmail, teammatePassword);
        mateWho = teammateEmail;
      } catch {
        cToken = '';
      }
      if (cToken) {
        cOnATeam = await onATeam(cToken);
        // 2. On the team already: nothing to do, and no email sent. Off it: put it back.
        if (!cOnATeam) {
          repaired = await putBackOnTheTeam(aToken, cToken, teammateEmail);
          cOnATeam = repaired && (await onATeam(cToken));
        }
      }
    }

    // 3. No teammate of our own yet. Borrow TEST_USER_C exactly as this file used to, so the
    //    control that works today is not taken away to make room for a better one.
    if (!cOnATeam && cReady) {
      cToken = await token(env.TEST_USER_C_EMAIL!, env.TEST_USER_C_PASSWORD!);
      mateWho = env.TEST_USER_C_EMAIL!;
      cOnATeam = await onATeam(cToken);
    }
  });

  test('A has at least one note to aim at (otherwise this proves nothing)', () => {
    if (!aNote) throw new Error('A has no notes in the test project — make one, then re-run, so the IDOR check has a target.');
    expect(aNote).toMatch(/^[0-9a-f-]{36}$/);
  });

  test('there is a teammate of A\'s to read with, and the run says which login it is', () => {
    // One red line with the whole story in it, rather than a deep-equality diff on note ids.
    if (!cOnATeam) {
      throw new Error(
        'No teammate of TEST_USER_A is available, so the positive control cannot run and this '
        + 'suite can only prove refusals. This is a test-project setup problem, NOT a fault in '
        + 'Gyan. Either set TEST_TEAMMATE_EMAIL and TEST_TEAMMATE_PASSWORD in .env.local, sign '
        + 'that address up once and open its confirmation email (a sign-up cannot confirm '
        + 'itself: mailer_autoconfirm is off and confirming needs the service key) -- after '
        + 'which this file puts it back on the team by itself whenever it drifts off -- or put '
        + 'TEST_USER_C back on A\'s account by hand.',
      );
    }
    // Printed rather than asserted: which login is standing in is information, not a rule.
    console.log(`  the teammate for this run is ${mateWho}${repaired ? ' (put back on the team by this run)' : ''}`);
    expect(cOnATeam).toBe(true);
  });

  test('a MEMBER of the account CAN see that same note — the cut goes the right way', async () => {
    // Skipped rather than failed when there is no teammate: the test above is the one that
    // reports that, and two red lines for one cause is how people start ignoring red lines.
    if (!cOnATeam) return;
    // The free half of the positive control: C reads A's note row under C's own login, and RLS
    // lets it through because C is on the account. (B, the outsider, gets an empty list for the
    // same query, which the supabase-rls suite asserts.) The paid half -- C calling `chat` about
    // this note and getting 200, not 403 -- was confirmed live on 2026-12-23 but is not re-run
    // each time, to avoid spending on a Claude call to prove what this read already shows.
    const seen = await asUser<{ id: string }[]>(cToken, `meetings?select=id&id=eq.${aNote}`);
    expect(seen).toEqual([{ id: aNote }]);
  });

  test('chat refuses A\'s note id with not_allowed, and returns no content', async () => {
    const r = await callAs(bToken, 'chat', { meeting_id: aNote, question: 'What was decided?' });
    expect(r.status).toBe(403);
    expect(JSON.stringify(r.body)).not.toMatch(/transcript|action_item|overview|summary_text/i);
  });

  test.each(['follow-up', 'mind-map', 'summarize'])('%s does not act on A\'s note for an outsider', async (fn) => {
    const r = await callAs(bToken, fn, { meetingId: aNote, meeting_id: aNote });
    expect(r.status).toBeGreaterThanOrEqual(400);
    expect(JSON.stringify(r.body)).not.toMatch(/transcript|action_item|overview|summary_text/i);
  });

  test('channels will not post A\'s note on an outsider\'s say-so', async () => {
    const r = await callAs(bToken, 'channels', { action: 'post', meeting_id: aNote });
    expect(r.status).toBeGreaterThanOrEqual(400);
  });

  test('export ignores an injected note id: it either exports only the caller, or is rate-limited', async () => {
    // Export takes no note id -- it exports the CALLER. Passing A's id changes nothing. Two safe
    // answers, and this asserts whichever comes back:
    //   200 -- the export is of B's own account: it lands in a folder that is not A's, and the
    //          file holds no trace of A. That is the proof there is no leak.
    //   429 -- export is rate-limited (its cost cap). Also a refusal, also no A data. Accepted,
    //          because a durable test cannot assume a daily allowance is unspent.
    const r = await callAs(bToken, 'export', { meeting_id: aNote });
    expect([200, 429]).toContain(r.status);
    if (r.status !== 200) return;

    const signed = (r.body as { url?: string } | null)?.url ?? '';
    expect(signed).toContain('/account-exports/');
    expect(signed).not.toContain(aAccount);

    const file = await realFetch(signed);
    const text = await file.text();
    expect(file.status).toBe(200);
    expect(text).not.toContain(aAccount);
    expect(text).not.toContain(aNote);
    // Building a whole account export and downloading it is slower than Jest's 5s default.
  }, 30000);
});
