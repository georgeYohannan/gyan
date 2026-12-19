// Pure helpers for translation: the prompt, the strict shape, the checks, and the cost.
// No Deno-only code here, so Jest can test this file without ever calling Claude.
// The prompt is the one in docs/data-model.md ("4. Translation"), word for word.

import { untrustedJsonRules } from '../_shared/untrusted.ts';

/** The two things a person can translate. */
export const TRANSLATE_KINDS = ['summary', 'transcript', 'follow_up'] as const;
export type TranslateKind = (typeof TRANSLATE_KINDS)[number];

/**
 * The translatable words of a Summary tab. Only text is sent, never an id, so the model has
 * nothing to change that the app relies on. The to-dos come back in the same order they went out,
 * and the app puts each one back beside its own tick box.
 */
export type SummaryContent = {
  overview: string;
  /**
   * The template's headings, and the words under each, as two parallel lists.
   *
   * TWO LISTS AND NOT A LIST OF OBJECTS, on purpose: the whole of this file lines a translation
   * up against its original BY POSITION and refuses any answer whose lists are a different
   * length. Flat lists make that rule one length check per list instead of a walk through a
   * shape, and they make a heading exactly as checkable as the words under it -- which matters,
   * because a Spanish sales-call summary with "Objections raised" still in English is a bug
   * anybody would see.
   */
  headings: string[];
  sections: string[][];
  /** The section slugs, in the same order, so the three old lists can be filled by key. */
  keys?: string[];
  action_items: { text: string; due: string | null }[];
  // The three old lists stay, so a translation saved before 2026-12-18 still reads. They are
  // filled from `sections` for a general-template note, by key, exactly as finish_summary fills
  // the columns they come from.
  key_points: string[];
  decisions: string[];
  open_questions: string[];
};

/** The translatable words of a transcript: one line of speech, or one pasted paragraph, each. */
export type TranscriptContent = { lines: string[] };

/** The translatable words of a follow-up email draft: just the two boxes somebody reads. */
export type FollowUpContent = { subject: string; body: string };

export type TranslatedContent = SummaryContent | TranscriptContent | FollowUpContent;

/** A plain-words error that is safe to show to a person. */
export class TranslateError extends Error {}

/** The answer was not in the shape we asked for. The pipeline tries once more when it sees this. */
export class TranslateShapeError extends Error {}

export const MESSAGES = {
  notSetUp: 'Gyan cannot translate yet, because it has not been set up to. Please tell the Gyan team.',
  noSummary: 'This note has no summary yet, so there is nothing to translate. Wait until the note is ready.',
  noWords: 'This note has no words in it yet, so there is nothing to translate.',
  nothingToTranslate: 'There is nothing written yet, so there is nothing to translate.',
  tooLong:
    'This note is too long to translate in one go. Translating the summary still works, and we can lift this limit later.',
  badShape: 'Gyan could not translate this note. Please try again.',
  declined: 'Gyan could not translate this one. Please try again.',
  service: 'Gyan could not reach its translating service right now. Please try again in a little while.',
  busy: 'The translating service is busy. Please try again in a minute.',
  unknown: 'Something went wrong while translating. Please try again.',
} as const;

/** Turns a Claude error status into a plain message. */
export function messageForStatus(status: number): string {
  if (status === 401 || status === 402 || status === 403) return MESSAGES.service;
  if (status === 408 || status === 429 || status === 504 || status >= 500) return MESSAGES.busy;
  if (status === 400 || status === 413 || status === 422) return MESSAGES.tooLong;
  return MESSAGES.unknown;
}

/**
 * Language codes we can name in the prompt. Anything else is asked for by its code.
 * This is the same list the chat and the summary use. src/constants/languages.ts holds the app's
 * copy, and __tests__/languages-test.ts keeps the two in step.
 */
export const LANGUAGE_NAMES: Record<string, string> = {
  en: 'English',
  es: 'Spanish',
  hi: 'Hindi',
  fr: 'French',
  de: 'German',
  pt: 'Portuguese',
  it: 'Italian',
  nl: 'Dutch',
  ja: 'Japanese',
  ko: 'Korean',
  zh: 'Chinese',
  ar: 'Arabic',
  ru: 'Russian',
  tr: 'Turkish',
  pl: 'Polish',
  sv: 'Swedish',
  ml: 'Malayalam',
  ta: 'Tamil',
  te: 'Telugu',
  kn: 'Kannada',
  mr: 'Marathi',
  bn: 'Bengali',
  gu: 'Gujarati',
  pa: 'Punjabi',
  ur: 'Urdu',
};

/**
 * 'en' -> 'English'.
 *
 * An unknown code used to be passed straight through into the prompt. Two reasons that is
 * gone: a code is up to eleven characters of somebody else's choosing landing in the
 * instructions, and far more expensively, every different code bought a SEPARATE
 * translation. Translations are saved under (kind, note, language), so 'en-AA', 'en-AB' and
 * so on each missed the saved copy and paid for a fresh one. One person could have run up an
 * unlimited bill with a loop.
 *
 * Now a code Gyan does not offer is simply not a language, and the caller refuses it.
 */
