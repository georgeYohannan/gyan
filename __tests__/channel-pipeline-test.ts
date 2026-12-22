/**
 * Posting into a channel, with a fake database and a FAKE Slack and Microsoft.
 *
 * THE MOST IMPORTANT TEST IN THIS FILE IS THE ONE THAT COUNTS WHAT DID NOT HAPPEN. "Nothing is
 * posted without somebody pressing Post" is a promise about absence, and the only way to check
 * one is to run everything else and then count the posts. Previewing, listing, refusing -- all
 * of it -- and then: zero requests left this machine.
 *
 * The second is that the preview and the post are the SAME message. They come from one builder
 * on purpose; this proves it, because the day they stop matching is the day somebody approves
 * one thing and a different thing lands in a room full of people.
 */
import {
  refusalFor,
  runPost,
  runPreview,
  storeConnection,
  type AdminLike,
  type Options,
} from '../supabase/functions/channels/pipeline';
import { ChannelError, payloadFor } from '../supabase/functions/_shared/channels/index';
import { KEY_BYTES, keyFrom, seal } from '../supabase/functions/_shared/channels/crypto';

const APP = 'https://gyan.expo.app';
const NOTE = '11111111-2222-4333-8444-555555555555';
const ACCOUNT = 'aaaaaaaa-2222-4333-8444-555555555555';
const PERSON = 'bbbbbbbb-2222-4333-8444-555555555555';
const SLACK_HOOK = 'https://hooks.slack.com/services/T0/B0/abcdef';
const TEAMS_HOOK = 'https://prod-12.westus.logic.azure.com/workflows/abc/triggers/manual/paths/invoke?sig=xyz';
const HOOK_FOR = { slack: SLACK_HOOK, teams: TEAMS_HOOK } as const;

const CHANNEL_KEY = Buffer.from(new Uint8Array(KEY_BYTES).fill(7)).toString('base64');

type Call = { name: string; args: Record<string, unknown> };
type Sent = { url: string; body: unknown };

// The sealed address has to MATCH THE KIND. Sealing a Slack URL and calling it a Teams channel
// is refused by the code, correctly -- which is how this fixture was wrong the first time.
async function claimRow(over: Record<string, unknown> = {}, kind: 'slack' | 'teams' = 'slack') {
  const sealed = await seal(HOOK_FOR[kind], await keyFrom(CHANNEL_KEY));
  return {
    account_id: ACCOUNT,
    note_title: 'Weekly team call',
    note_date: '2027-01-05T10:00:00Z',
    duration_seconds: 2880,
    summary_language: 'en',
    overview: 'We agreed to hold the Acme pricing until legal clears the terms.',
    sections: [],
    action_items: [{ text: 'Send the pricing deck', owner: 'Sam Carter', due: 'by Friday' }],
    posting_to: '#general',
    webhook_cipher: sealed.cipher,
    webhook_iv: sealed.iv,
    summaries_allowed: true,
    ...over,
  };
}

function fake(options: { claim?: unknown; claimError?: string; respondWith?: number } = {}) {
  const calls: Call[] = [];
  const sent: Sent[] = [];

  const admin: AdminLike = {
    rpc(name: string, args: Record<string, unknown>) {
      calls.push({ name, args });
      if (name === 'claim_channel_post') {
        if (options.claimError) {
          return Promise.resolve({ data: null, error: { message: options.claimError } });
        }
        return Promise.resolve({ data: [options.claim], error: null });
      }
      return Promise.resolve({ data: null, error: null });
    },
  };

  const fetcher = async (url: string, init?: RequestInit): Promise<Response> => {
    sent.push({ url, body: JSON.parse(String(init?.body ?? '{}')) });
    const status = options.respondWith ?? 200;
    return new Response(status === 200 ? 'ok' : 'no', { status });
  };

  const opts: Options = { admin, appUrl: APP, secretKey: CHANNEL_KEY, fetcher };
  return { opts, calls, sent };
}

describe('nothing is posted without somebody pressing Post', () => {
  test('a preview sends NOTHING anywhere, and does not even unwrap the webhook', async () => {
    const { opts, calls, sent } = fake({ claim: await claimRow() });
    const preview = await runPreview(opts, NOTE, PERSON, 'slack');

    expect(preview.postingTo).toBe('#general');
    expect(preview.post.title).toBe('Weekly team call');

    // THE COUNT THAT MATTERS.
    expect(sent).toHaveLength(0);

    // And nothing was written down either -- a preview is not an event.
    expect(calls.map((c) => c.name)).toEqual(['claim_channel_post']);
  });

  test('previewing many times still sends nothing', async () => {
    const { opts, sent } = fake({ claim: await claimRow({}, 'teams') });
    for (let i = 0; i < 5; i++) await runPreview(opts, NOTE, PERSON, 'teams');
    expect(sent).toHaveLength(0);
  });

  test('a refused claim sends nothing and writes nothing', async () => {
    const { opts, calls, sent } = fake({ claimError: 'not_connected' });
    await expect(runPost(opts, NOTE, PERSON, 'slack', false)).rejects.toThrow(ChannelError);
    expect(sent).toHaveLength(0);
    expect(calls.filter((c) => c.name === 'log_channel_post')).toHaveLength(0);
  });
});

describe('the preview is the message', () => {
  test.each(['slack', 'teams'] as const)(
    'what %s is sent is built from the same call the preview showed',
    async (kind) => {
      const claim = await claimRow({}, kind);
      const previewSide = fake({ claim });
      const postSide = fake({ claim });

      const preview = await runPreview(previewSide.opts, NOTE, PERSON, kind);
      await runPost(postSide.opts, NOTE, PERSON, kind, false);

      // Rebuild what the preview WOULD have become, and compare against what really went.
      expect(postSide.sent[0].body).toEqual(payloadFor(kind, preview.post));
    },
  );
});

