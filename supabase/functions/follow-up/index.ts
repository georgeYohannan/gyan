// Supabase server function: the follow-up email for one note.
//
// Two jobs behind one door, the same shape `recap` uses for preview-and-send:
//   mode: 'draft'  -- ask Claude for an email. SENDS NOTHING.
//   mode: 'people' -- who on this account could receive it. SENDS NOTHING.
//   mode: 'send'   -- send the words the person has in front of them, to the ids they ticked.
//
// NOTHING HERE IS EVER CALLED BY GYAN ITSELF. There is no `auto` mode, no internal-caller door
// and no invocation from `summarize` -- which is what makes "never send an email without the
// person pressing Send" true of the system and not just of the screen. `summarize` invokes
// `recap` and `embed` when a note becomes Ready; a test reads its source and insists this
// function's name is not in it.
import Anthropic from 'npm:@anthropic-ai/sdk@1.10.0';
import { createClient } from 'npm:@supabase/supabase-js@2';

import { makeMailer } from '../_shared/mailer.ts';
import { fromHeader, SENDER } from '../_shared/sender.ts';
import { RATE_LIMIT_MESSAGE, RateLimited, UUID, corsFor, pickKey, underRateLimit } from '../_shared/guard.ts';
import { DRAFT_SCHEMA, FollowUpError, isTone, MESSAGES, messageForStatus, type Tone } from './claude.ts';
import { runDraft, runSend, type Ask, type Reply } from './pipeline.ts';
import {
  CLAUDE_EFFORT,
  CLAUDE_MAX_TOKENS,
  CLAUDE_MODEL,
  MAX_INPUT_TOKENS,
  MAX_RECIPIENTS,
  USD_PER_MTOK_IN,
  USD_PER_MTOK_OUT,
  USE_REFUSAL_FALLBACK,
} from './settings.ts';

declare const Deno: { env: { get(name: string): string | undefined }; serve(handler: (req: Request) => Response | Promise<Response>): void };

const APP_URL_FALLBACK = 'https://gyan.expo.app';

/** The languages Gyan offers, for naming one in the "Translated by AI" line. */
const LANGUAGE_NAMES: Record<string, string> = {
  en: 'English', es: 'Spanish', hi: 'Hindi', fr: 'French', de: 'German', pt: 'Portuguese',
  it: 'Italian', nl: 'Dutch', ja: 'Japanese', ko: 'Korean', zh: 'Chinese', ar: 'Arabic',
  ru: 'Russian', tr: 'Turkish', pl: 'Polish', sv: 'Swedish', ml: 'Malayalam', ta: 'Tamil',
  te: 'Telugu', kn: 'Kannada', mr: 'Marathi', bn: 'Bengali', gu: 'Gujarati', pa: 'Punjabi',
  ur: 'Urdu',
};

function languageName(code: string | null | undefined): string {
  const key = (code ?? 'en').toLowerCase().split('-')[0];
  return LANGUAGE_NAMES[key] ?? (code ?? 'English');
}

function requestFor(ask: Ask) {
  return {
    model: CLAUDE_MODEL,
    system: ask.system,
    messages: [{ role: 'user' as const, content: ask.user }],
  };
}

function toFollowUpError(e: unknown): Error {
  if (e instanceof Anthropic.APIError && typeof e.status === 'number') {
    // THE NUMBER ONLY, never the service's own wording: that can quote the request back, and
    // the request holds somebody's meeting. Read into a local first, which is what
    // __tests__/server-logging-test.ts insists on -- an error object handed to a log is one
    // refactor away from printing its message.
    const status = e.status;
    console.error('follow-up: the writing service refused with status', status);
    return new FollowUpError(messageForStatus(status));
  }
  if (e instanceof Anthropic.APIConnectionError) return new FollowUpError(MESSAGES.busy);
  return e instanceof Error ? e : new FollowUpError(MESSAGES.unknown);
}

