// The slow halves of the follow-up function: asking Claude for a draft, and sending one.
//
// TWO SEPARATE FUNCTIONS, deliberately. Drafting never sends anything and sending never writes
// anything new. There is no flag that turns one into the other, so there is no flag to get
// wrong -- which is the whole of "never send an email without the person pressing Send",
// expressed as code rather than as a comment.

import {
  buildSystem,
  buildUser,
  costFor,
  FollowUpError,
  FollowUpShapeError,
  MESSAGES,
  parseDraft,
  type Draft,
  type Tone,
} from './claude.ts';
import { messageForSendError, renderFollowUp } from './email.ts';

export type Ask = { system: string; user: string };
export type Reply = { text: string; refused: boolean; tokensIn: number; tokensOut: number };
export type CallClaude = (ask: Ask) => Promise<Reply>;
export type CountTokens = (ask: Ask) => Promise<number>;

/** The small part of the Supabase admin client this file uses. */
export type AdminLike = {
  rpc(
    name: string,
    args: Record<string, unknown>,
  ): PromiseLike<{ data: unknown; error: { message: string } | null }> & {
    single<T>(): PromiseLike<{ data: T | null; error: { message: string } | null }>;
  };
};

export type Person = {
  user_id: string;
  email: string;
  name: string;
  role: string;
  language: string;
};

export type Claim = {
  account_id: string;
  note_title: string | null;
  note_date: string;
  summary_language: string;
  overview: string | null;
  sections: unknown;
  action_items: unknown;
  speakers: unknown;
  writer_name: string;
  writer_language: string;
};

/** Reads the sections jsonb into the shape the prompt wants. */
function readSections(value: unknown): { heading: string; items: string[] }[] {
  if (!Array.isArray(value)) return [];
  const out: { heading: string; items: string[] }[] = [];
  for (const raw of value) {
    if (typeof raw !== 'object' || raw === null) continue;
    const row = raw as Record<string, unknown>;
    const heading = typeof row.heading === 'string' ? row.heading.trim() : '';
    if (heading === '') continue;
    const items = Array.isArray(row.items)
      ? row.items.filter((x): x is string => typeof x === 'string' && x.trim() !== '').map((x) => x.trim())
      : [];
    out.push({ heading, items });
  }
  return out;
}

function readActionItems(value: unknown): { text: string; owner: string | null; due: string | null }[] {
  if (!Array.isArray(value)) return [];
  const out: { text: string; owner: string | null; due: string | null }[] = [];
  for (const raw of value) {
    if (typeof raw !== 'object' || raw === null) continue;
    const row = raw as Record<string, unknown>;
    if (typeof row.text !== 'string' || row.text.trim() === '') continue;
    out.push({
      text: row.text.trim(),
      owner: typeof row.owner === 'string' && row.owner.trim() !== '' ? row.owner.trim() : null,
      due: typeof row.due === 'string' && row.due.trim() !== '' ? row.due.trim() : null,
    });
  }
  return out;
}

/** label -> real name, so the draft says "Priya" and not "Speaker 1". */
function readSpeakers(value: unknown): Record<string, string> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return {};
  const out: Record<string, string> = {};
  for (const [label, name] of Object.entries(value as Record<string, unknown>)) {
    if (typeof name === 'string' && name.trim() !== '') out[label] = name.trim();
  }
  return out;
}

/**
 * Puts real names into words that were written before anybody was named.
 *
 * The same rule as `withNames` in src/lib/speaker-names.ts, and deliberately not `\b`: that
 * needs a letter or a digit on one side, so a label that ends in punctuation would never match.
 * The prefix is captured and put back rather than looked behind.
 */
function withNames(text: string, names: Record<string, string>): string {
  const labels = Object.keys(names);
  if (labels.length === 0 || text === '') return text;
  let out = text;
  for (const label of labels.sort((a, b) => b.length - a.length)) {
    const safe = label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const name = names[label];
    out = out.replace(
      new RegExp(`(^|[^A-Za-z0-9])${safe}(?![A-Za-z0-9])`, 'g'),
      (_match: string, before: string) => `${before}${name}`,
    );
  }
  return out;
}

export type DraftOptions = {
  admin: AdminLike;
  meetingId: string;
  userId: string;
  tone: Tone;
  maxInputTokens: number;
  usdPerMtokIn: number;
  usdPerMtokOut: number;
  call: CallClaude;
  countTokens?: CountTokens;
};

