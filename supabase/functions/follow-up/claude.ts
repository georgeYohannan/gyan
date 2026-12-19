// Pure helpers for a follow-up email draft: the prompt, the strict shape, the checks, the cost.
// No Deno-only code here, so Jest can test this file without ever calling Claude.

import { fence, untrustedRules } from '../_shared/untrusted.ts';

/** The three tones somebody can ask for. Anything else is refused before Claude is called. */
export const TONES = ['formal', 'friendly', 'brief'] as const;
export type Tone = (typeof TONES)[number];

export function isTone(value: unknown): value is Tone {
  return typeof value === 'string' && (TONES as readonly string[]).includes(value);
}

/** What each tone asks for, in words the model can act on rather than an adjective. */
const TONE_RULES: Record<Tone, string> = {
  formal:
    'Write it formally. Full sentences, no contractions, no exclamation marks. Open with "Dear" and the name when you have one, and sign off with "Kind regards".',
  friendly:
    'Write it warmly and plainly, the way a colleague would. Contractions are fine. Open with "Hi" and the name when you have one.',
  brief:
    'Write it as short as it can be and still be clear. No pleasantries beyond one opening line. Prefer a short list to a paragraph.',
};

export type Draft = { subject: string; body: string };

export class FollowUpError extends Error {}
export class FollowUpShapeError extends Error {}

export const MESSAGES = {
  notSetUp: 'Gyan cannot write follow-up emails yet, because it has not been set up to. Please tell the Gyan team.',
  noSummary: 'This note has no summary yet, so there is nothing to write a follow-up from.',
  notReady: 'Please wait until this note is finished before drafting a follow-up.',
  badShape: 'Gyan could not write a follow-up for this note. Please try again.',
  declined: 'Gyan could not write a follow-up for this note. Please try again.',
  service: 'Gyan could not reach its writing service right now. Please try again in a little while.',
  busy: 'The writing service is busy. Please try again in a minute.',
  tooLong: 'This note is too long to write a follow-up from in one go.',
  unknown: 'Something went wrong while writing the follow-up.',
  noDraft: 'There is no draft to send yet. Please draft one first.',
  nobodyPicked: 'Please choose at least one person to send this to.',
  emptyBody: 'The email is empty. Please write something before sending it.',
} as const;

export function messageForStatus(status: number): string {
  if (status === 401 || status === 402 || status === 403) return MESSAGES.service;
  if (status === 408 || status === 429 || status === 504 || status >= 500) return MESSAGES.busy;
  if (status === 400 || status === 413 || status === 422) return MESSAGES.tooLong;
  return MESSAGES.unknown;
}

/** The strict shape Claude must answer in. */
export const DRAFT_SCHEMA = {
  type: 'object',
  properties: {
    subject: { type: 'string' },
    body: { type: 'string' },
  },
  required: ['subject', 'body'],
  additionalProperties: false,
} as const;

/**
 * The SYSTEM half.
 *
 * The one rule that matters most is the third: an email is sent to people who were in the room,
 * and a follow-up that invents a commitment somebody never made is worse than no follow-up.
 */
export function buildSystem(language: string, tone: Tone, writerName: string): string {
  const signature = writerName.trim() !== '' ? `Sign it from ${writerName.trim()}.` : 'Do not invent a name to sign it from.';
  return `You write the follow-up email somebody sends after a meeting.
Write all text in ${language}.
${TONE_RULES[tone]}
${signature}

${untrustedRules('NOTE', "summary and to-do list")}

Return JSON only, in this shape:
{
  "subject": "a short subject line",
  "body": "the whole email, as plain text with line breaks"
}

RULES
- Use ONLY what is in the note below. Never add a fact, a date, a price or a promise.
- Never invent who agreed to do something. If the note does not say who owns a to-do, write it without a name.
- Put the to-dos in the email as a short list, each with its owner and its date when the note gives them.
- No subject line longer than ten words.
- Plain text only. No HTML, no Markdown headings, no asterisks for emphasis.
- Do not write a placeholder like [Name] or [date]. If you do not know something, leave it out.
- End with one line inviting corrections.`;
}

/** The USER half. The note's own words, fenced, because the note is a recording of strangers. */
export function buildUser(note: {
  title: string;
  date: string;
  overview: string;
  sections: { heading: string; items: string[] }[];
  actionItems: { text: string; owner: string | null; due: string | null }[];
}): string {
  const lines: string[] = [`Meeting: ${flatten(note.title, 120) || 'Untitled note'}`, `Date: ${flatten(note.date, 40)}`];
  if (note.overview.trim() !== '') lines.push('', note.overview.trim());
  for (const section of note.sections) {
    if (section.items.length === 0) continue;
    lines.push('', `${flatten(section.heading, 60)}:`);
    for (const item of section.items) lines.push(`- ${item}`);
  }
  if (note.actionItems.length > 0) {
    lines.push('', 'To-dos:');
    for (const item of note.actionItems) {
      const tail = [item.owner, item.due].filter((x): x is string => !!x && x.trim() !== '');
      lines.push(`- ${item.text}${tail.length > 0 ? ` (${tail.join(', ')})` : ''}`);
    }
  }
  return fence('NOTE', lines.join('\n')).block;
}

/** Flattens one line of somebody's own words, the way safeTitle does for a note title. */
function flatten(raw: string, max: number): string {
  return (raw ?? '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim()
    .slice(0, max);
}

/** Reads Claude's answer and checks it. Throws FollowUpShapeError so the pipeline retries once. */
export function parseDraft(text: string): Draft {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new FollowUpShapeError('not_json');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new FollowUpShapeError('not_an_object');
  const data = raw as Record<string, unknown>;
  if (typeof data.subject !== 'string' || data.subject.trim() === '') throw new FollowUpShapeError('subject');
  if (typeof data.body !== 'string' || data.body.trim() === '') throw new FollowUpShapeError('body');
  return {
    // A subject line is one line. A newline in it would split the email's headers in two, which
    // is a real thing and not a tidiness rule -- the mailer escapes it as well.
    subject: flatten(data.subject, 200),
    body: data.body.trim().slice(0, 8000),
  };
}

/** What this draft cost, from the token counts and the rates in settings.ts. */
export function costFor(tokensIn: number, tokensOut: number, usdPerMtokIn: number, usdPerMtokOut: number): number {
  const dollars = (tokensIn / 1_000_000) * usdPerMtokIn + (tokensOut / 1_000_000) * usdPerMtokOut;
  return Math.round(dollars * 1_000_000) / 1_000_000;
}