function makeCaller(client: Anthropic) {
  return async function call(ask: Ask): Promise<Reply> {
    const base = {
      ...requestFor(ask),
      max_tokens: CLAUDE_MAX_TOKENS,
      output_config: { effort: CLAUDE_EFFORT, format: { type: 'json_schema' as const, schema: DRAFT_SCHEMA } },
    };
    try {
      const res = USE_REFUSAL_FALLBACK
        ? await client.beta.messages.create({ ...base, betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' })
        : await client.messages.create(base);
      const text = (res.content ?? [])
        .filter((block: { type: string }) => block.type === 'text')
        .map((block: { text: string }) => block.text)
        .join('');
      return {
        text,
        refused: res.stop_reason === 'refusal',
        tokensIn: (res.usage?.input_tokens ?? 0) + (res.usage?.cache_read_input_tokens ?? 0),
        tokensOut: res.usage?.output_tokens ?? 0,
      };
    } catch (e) {
      throw toFollowUpError(e);
    }
  };
}

function makeCounter(client: Anthropic) {
  return async function countTokens(ask: Ask): Promise<number> {
    try {
      const res = await client.messages.countTokens(requestFor(ask));
      return res.input_tokens ?? 0;
    } catch {
      return 0;
    }
  };
}

Deno.serve(async (req) => {
  const cors = corsFor(req);
  const reply = (body: Record<string, unknown>, status = 200): Response =>
    new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return reply({ error: 'method_not_allowed' }, 405);

  const url = Deno.env.get('SUPABASE_URL');
  const publicKey = pickKey('SUPABASE_ANON_KEY', 'SUPABASE_PUBLISHABLE_KEYS');
  const secretKey = pickKey('SUPABASE_SERVICE_ROLE_KEY', 'SUPABASE_SECRET_KEYS');
  const anthropicKey = Deno.env.get('ANTHROPIC_API_KEY');
  const smtpPassword = Deno.env.get('SMTP_PASSWORD');
  const appUrl = Deno.env.get('GYAN_APP_URL') ?? APP_URL_FALLBACK;
  const authHeader = req.headers.get('Authorization');
  if (!url || !publicKey || !secretKey) return reply({ error: 'server_not_set_up' }, 500);
  if (!authHeader) return reply({ error: 'not_signed_in' }, 401);

  let meetingId: string | undefined;
  let mode = 'draft';
  let tone: string | undefined;
  let recipientUserIds: unknown;
  let subject = '';
  let body = '';
  let translated = false;
  let language: string | undefined;
  try {
    const parsed = (await req.json()) ?? {};
    meetingId = parsed.meeting_id;
    if (typeof parsed.mode === 'string') mode = parsed.mode;
    tone = typeof parsed.tone === 'string' ? parsed.tone : undefined;
    recipientUserIds = parsed.recipient_user_ids;
    subject = typeof parsed.subject === 'string' ? parsed.subject : '';
    body = typeof parsed.body === 'string' ? parsed.body : '';
    translated = parsed.translated === true;
    language = typeof parsed.language === 'string' ? parsed.language : undefined;
  } catch {
    /* handled below */
  }
  if (!meetingId || !UUID.test(meetingId)) return reply({ error: 'bad_request' }, 400);
  if (mode !== 'draft' && mode !== 'send' && mode !== 'people') return reply({ error: 'bad_request' }, 400);

  const admin = createClient(url, secretKey, { auth: { persistSession: false } });

  // ONE DOOR ONLY: a signed-in person. There is deliberately no internal-caller branch here,
  // unlike every other function in Gyan -- nothing in Gyan may draft or send one of these.
  const asUser = createClient(url, publicKey, { global: { headers: { Authorization: authHeader } } });
  const { data: auth, error: authError } = await asUser.auth.getUser();
  if (authError || !auth.user) return reply({ error: 'not_signed_in' }, 401);
  const userId = auth.user.id;

  const { data: visible } = await asUser.from('meetings').select('id, account_id').eq('id', meetingId).maybeSingle();
  if (!visible) return reply({ error: 'not_allowed' }, 403);
  const accountId = (visible as { account_id?: string }).account_id ?? null;

  const { data: profile } = await asUser
    .from('profiles')
    .select('display_name, preferred_language')
    .eq('id', userId)
    .maybeSingle();
  const writer = (profile as { display_name?: string | null; preferred_language?: string | null } | null) ?? null;
  const fromName = (writer?.display_name ?? '').trim() || (auth.user.email ?? 'Somebody').split('@')[0];

  // Who could receive it. Nothing is drafted and nothing is sent.
  if (mode === 'people') {
    const { data: claim, error } = await admin
      .rpc('follow_up_recipients', { p_meeting_id: meetingId, p_user_id: userId })
      .single<{ recipients: unknown }>();
    if (error || !claim) return reply({ error: 'not_allowed' }, 403);
    return reply({ ok: true, recipients: claim.recipients ?? [] });
  }

  if (mode === 'draft') {
    if (!isTone(tone)) return reply({ error: 'bad_request' }, 400);
    try {
      await underRateLimit(admin, 'follow_up_draft', userId, accountId);
    } catch (e) {
      if (e instanceof RateLimited) return reply({ ok: false, message: RATE_LIMIT_MESSAGE }, 429);
      throw e;
    }
    if (!anthropicKey) return reply({ error: 'server_not_set_up', message: MESSAGES.notSetUp }, 500);

    const client = new Anthropic({ apiKey: anthropicKey });
    try {
      // In the FOREGROUND: the person is sitting looking at an empty box waiting for it.
      const draft = await runDraft({
        admin,
        meetingId,
        userId,
        tone: tone as Tone,
        maxInputTokens: MAX_INPUT_TOKENS,
        usdPerMtokIn: USD_PER_MTOK_IN,
        usdPerMtokOut: USD_PER_MTOK_OUT,
        call: makeCaller(client),
        countTokens: makeCounter(client),
      });
      return reply({
        ok: true,
        // The row's own id, so the app can ask for THIS draft's translation rather than
        // whichever of the account's drafts for this note happened to be saved first.
        id: draft.id,
        subject: draft.subject,
        body: draft.body,
        language: draft.language,
        tone,
      });
    } catch (e) {
      const message = e instanceof FollowUpError ? e.message : MESSAGES.unknown;
      return reply({ ok: false, message }, e instanceof FollowUpError ? 400 : 500);
    }
  }

  // mode === 'send'
  const ids = Array.isArray(recipientUserIds)
    ? recipientUserIds.filter((id): id is string => typeof id === 'string' && UUID.test(id)).slice(0, MAX_RECIPIENTS)
    : [];
  if (ids.length === 0) return reply({ ok: false, message: MESSAGES.nobodyPicked }, 400);
  if (body.trim() === '') return reply({ ok: false, message: MESSAGES.emptyBody }, 400);
  if (!smtpPassword) return reply({ error: 'server_not_set_up' }, 500);

  try {
    await underRateLimit(admin, 'follow_up_send', userId, accountId);
  } catch (e) {
    if (e instanceof RateLimited) return reply({ ok: false, message: RATE_LIMIT_MESSAGE }, 429);
    throw e;
  }

  const mailer = makeMailer(smtpPassword);
  try {
    const outcomes = await runSend({
      admin,
      meetingId,
      userId,
      recipientUserIds: ids,
      subject,
      body,
      language: language ?? 'en',
      languageName: languageName(language),
      translated,
      fromName,
      noteUrl: `${appUrl.replace(/\/+$/, '')}/note/${meetingId}`,
      maxRecipients: MAX_RECIPIENTS,
      send: async (message) => {
        await mailer.send({
          to: message.to,
          subject: message.subject,
          text: message.text,
          html: message.html,
        });
        // A mail server hands back no id, which is why email_log.provider_id is null for these.
        return '';
      },
    });
    const sent = outcomes.filter((one) => one.ok).length;
    return reply({ ok: true, outcomes, sent, failed: outcomes.length - sent, from: fromHeader(SENDER) });
  } catch (e) {
    const message = e instanceof FollowUpError ? e.message : MESSAGES.unknown;
    return reply({ ok: false, message }, e instanceof FollowUpError ? 400 : 500);
  } finally {
    await mailer.close();
  }
});