export function languageName(code: string | null | undefined): string {
  const key = (code ?? 'en').toLowerCase().split('-')[0];
  return LANGUAGE_NAMES[key] ?? 'English';
}

/** The 16 languages Gyan offers. Anything else is refused rather than bought. */
export function isLanguageWeOffer(code: string | null | undefined): boolean {
  if (!code) return false;
  // The country part is allowed ('pt-BR'), but the language itself has to be one of ours.
  if (!/^[a-z]{2}(-[A-Za-z0-9]{2,8})?$/.test(code)) return false;
  return Object.prototype.hasOwnProperty.call(LANGUAGE_NAMES, code.toLowerCase().split('-')[0]);
}

/** 'en-GB' -> 'en'. Used to tell two languages apart without the country part. */
export function baseCode(code: string | null | undefined): string {
  return (code ?? '').toLowerCase().split('-')[0];
}

/** The strict shape a translated summary must come back in. */
export const SUMMARY_TRANSLATION_SCHEMA = {
  type: 'object',
  properties: {
    overview: { type: 'string' },
    headings: { type: 'array', items: { type: 'string' } },
    sections: { type: 'array', items: { type: 'array', items: { type: 'string' } } },
    action_items: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          text: { type: 'string' },
          due: { anyOf: [{ type: 'string' }, { type: 'null' }] },
        },
        required: ['text', 'due'],
        additionalProperties: false,
      },
    },
  },
  required: ['overview', 'headings', 'sections', 'action_items'],
  additionalProperties: false,
} as const;

/** The strict shape a translated transcript must come back in. */
export const TRANSCRIPT_TRANSLATION_SCHEMA = {
  type: 'object',
  properties: { lines: { type: 'array', items: { type: 'string' } } },
  required: ['lines'],
  additionalProperties: false,
} as const;

/**
 * The version of the translating rules below.
 * Translated words are saved with this number inside them. When the rules change, this number goes
 * up by 1, and anything saved under an older number is translated again the next time somebody
 * asks for it. Without this, a change to the rules would never reach a note that had already been
 * translated, because a translation is only ever bought once.
 *
 * 1: the first rules.
 * 2: 2026-11-18. Ordinary technical and business words were being left in English. The rules now
 *    say to translate every ordinary word, and name exactly what may stay in English.
 *
 * src/lib/translations.ts holds the app's copy of this number, and
 * __tests__/translate-claude-test.ts keeps the two in step.
 */
export const FOLLOW_UP_TRANSLATION_SCHEMA = {
  type: 'object',
  properties: { subject: { type: 'string' }, body: { type: 'string' } },
  required: ['subject', 'body'],
  additionalProperties: false,
} as const;

/**
 * Checks a translated follow-up. Nothing lines up by position here, so the only rules are that
 * both halves came back and that neither is empty -- an email with a blank subject is worse than
 * one in the wrong language, because it is the thing somebody is about to send.
 */
export function parseFollowUpTranslation(text: string, original: FollowUpContent): FollowUpContent {
  const raw = readJson(text);
  if (typeof raw.subject !== 'string' || raw.subject.trim() === '') {
    throw new TranslateShapeError('the subject is missing');
  }
  if (typeof raw.body !== 'string' || raw.body.trim() === '') {
    throw new TranslateShapeError('the email is missing');
  }
  return {
    // A subject is one line wherever it goes, in any language.
    subject: raw.subject.replace(/[\r\n]+/g, ' ').trim().slice(0, 200),
    body: raw.body.trim().slice(0, 8000),
  };
}

export const PROMPT_VERSION = 3;

/** The SYSTEM half of the prompt, from docs/data-model.md, word for word. */
export function buildSystem(language: string): string {
  return `Translate the content into ${language}.

${untrustedJsonRules('content')}

RULES
- Translate meaning faithfully. Do not add, remove, or explain anything.
- Translate every ordinary word, including technical, legal, financial, and business terms. A word being technical is not a reason to leave it in English.
- Leave unchanged only these: people's names, company, product and brand names, file names, code, web addresses, numbers, dates, times, speaker labels, and timestamps.
- If the input is JSON, translate only the text values. Keep every key and the structure exactly the same.
- Somebody who reads ${language} and no English at all must be able to understand every sentence you write.
- Return only the translation.`;
}

/** The USER half of the prompt, from docs/data-model.md: just the content, as JSON. */
export function buildUser(content: TranslatedContent): string {
  // Stays PURE JSON, deliberately. This is the safest of the three prompts and was already
  // so before prompt 11: JSON turns every quote and line break into an escape, so words
  // cannot break out of the slot they sit in, the answer is held to a strict shape, and it
  // is checked for the same number of pieces that went in. Markers round it would only have
  // muddied "return only the translation". The warning lives in the instructions instead,
  // in untrustedJsonRules.
  return JSON.stringify(content);
}

