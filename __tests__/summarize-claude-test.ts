/**
 * The pure parts of the summary step: the prompt, the strict shape, the checks, and the cost.
 * Claude is NEVER called here.
 */
import fs from 'fs';
import path from 'path';

import {
  buildSystem,
  buildUser,
  costFor,
  formatTranscript,
  languageName,
  MESSAGES,
  messageForStatus,
  parseSummary,
  GENERAL_TEMPLATE,
  safeHeading,
  summarySchema,
  SummaryShapeError,
} from '../supabase/functions/summarize/claude';

/**
 * A good answer, in the shape prompt 21 asks for: `sections` keyed by the TEMPLATE'S OWN SLUGS,
 * with no headings in it anywhere. The headings come out of the database.
 */
const good = {
  title: 'Sign up screen review',
  overview: 'The team looked at the sign up screen. They agreed to ship it on Friday.',
  sections: {
    key_points: ['Sign up is slow on phones'],
    decisions: ['Ship on Friday'],
    open_questions: ['Who writes the release note?'],
  },
  action_items: [{ text: 'Send the test plan', owner: 'Priya', due: 'Friday', start_ms: 65000 }],
};

describe('the summary prompt', () => {
  test('it is the prompt from docs/data-model.md, word for word', () => {
    const doc = fs.readFileSync(path.join(__dirname, '..', 'docs', 'data-model.md'), 'utf8');
    const system = buildSystem('English');
    // Every rule line in the document is in the prompt we send.
    for (const line of [
      'You write meeting notes. Use only what is in the transcript. Never add facts.',
      'Each transcript line looks like this: [speaker, start time in ms] text.',
      '- owner is a name only when the transcript says who will do it. Otherwise null.',
      '- due is a date or time only when someone said it. Otherwise null. Do not work out dates.',
      '- Keep names, numbers, and dates exactly as spoken.',
      '- start_ms is the start time of the line where the action item was said.',
      '- If the transcript is too short or has no clear content, return empty lists for every section and an overview that says so.',
    ]) {
      expect(doc).toContain(line);
      expect(system).toContain(line);
    }
  });

  test('it asks for the summary in the language the person chose', () => {
    expect(buildSystem('Hindi')).toContain('Write all text in Hindi.');
    expect(languageName('hi')).toBe('Hindi');
    expect(languageName('es')).toBe('Spanish');
    expect(languageName(null)).toBe('English');
    // A language we have no name for is asked for by its code rather than guessed at.
    expect(languageName('xx')).toBe('xx');
  });

  test('pasted text has no times, so the prompt says to use 0 instead of inventing them', () => {
    const system = buildSystem('English', false);
    expect(system).toContain('The text has no speaker labels and no times, so always use 0 for start_ms.');
    expect(system).not.toContain('start time in ms] text');
  });

  test('the meeting type defaults to general', () => {
    expect(buildUser('line one')).toContain('Meeting type: general');
    expect(buildUser('line one', 'sales call')).toContain('Meeting type: sales call');
    // The transcript is fenced now, so the model can tell what people said from what it
    // is being told to do. See __tests__/prompt-injection-test.ts.
    expect(buildUser('line one')).toMatch(/Transcript:\n<<<BEGIN_TRANSCRIPT_[0-9a-f]{16}>>>\nline one\n<<<END_TRANSCRIPT_[0-9a-f]{16}>>>/);
  });

  test('transcript lines are written as [speaker, time] text', () => {
    const out = formatTranscript([
      { speaker_label: 'Speaker 1', start_ms: 500, text: ' Hello there. ' },
      { speaker_label: null, start_ms: 65000.4, text: 'Hi.' },
    ]);
    expect(out).toBe('[Speaker 1, 500] Hello there.\n[Speaker, 65000] Hi.');
  });
});

describe('the strict shape', () => {
  const schema = summarySchema(GENERAL_TEMPLATE) as {
    required: string[];
    additionalProperties: boolean;
    properties: Record<string, Record<string, unknown>>;
  };

  test('it names every field, allows nothing extra, and lets owner and due be empty', () => {
    expect(schema.required).toEqual(['title', 'overview', 'sections', 'action_items']);
    expect(schema.additionalProperties).toBe(false);
    const item = (schema.properties.action_items as { items: Record<string, unknown> }).items as {
      required: string[];
      additionalProperties: boolean;
      properties: Record<string, { anyOf?: unknown }>;
    };
    expect(item.required).toEqual(['text', 'owner', 'due', 'start_ms']);
    expect(item.additionalProperties).toBe(false);
    expect(item.properties.owner.anyOf).toEqual([{ type: 'string' }, { type: 'null' }]);
  });

  test('sections is KEYED BY THE TEMPLATE, with every key required and nothing else allowed', () => {
    // This pair is the whole guarantee. `required` means no section can be missing, and
    // `additionalProperties: false` means none can be invented -- which together is stronger
    // than the list-with-a-length the first draft of this feature asked for, because a
    // structured-output schema does not support minItems or maxItems at all.
    const sections = schema.properties.sections as {
      required: string[];
      additionalProperties: boolean;
      properties: Record<string, unknown>;
    };
    expect(sections.required).toEqual(['key_points', 'decisions', 'open_questions']);
    expect(sections.additionalProperties).toBe(false);
    expect(Object.keys(sections.properties)).toEqual(['key_points', 'decisions', 'open_questions']);
  });

  test('another template gives another schema, built from its own rows', () => {
    const sales = summarySchema({
      id: 't1',
      name: 'Sales call',
      guidance: null,
      sections: [
        { key: 'what_they_want', heading: 'What the customer wants', guidance: '' },
        { key: 'objections', heading: 'Objections and concerns', guidance: '' },
      ],
    }) as { properties: Record<string, { required: string[] }> };
    expect(sales.properties.sections.required).toEqual(['what_they_want', 'objections']);
  });

  test('NO HEADING IS ANYWHERE IN THE SCHEMA', () => {
    // The reason that matters: a heading Claude sent back would be drawn on a screen, so a
    // hostile transcript would have a route to it. Taking the heading from the row closes it.
    const text = JSON.stringify(schema);
    expect(text).not.toContain('Key points');
    expect(text).not.toContain('heading');
  });
});