/** Asks Claude for a draft, checks it, saves it. Returns what to show the person. */
export async function runDraft(o: DraftOptions): Promise<Draft & { language: string; id: string }> {
  const { data: claim, error: claimError } = await o.admin
    .rpc('claim_follow_up_draft', { p_meeting_id: o.meetingId, p_user_id: o.userId, p_tone: o.tone })
    .single<Claim>();
  if (claimError || !claim) {
    const m = claimError?.message ?? '';
    if (m.includes('no_summary')) throw new FollowUpError(MESSAGES.noSummary);
    if (m.includes('wrong_status')) throw new FollowUpError(MESSAGES.notReady);
    throw new FollowUpError(MESSAGES.unknown);
  }

  const names = readSpeakers(claim.speakers);
  const sections = readSections(claim.sections).map((one) => ({
    heading: one.heading,
    items: one.items.map((item) => withNames(item, names)),
  }));
  const actionItems = readActionItems(claim.action_items).map((item) => ({
    text: withNames(item.text, names),
    owner: item.owner ? withNames(item.owner, names) : null,
    due: item.due,
  }));

  const ask: Ask = {
    // Written in the language the PERSON SENDING IT reads, not the language the meeting was in.
    // They are the one who has to read it over before they send it.
    system: buildSystem(claim.writer_language, o.tone, claim.writer_name),
    user: buildUser({
      title: claim.note_title ?? 'Untitled note',
      date: claim.note_date,
      overview: withNames(claim.overview ?? '', names),
      sections,
      actionItems,
    }),
  };

  if (o.countTokens) {
    const tokens = await o.countTokens(ask);
    if (tokens > o.maxInputTokens) throw new FollowUpError(MESSAGES.tooLong);
  }

  // Two tries, exactly as the summary does, and both are paid for.
  let tokensIn = 0;
  let tokensOut = 0;
  let draft: Draft | undefined;
  let lastShapeProblem: FollowUpShapeError | undefined;
  for (let attempt = 1; attempt <= 2 && !draft; attempt += 1) {
    const reply = await o.call(ask);
    tokensIn += reply.tokensIn;
    tokensOut += reply.tokensOut;
    if (reply.refused) throw new FollowUpError(MESSAGES.declined);
    try {
      draft = parseDraft(reply.text);
    } catch (e) {
      if (!(e instanceof FollowUpShapeError)) throw e;
      lastShapeProblem = e;
    }
  }
  if (!draft) {
    console.error('follow-up shape problem for', o.meetingId, lastShapeProblem?.message ?? 'unknown');
    throw new FollowUpError(MESSAGES.badShape);
  }

  const { data: savedId, error: saveError } = await o.admin.rpc('finish_follow_up_draft', {
    p_meeting_id: o.meetingId,
    p_user_id: o.userId,
    p_tone: o.tone,
    p_subject: draft.subject,
    p_body: draft.body,
    p_language: claim.writer_language,
    p_tokens: tokensIn + tokensOut,
    p_cost: costFor(tokensIn, tokensOut, o.usdPerMtokIn, o.usdPerMtokOut),
  });
  if (saveError) throw new FollowUpError(MESSAGES.unknown);

  // The row's own id, so the app can ask for THIS draft's translation. A draft is one per
  // person, so (meeting, kind, language) alone would not name one row.
  return { ...draft, language: claim.writer_language, id: typeof savedId === 'string' ? savedId : '' };
}

export type SendOptions = {
  admin: AdminLike;
  meetingId: string;
  userId: string;
  /** User ids, never addresses. An id that is not on the account simply is not in the list. */
  recipientUserIds: string[];
  subject: string;
  body: string;
  language: string;
  languageName: string;
  translated: boolean;
  fromName: string;
  noteUrl: string;
  maxRecipients: number;
  send: (message: { to: string; subject: string; text: string; html: string }) => Promise<string>;
};

export type SendOutcome = { email: string; name: string; ok: boolean; problem?: string };

/**
 * Sends one follow-up to the people whose ids were handed in.
 *
 * ONLY SOMEBODY ON THE SAME ACCOUNT CAN BE SENT ONE, and that is not this function being
 * careful -- `follow_up_recipients` is the only thing that can turn an id into an address, it
 * reads the login table for members of this account alone, and an id that is not in what it
 * hands back is dropped here with nothing to send to.
 */
export async function runSend(o: SendOptions): Promise<SendOutcome[]> {
  if (o.body.trim() === '') throw new FollowUpError(MESSAGES.emptyBody);
  if (o.recipientUserIds.length === 0) throw new FollowUpError(MESSAGES.nobodyPicked);

  const { data: claim, error } = await o.admin
    .rpc('follow_up_recipients', { p_meeting_id: o.meetingId, p_user_id: o.userId })
    .single<{ account_id: string; note_title: string | null; recipients: Person[] }>();
  if (error || !claim) throw new FollowUpError(MESSAGES.unknown);

  const wanted = new Set(o.recipientUserIds);
  const seen = new Set<string>();
  const people: Person[] = [];
  for (const person of claim.recipients ?? []) {
    if (!wanted.has(person.user_id)) continue;
    const key = person.email.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    people.push(person);
    if (people.length >= o.maxRecipients) break;
  }
  if (people.length === 0) throw new FollowUpError(MESSAGES.nobodyPicked);

  const rendered = renderFollowUp({
    subject: o.subject,
    body: o.body,
    fromName: o.fromName,
    noteUrl: o.noteUrl,
    language: o.language,
    languageName: o.languageName,
    translated: o.translated,
  });

  const outcomes: SendOutcome[] = [];
  for (const person of people) {
    let ok = false;
    let problem: string | undefined;
    let providerId: string | null = null;
    try {
      const id = await o.send({
        to: person.email,
        subject: rendered.subject,
        text: rendered.text,
        html: rendered.html,
      });
      providerId = id === '' ? null : id;
      ok = true;
    } catch (e) {
      // One address failing must never stop the rest. Written down either way.
      problem = messageForSendError(e instanceof Error ? e.message : String(e));
    }

    // Logged INSIDE the loop and inside the try/catch, so a failure is written down too.
    try {
      await o.admin.rpc('log_follow_up_email', {
        p_account_id: claim.account_id,
        p_meeting_id: o.meetingId,
        p_recipient_user_id: person.user_id,
        p_recipient_email: person.email,
        p_language: o.language,
        p_translated: o.translated,
        p_result: ok ? 'sent' : 'failed',
        p_provider_id: providerId,
        p_error_message: problem ?? null,
        p_sent_by: o.userId,
      });
    } catch {
      // A record that could not be written must not lose an email that really went.
      console.error('follow-up: could not write the email record for', o.meetingId);
    }

    outcomes.push({ email: person.email, name: person.name, ok, problem });
  }

  return outcomes;
}
