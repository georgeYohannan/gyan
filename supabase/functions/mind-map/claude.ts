// Pure helpers for the mind map: the prompt, the strict shape, the checks, and the cost.
// No Deno-only code here, so Jest can test this file without ever calling Claude.
// The prompt is the one in docs/data-model.md ("2. Mind map"), word for word.

import { fence, untrustedRules } from '../_shared/untrusted.ts';
import { MAX_CHILDREN, MAX_DEPTH, MAX_LABEL_WORDS } from './settings.ts';

export type Segment = { speaker_label: string | null; start_ms: number; text: string };

/** One topic in the map. `children` is always an array, empty at the bottom. */
export type MindNode = { label: string; start_ms: number; children: MindNode[] };

/** A plain-words error that is safe to show to a person. */
export class MindMapError extends Error {}

/** The answer was not in the shape we asked for. The pipeline tries once more when it sees this. */
export class MindMapShapeError extends Error {}

export const MESSAGES = {
  empty: 'This note has nothing to map yet. Please add a recording or some text.',
  notSetUp: 'Gyan cannot draw mind maps yet, because it has not been set up to. Please tell the Gyan team.',
  tooLong: 'This note is too long for Gyan to map in one go. Please split it into shorter notes and try again.',
  badShape: 'Gyan could not draw a mind map for this note. Please try again.',
  declined: 'Gyan could not draw a mind map for this note. Please try again.',
  service: 'Gyan could not reach its writing service right now. Please try again in a little while.',
  busy: 'The writing service is busy. Please try again in a minute.',
  noWords: 'This note has no words yet, so there is nothing to map.',
  unknown: 'Something went wrong while drawing the mind map. Please try again.',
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
 *
 * This list is deliberately a COPY, like the ones in chat, translate, recap and summarize:
 * Supabase deploys each function folder on its own, so sharing one across folders is a deploy
 * risk for no gain. It is EXPORTED so `__tests__/languages-test.ts` can read every copy and
 * fail if they drift -- which is not hypothetical. It drifted: summarize was written with
 * sixteen languages, Gyan grew to twenty-five on 2026-11-30, and summarize was never updated,
 * so a Malayalam note's prompt said "Write all text in ml." This copy has all twenty-five and
 * the test now holds both of them to the app's own list.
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

/** 'en' -> 'English'. An unknown code is passed through as it is. */
export function languageName(code: string | null | undefined): string {
  const key = (code ?? 'en').toLowerCase().split('-')[0];
  return LANGUAGE_NAMES[key] ?? (code ?? 'English');
}

/**
 * One transcript line per row: "[Speaker 1, 12000] Hello."
 * A second copy of summarize's function, for the deploy reason above.
 * __tests__/mind-map-claude-test.ts reads both copies and fails if they drift, which matters
 * here more than usual: start_ms comes back from the model and is used to jump to a line, so
 * the two functions have to agree on what a time looks like.
 */
export function formatTranscript(segments: Segment[], names: Record<string, string> = {}): string {
  return segments
    .map((s) => {
      const label = s.speaker_label ?? 'Speaker';
      // The real names somebody typed on the note, put on the way into the prompt. The
      // transcript rows themselves are never rewritten -- see 20261218100100_real_speaker_names.
      const named = names[label];
      const shown = named
        ? (named.replace(/[\r\n\t\u0000-\u001f\u007f]+/g, ' ').replace(/\s{2,}/g, ' ').trim().slice(0, 60) || label)
        : label;
      return `[${shown}, ${Math.max(0, Math.round(s.start_ms))}] ${s.text.trim()}`;
    })
    .filter((line) => line.trim() !== '')
    .join('\n');
}

/**
 * The strict shape Claude must answer in.
 *
 * THE THREE LEVELS ARE WRITTEN OUT BY HAND rather than pointed at themselves with a $ref.
 * A tree is the one shape that invites a self-reference, and a recursive schema is one of the
 * things structured output does not accept. Three plain levels is what the prompt asks for
 * anyway ("at most 3 levels deep"), and the real guarantee is parseTree below, which checks the
 * answer in code the way parseSummary does -- the schema asks, the code enforces.
 *
 * ONLY THE SHAPE GOES IN THE SCHEMA, NEVER A LIMIT. Structured output takes types, `required`
 * and `additionalProperties: false`, and refuses array constraints such as `maxItems`. The
 * first version of this file put `maxItems` on all three levels and gave the bottom level a
 * `children: []` written as an array of bare `{ type: 'object' }` -- which also breaks the rule
 * that EVERY object in the schema carries its own `properties` and `additionalProperties:
 * false`. Claude rejected the whole request with a 400, so on 2026-12-10 the first real note
 * the founder tried came back as "The map could not be drawn". Compare SUMMARY_SCHEMA, which
 * has worked since 2026-11-18 and states no limit anywhere.
 *
 * So "at most MAX_CHILDREN branches" is asked for in words, in buildSystem, and ENFORCED in
 * readNode, which trims. Nothing is lost by taking it out of the schema.
 */

/**
 * The bottom level. It has NO `children` at all, rather than an empty array: that is the one
 * way to say "nothing below this" that the schema language allows, and readNode already reads
 * an absent `children` as "no children".
 */
const LEAF = {
  type: 'object',
  properties: {
    label: { type: 'string' },
    start_ms: { type: 'integer' },
  },
  required: ['label', 'start_ms'],
  additionalProperties: false,
} as const;

const BRANCH = {
  type: 'object',
  properties: {
    label: { type: 'string' },
    start_ms: { type: 'integer' },
    children: { type: 'array', items: LEAF },
  },
  required: ['label', 'start_ms', 'children'],
  additionalProperties: false,
} as const;

export const MIND_MAP_SCHEMA = {
  type: 'object',
  properties: {
    label: { type: 'string' },
    start_ms: { type: 'integer' },
    children: { type: 'array', items: BRANCH },
  },
  required: ['label', 'start_ms', 'children'],
  additionalProperties: false,
} as const;

/**
 * The SYSTEM half of the prompt, from docs/data-model.md.
 * `hasTimes` is false for pasted text, which has no times. Only the one sentence about times
 * changes, because telling the model about times it cannot see would invite it to make them up.
 */
export function buildSystem(language: string, hasTimes = true): string {
  const timeRule = hasTimes
    ? '- start_ms is where the topic is first discussed.'
    : '- The text has no times, so always use 0 for start_ms.';
  return `You turn a meeting transcript into a mind map. Use only what is in the transcript.
Write all labels in ${language}.

${untrustedRules('TRANSCRIPT', 'transcript')}

Return JSON only, in this shape:
{"label": "main topic", "start_ms": 0, "children": [{"label": "...", "start_ms": 0, "children": []}]}

RULES
- At most ${MAX_DEPTH} levels deep and at most ${MAX_CHILDREN} branches under any 1 topic.
- Each label is 1 to ${MAX_LABEL_WORDS} words.
${timeRule}
- Group related ideas. Do not make a branch for small talk.`;
}

/**
 * The USER half of the prompt, from docs/data-model.md.
 *
 * The transcript is FENCED, for the reason the summary's is: a label from this answer is drawn
 * on screen as a topic somebody taps, so anybody who can get words into a note must not be able
 * to write instructions that reach the model.
 */
export function buildUser(transcript: string): string {
  return `Transcript:
${fence('TRANSCRIPT', transcript).block}`;
}

/**
 * Flattens one label to a single short line.
 *
 * A label is drawn in a box on a map, so a label carrying newlines or tabs would break the
 * layout, and a very long one would push the whole map sideways. This is the same treatment
 * safeTitle gives a note title in the chat prompt, and for the same reason: the words came from
 * somewhere outside Gyan.
 */
function safeLabel(raw: string): string {
  const clean = raw.replace(/[\r\n\t]+/g, ' ').replace(/\s{2,}/g, ' ').trim();
  if (clean === '') return '';
  // At most MAX_LABEL_WORDS words, as the prompt asks. Trimmed rather than refused, so one
  // long label does not throw away a call that has already been paid for.
  return clean.split(' ').slice(0, MAX_LABEL_WORDS).join(' ').slice(0, 80);
}

/**
 * Reads one node and everything under it.
 *
 * STRUCTURE PROBLEMS THROW; SOFT LIMITS ARE TRIMMED. Not JSON, not an object, a label that is
 * not a string, children that are not an array: those mean the answer cannot be read, so the
 * pipeline asks once more. Too deep, too many branches, too many words in a label: those are
 * still a perfectly good map, so they are cut back to the rules in settings.ts. Exactly the
 * split parseSummary draws when it trims a title to 8 words but throws on a missing overview.
 */
function readNode(raw: unknown, depth: number): MindNode {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new MindMapShapeError('not_an_object');
  const node = raw as Record<string, unknown>;
  if (typeof node.label !== 'string') throw new MindMapShapeError('label');

  const label = safeLabel(node.label);
  if (label === '') throw new MindMapShapeError('empty_label');

  const startMs =
    typeof node.start_ms === 'number' && Number.isFinite(node.start_ms) ? Math.max(0, Math.round(node.start_ms)) : 0;

  // An absent `children` is read as "no children", which is what the bottom of a tree means.
  // Anything that is present and is not an array is a shape problem.
  if (node.children !== undefined && node.children !== null && !Array.isArray(node.children)) {
    throw new MindMapShapeError('children');
  }
  const rawChildren = Array.isArray(node.children) ? node.children : [];

  // Anything below the last allowed level is dropped, not flattened into it: a level-4 topic
  // pushed up to level 3 would sit beside its own parent's siblings and say something untrue.
  const children = depth >= MAX_DEPTH ? [] : rawChildren.slice(0, MAX_CHILDREN).map((c) => readNode(c, depth + 1));

  return { label, start_ms: startMs, children };
}

/**
 * Reads Claude's answer and checks every part of it.
 * Throws MindMapShapeError when the answer is not JSON, or not the shape we asked for,
 * so the pipeline can try once more before giving up.
 */
export function parseTree(text: string): MindNode {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new MindMapShapeError('not_json');
  }
  return readNode(raw, 1);
}

/** How many topics there are in all, root included. Used for the log line and the tests. */
export function countNodes(node: MindNode): number {
  return 1 + node.children.reduce((total, child) => total + countNodes(child), 0);
}

/** What this map cost, from the token counts and the rates in settings.ts. */
export function costFor(tokensIn: number, tokensOut: number, usdPerMtokIn: number, usdPerMtokOut: number): number {
  const usd = (tokensIn / 1_000_000) * usdPerMtokIn + (tokensOut / 1_000_000) * usdPerMtokOut;
  return Math.round(usd * 1_000_000) / 1_000_000;
}