describe('posting for real', () => {
  test('it goes to the stored address, decrypted, and is written down afterwards', async () => {
    const { opts, calls, sent } = fake({ claim: await claimRow() });
    const done = await runPost(opts, NOTE, PERSON, 'slack', false);

    expect(sent).toHaveLength(1);
    expect(sent[0].url).toBe(SLACK_HOOK);
    expect(done.postingTo).toBe('#general');

    const logged = calls.find((c) => c.name === 'log_channel_post');
    expect(logged?.args).toMatchObject({
      p_account_id: ACCOUNT,
      p_user_id: PERSON,
      p_kind: 'slack',
      p_auto: false,
      p_held_back: false,
    });
  });

  test('it is written down AFTER the post, never before', async () => {
    // A log line saying a post happened when it did not is worse than no log at all, because it
    // is the thing somebody checks when they are confused.
    const { opts, calls } = fake({ claim: await claimRow(), respondWith: 500 });
    await expect(runPost(opts, NOTE, PERSON, 'slack', false)).rejects.toThrow(ChannelError);
    expect(calls.filter((c) => c.name === 'log_channel_post')).toHaveLength(0);
  });

  test('a channel that is gone says so, and does not say "try again"', async () => {
    const { opts } = fake({ claim: await claimRow(), respondWith: 404 });
    await expect(runPost(opts, NOTE, PERSON, 'slack', false)).rejects.toThrow(/Connect it again/);
  });

  test('a stored address that is no longer on the right host is refused, not posted to', async () => {
    // A row in a database is not a promise about what is in it. If the cipher ever decrypted to
    // somewhere else, the request must not be made at all.
    const sealed = await seal('https://evil.example/hook', await keyFrom(CHANNEL_KEY));
    const { opts, sent } = fake({
      claim: await claimRow({ webhook_cipher: sealed.cipher, webhook_iv: sealed.iv }),
    });
    await expect(runPost(opts, NOTE, PERSON, 'slack', false)).rejects.toThrow(ChannelError);
    expect(sent).toHaveLength(0);
  });

  test('the privacy setting shortens what is posted AND is written down', async () => {
    const { opts, calls, sent } = fake({ claim: await claimRow({ summaries_allowed: false }) });
    const done = await runPost(opts, NOTE, PERSON, 'slack', false);

    expect(done.heldBack).toBe(true);
    expect(JSON.stringify(sent[0].body)).not.toContain('Acme pricing');
    expect(calls.find((c) => c.name === 'log_channel_post')?.args.p_held_back).toBe(true);
  });
});

describe('the automatic post', () => {
  test('it is marked as automatic, with no person behind it', async () => {
    const { opts, calls } = fake({ claim: await claimRow() });
    await runPost(opts, NOTE, null, 'slack', true);
    expect(calls.find((c) => c.name === 'log_channel_post')?.args).toMatchObject({
      p_user_id: null,
      p_auto: true,
    });
  });

  test('`auto` goes straight to the database, which is what decides whether it is allowed', async () => {
    // The switch is checked in claim_channel_post, in SQL. A guard in a TypeScript file is a
    // habit; a guard in SQL is a rule. This proves the flag really reaches the rule.
    const { opts, calls } = fake({ claim: await claimRow({}, 'teams') });
    await runPost(opts, NOTE, null, 'teams', true);
    expect(calls[0].args).toMatchObject({ p_auto: true, p_user_id: null, p_kind: 'teams' });
  });

  test('the database refusing an automatic post stops it dead', async () => {
    const { opts, sent } = fake({ claimError: 'auto_post_off' });
    await expect(runPost(opts, NOTE, null, 'slack', true)).rejects.toThrow(/switched off/);
    expect(sent).toHaveLength(0);
  });
});

describe('storing a connection', () => {
  test('the address is encrypted before it is handed to the database', async () => {
    const { opts, calls } = fake();
    await storeConnection(opts, ACCOUNT, PERSON, 'slack', '#general', SLACK_HOOK);

    const saved = calls.find((c) => c.name === 'save_channel_connection');
    const asText = JSON.stringify(saved?.args);
    expect(asText).not.toContain('hooks.slack.com');
    expect(asText).not.toContain('abcdef');
    expect(saved?.args.p_cipher).toEqual(expect.any(String));
    expect(saved?.args.p_iv).toEqual(expect.any(String));
  });

  test('a database refusal comes back as a sentence, not as a Postgres message', async () => {
    const admin: AdminLike = {
      rpc: () => Promise.resolve({ data: null, error: { message: 'new row violates not_owner' } }),
    };
    await expect(
      storeConnection({ admin, appUrl: APP, secretKey: CHANNEL_KEY }, ACCOUNT, PERSON, 'slack', '#x', SLACK_HOOK),
    ).rejects.toThrow('Only the account owner can change this.');
  });
});

describe('turning a database refusal into words', () => {
  test.each([
    ['not_connected', 409, /not connected/],
    ['auto_post_off', 409, /switched off/],
    ['not_ready', 409, /not finished yet/],
    ['no_summary', 409, /no summary/],
    ['not_owner', 403, /account owner/],
  ])('%s becomes a sentence and status %i', (code, status, wording) => {
    const out = refusalFor(`error: ${code} raised`);
    expect(out.status).toBe(status);
    expect(out.message).toMatch(wording);
  });

  test('anything unrecognised is a plain failure, never a raw Postgres message', () => {
    const out = refusalFor('syntax error at or near "selct"');
    expect(out.message).not.toContain('syntax');
    expect(out.status).toBe(500);
  });
});