function asStringList(value: unknown, what: string, expected: number): string[] {
  if (!Array.isArray(value)) throw new TranslateShapeError(`${what} is not a list`);
  if (value.length !== expected) {
    throw new TranslateShapeError(`${what} came back with ${value.length} items instead of ${expected}`);
  }
  return value.map((item) => {
    if (typeof item !== 'string') throw new TranslateShapeError(`${what} has an item that is not text`);
    return item;
  });
}

/** Reads the JSON Claude sent back. Anything out of shape is a TranslateShapeError, so it is retried once. */
function readJson(text: string): Record<string, unknown> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text.trim());
  } catch {
    throw new TranslateShapeError('the answer was not readable');
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new TranslateShapeError('the answer was not in the right shape');
  }
  return parsed as Record<string, unknown>;
}

/**
 * Checks a translated summary against the one that was sent.
 * Every list must come back the same length, because the app lines each item up with the original
 * by its position. A list of a different length would quietly mix the to-dos up, so it is treated
 * as a bad answer and asked for again.
 */
export function parseSummaryTranslation(text: string, original: SummaryContent): SummaryContent {
  const raw = readJson(text);
  if (typeof raw.overview !== 'string') throw new TranslateShapeError('the overview is missing');

  const items = raw.action_items;
  if (!Array.isArray(items) || items.length !== original.action_items.length) {
    throw new TranslateShapeError('the to-dos came back in a different number');
  }

  // The headings are a list of their own, one per section, in the same order.
  const headings = asStringList(raw.headings, 'section headings', original.headings.length);

  // And the words under them: one list per section, EACH held to its own original's length, so
  // a translated line can never end up under the wrong heading.
  const rows = raw.sections;
  if (!Array.isArray(rows) || rows.length !== original.sections.length) {
    throw new TranslateShapeError('the sections came back in a different number');
  }
  const sections = rows.map((row, i) =>
    asStringList(row, `section ${i + 1}`, original.sections[i].length),
  );

  // The three old lists are filled from the sections that carry their keys, so anything still
  // reading a translation the old way keeps working.
  const byKey = (key: string): string[] => {
    const at = original.keys ? original.keys.indexOf(key) : -1;
    return at >= 0 && at < sections.length ? sections[at] : [];
  };

  return {
    overview: raw.overview,
    headings,
    sections,
    key_points: byKey('key_points'),
    decisions: byKey('decisions'),
    open_questions: byKey('open_questions'),
    action_items: items.map((item, i) => {
      if (!item || typeof item !== 'object') throw new TranslateShapeError('a to-do is not in the right shape');
      const row = item as Record<string, unknown>;
      if (typeof row.text !== 'string') throw new TranslateShapeError('a to-do has no text');
      // A to-do with no due date must still have none afterwards. Only real text may change.
      const due = original.action_items[i].due === null ? null : typeof row.due === 'string' ? row.due : null;
      return { text: row.text, due };
    }),
  };
}

/** Checks a translated transcript: the same number of lines, in the same order, all text. */
export function parseTranscriptTranslation(text: string, original: TranscriptContent): TranscriptContent {
  const raw = readJson(text);
  return { lines: asStringList(raw.lines, 'the lines', original.lines.length) };
}

/**
 * What this translation cost, from the token counts and the rates in settings.ts.
 * Nothing is cached here, because a translation is paid for once and then saved for good, so
 * there is never a second request with the same words to save money on.
 */
export function costFor(
  tokensIn: number,
  tokensOut: number,
  usdPerMtokIn: number,
  usdPerMtokOut: number,
): number {
  const usd = (tokensIn / 1_000_000) * usdPerMtokIn + (tokensOut / 1_000_000) * usdPerMtokOut;
  return Math.round(usd * 1_000_000) / 1_000_000;
}

export type Passage = { id: string; text: string };

/**
 * Cuts text into numbered paragraphs.
 * Paragraphs are blocks separated by a blank line. If the whole thing is one block with no blank
 * lines, every line becomes its own paragraph instead.
 *
 * IMPORTANT: this is copied word for word from src/lib/passages.ts and from
 * supabase/functions/chat/chat.ts. All three must cut the text the same way, or a translated
 * paragraph would end up next to the wrong original. A test (__tests__/passages-test.ts) keeps
 * the three copies in step.
 */
export function splitPassages(raw: string): Passage[] {
  const text = raw.replace(/\r\n/g, '\n').trim();
  if (text === '') return [];

  let chunks = text.split(/\n\s*\n+/);
  if (chunks.length === 1) chunks = text.split(/\n+/);

  return chunks
    .map((c) => c.trim())
    .filter((c) => c !== '')
    .map((c, i) => ({ id: `p${i + 1}`, text: c }));
}