describe('checking the answer', () => {
  test('a good answer is read and tidied up', () => {
    const s = parseSummary(JSON.stringify(good));
    expect(s.overview).toContain('agreed to ship it on Friday');
    // The HEADINGS come from the template, not from the answer.
    expect(s.sections.map((one) => one.heading)).toEqual(['Key points', 'Decisions', 'Open questions']);
    expect(s.sections[0].items).toEqual(['Sign up is slow on phones']);
    expect(s.action_items).toEqual([{ text: 'Send the test plan', owner: 'Priya', due: 'Friday', start_ms: 65000 }]);
  });

  test('an empty meeting is fine: empty lists and an overview that says so', () => {
    const s = parseSummary(
      JSON.stringify({
        title: 'Short note',
        overview: 'There was not enough here to summarize.',
        sections: { key_points: [], decisions: [], open_questions: [] },
        action_items: [],
      }),
    );
    expect(s.sections.every((one) => one.items.length === 0)).toBe(true);
    expect(s.action_items).toEqual([]);
    expect(s.overview).toContain('not enough');
  });

  test('a missing owner or date becomes empty instead of a guess', () => {
    const s = parseSummary(JSON.stringify({ ...good, action_items: [{ text: 'Do it', owner: null, due: '   ', start_ms: 0 }] }));
    expect(s.action_items[0].owner).toBeNull();
    expect(s.action_items[0].due).toBeNull();
  });

  test('a title longer than 8 words is shortened', () => {
    const s = parseSummary(JSON.stringify({ ...good, title: 'one two three four five six seven eight nine ten' }));
    expect(s.title).toBe('one two three four five six seven eight');
  });

  test('INVALID ANSWER: words that are not JSON are refused', () => {
    expect(() => parseSummary('Here is your summary!')).toThrow(SummaryShapeError);
  });

  test('INVALID ANSWER: JSON that is not an object is refused', () => {
    expect(() => parseSummary('[1, 2, 3]')).toThrow(SummaryShapeError);
    expect(() => parseSummary('"hello"')).toThrow(SummaryShapeError);
  });

  test.each([
    ['a missing overview', { ...good, overview: undefined }],
    ['a section whose lines are not words', { ...good, sections: { ...good.sections, key_points: [{ a: 1 }] } }],
    ['a section that is not a list at all', { ...good, sections: { ...good.sections, decisions: 'Ship on Friday' } }],
    ['a section the template asked for and did not come back', { ...good, sections: { key_points: [] } }],
    ['sections that came back as a list instead of a keyed object', { ...good, sections: [[], [], []] }],
    ['an action item with no text', { ...good, action_items: [{ owner: null, due: null, start_ms: 0 }] }],
    ['an action item owner that is a number', { ...good, action_items: [{ text: 'Do it', owner: 7, due: null, start_ms: 0 }] }],
  ])('INVALID ANSWER: %s is refused', (_name, body) => {
    expect(() => parseSummary(JSON.stringify(body))).toThrow(SummaryShapeError);
  });

  test('a start time that is missing or odd becomes 0 rather than failing the whole note', () => {
    const s = parseSummary(JSON.stringify({ ...good, action_items: [{ text: 'Do it', owner: null, due: null, start_ms: 'soon' }] }));
    expect(s.action_items[0].start_ms).toBe(0);
  });
});

describe('cost and messages', () => {
  test('the cost comes from the token counts and the rates in settings', () => {
    // 10,000 in at $2 per million + 1,000 out at $10 per million = $0.02 + $0.01.
    expect(costFor(10_000, 1_000, 2, 10)).toBeCloseTo(0.03, 6);
    expect(costFor(0, 0, 2, 10)).toBe(0);
  });

  test('every message is plain English with no technical words', () => {
    for (const m of Object.values(MESSAGES)) {
      expect(m.length).toBeGreaterThan(20);
      expect(m).not.toMatch(/json|token|api|anthropic|claude|http|null/i);
    }
  });

  test('a busy or broken service gets the right plain message', () => {
    expect(messageForStatus(429)).toBe(MESSAGES.busy);
    expect(messageForStatus(500)).toBe(MESSAGES.busy);
    expect(messageForStatus(401)).toBe(MESSAGES.service);
    expect(messageForStatus(413)).toBe(MESSAGES.tooLong);
  });
});
