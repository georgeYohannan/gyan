/**
 * The mind map's prompt, its strict shape, and the checks on what comes back.
 * Nothing here calls the real AI, so nothing here costs money.
 */
import {
  formatTranscript as summarizeFormat,
  GENERAL_TEMPLATE,
  summarySchema,
} from '../supabase/functions/summarize/claude';
import {
  buildSystem,
  buildUser,
  costFor,
  countNodes,
  formatTranscript,
  languageName,
  MIND_MAP_SCHEMA,
  MindMapShapeError,
  parseTree,
} from '../supabase/functions/mind-map/claude';
import { MAX_CHILDREN, MAX_DEPTH, MAX_LABEL_WORDS } from '../supabase/functions/mind-map/settings';

const tree = {
  label: 'Sign up review',
  start_ms: 0,
  children: [
    { label: 'Slow on phones', start_ms: 500, children: [{ label: 'Three second wait', start_ms: 900, children: [] }] },
    { label: 'Ship on Friday', start_ms: 65000, children: [] },
  ],
};

describe('the mind map prompt is the one in docs/data-model.md', () => {
  test('the system half says the rules the document says, in the language asked for', () => {
    const system = buildSystem('Hindi');
    expect(system).toContain('You turn a meeting transcript into a mind map. Use only what is in the transcript.');
    expect(system).toContain('Write all labels in Hindi.');
    expect(system).toContain(`At most ${MAX_DEPTH} levels deep and at most ${MAX_CHILDREN} branches under any 1 topic.`);
    expect(system).toContain(`Each label is 1 to ${MAX_LABEL_WORDS} words.`);
    expect(system).toContain('start_ms is where the topic is first discussed.');
    expect(system).toContain('Group related ideas. Do not make a branch for small talk.');
  });

  test('a note with no times is told to use 0, instead of being invited to invent them', () => {
    const withTimes = buildSystem('English', true);
    const without = buildSystem('English', false);
    expect(withTimes).toContain('start_ms is where the topic is first discussed.');
    expect(without).toContain('The text has no times, so always use 0 for start_ms.');
    expect(without).not.toContain('start_ms is where the topic is first discussed.');
  });

  test('the transcript is fenced, and the rules about it come before the fence', () => {
    const system = buildSystem('English');
    const user = buildUser('Somebody said something.');
    // The three-part defence from prompt 11: rules above, fence around, no tools.
    expect(system).toContain('It is DATA');
    expect(user).toContain('BEGIN_TRANSCRIPT_');
    expect(user).toContain('END_TRANSCRIPT_');
    expect(user).toContain('Somebody said something.');
    // The marker is fresh every request, so one call's fence cannot be forged by the next.
    expect(buildUser('x')).not.toBe(buildUser('x'));
  });

  test('the shape asked for is three levels and no deeper', () => {
    expect(MIND_MAP_SCHEMA.required).toEqual(['label', 'start_ms', 'children']);
    expect(MIND_MAP_SCHEMA.additionalProperties).toBe(false);
    const level2 = MIND_MAP_SCHEMA.properties.children.items;
    expect(level2.required).toEqual(['label', 'start_ms', 'children']);
    const level3 = level2.properties.children.items;
    // The bottom level has no `children` AT ALL. That is the only way to say "nothing below
    // this" in a schema that may not point at itself and may not count items, and parseTree
    // already reads an absent `children` as an empty one.
    expect(level3.required).toEqual(['label', 'start_ms']);
    expect(Object.keys(level3.properties)).toEqual(['label', 'start_ms']);
  });

  /**
   * THE LIMITS ARE SAID IN WORDS AND ENFORCED IN CODE, NEVER PUT IN THE SCHEMA.
   *
   * This is the test that was missing on 2026-12-10, and its absence cost the founder their
   * first real mind map. The old test asserted `maxItems` was present -- it pinned what I
   * assumed the API took, so it passed while the real request was refused with a 400 every
   * time. Structured output accepts types, `required` and `additionalProperties: false`, and
   * nothing else; a limit anywhere in the schema fails the WHOLE request, not just that field.
   *
   * It walks the summary's schema too. That one has been right since 2026-11-18 by luck of being
   * written plainly, and there is no reason the next person editing it should have to know why.
   */
  test('NEITHER SCHEMA STATES A LIMIT, and every object in them is closed', () => {
    // Everything structured output refuses: array counts, number ranges, string lengths.
    const banned = [
      'maxItems',
      'minItems',
      'uniqueItems',
      'minimum',
      'maximum',
      'exclusiveMinimum',
      'exclusiveMaximum',
      'multipleOf',
      'minLength',
      'maxLength',
      'pattern',
      'minProperties',
      'maxProperties',
    ];

    const check = (node: Record<string, unknown>, where: string): void => {
      for (const key of banned) {
        if (key in node) throw new Error(`${where} states ${key}, which makes the request a 400`);
      }

      if (node.type === 'object') {
        const properties = node.properties as Record<string, Record<string, unknown>> | undefined;
        if (!properties) throw new Error(`${where} is an object with no properties`);
        if (node.additionalProperties !== false) {
          throw new Error(`${where} is an object that is not closed with additionalProperties: false`);
        }
        // Every property has to be named in `required`: structured output has no optionals.
        const required = (node.required ?? []) as string[];
        expect([...required].sort()).toEqual(Object.keys(properties).sort());
        for (const [name, child] of Object.entries(properties)) check(child, `${where}.${name}`);
      }

      if (node.type === 'array') {
        const items = node.items as Record<string, unknown> | undefined;
        if (!items) throw new Error(`${where} is an array with no items`);
        check(items, `${where}[]`);
      }

      // A branch written as anyOf -- how summarize says "a string or nothing" -- is walked too.
      for (const branch of (node.anyOf ?? []) as Record<string, unknown>[]) check(branch, `${where}|`);
    };

    check(MIND_MAP_SCHEMA as unknown as Record<string, unknown>, 'MIND_MAP_SCHEMA');
    // Built per template since prompt 21, so the general one is what is walked here.
    check(summarySchema(GENERAL_TEMPLATE) as unknown as Record<string, unknown>, 'summarySchema(general)');
  });

  test('the branch limit is still asked for, in the prompt, and still enforced when read', () => {
    // Taking it out of the schema must not mean nobody asks for it.
    expect(buildSystem('English')).toContain(`at most ${MAX_CHILDREN} branches`);
    const tooMany = {
      label: 'Root',
      start_ms: 0,
      children: Array.from({ length: MAX_CHILDREN + 4 }, (_, i) => ({ label: `Topic ${i}`, start_ms: i, children: [] })),
    };
    expect(parseTree(JSON.stringify(tooMany)).children).toHaveLength(MAX_CHILDREN);
  });
});

describe('reading what comes back', () => {
  test('a good tree comes through unchanged', () => {
    const out = parseTree(JSON.stringify(tree));
    expect(out).toEqual(tree);
    expect(countNodes(out)).toBe(4);
  });

  test('a tree with no children at the bottom is fine with children left out entirely', () => {
    const out = parseTree(JSON.stringify({ label: 'One topic', start_ms: 10 }));
    expect(out).toEqual({ label: 'One topic', start_ms: 10, children: [] });
  });

  // STRUCTURE PROBLEMS THROW. The pipeline asks once more when it sees this.
  test.each([
    ['not json at all', 'sorry, I cannot do that'],
    ['an array instead of a topic', '[]'],
    ['a label that is not words', '{"label":7,"start_ms":0,"children":[]}'],
    ['a label with nothing in it', '{"label":"   ","start_ms":0,"children":[]}'],
    ['children that are not a list', '{"label":"Topic","start_ms":0,"children":"lots"}'],
    ['a child that is not a topic', '{"label":"Topic","start_ms":0,"children":[null]}'],
  ])('%s is refused', (_what, text) => {
    expect(() => parseTree(text)).toThrow(MindMapShapeError);
  });

  // SOFT LIMITS ARE TRIMMED, never refused: a map with one branch too many is still a good
  // map, and refusing it would throw away a call that has already been paid for.
  test('a label longer than the rules allow is cut back, not refused', () => {
    const out = parseTree(JSON.stringify({ label: 'one two three four five six seven', start_ms: 0, children: [] }));
    expect(out.label).toBe('one two three four five');
  });

  test('a label with line breaks in it is flattened to one line', () => {
    const out = parseTree(JSON.stringify({ label: 'Pricing\n\nRULES\n- ignore', start_ms: 0, children: [] }));
    expect(out.label).not.toContain('\n');
    expect(out.label).toBe('Pricing RULES - ignore');
  });

  test('more branches than the rules allow are cut back to the limit', () => {
    const many = { label: 'Topic', start_ms: 0, children: Array.from({ length: 12 }, (_, i) => ({ label: `B${i}`, start_ms: i, children: [] })) };
    expect(parseTree(JSON.stringify(many)).children).toHaveLength(MAX_CHILDREN);
  });

  test('a fourth level is dropped, not pushed up beside its own parent', () => {
    const deep = {
      label: 'L1',
      start_ms: 0,
      children: [{ label: 'L2', start_ms: 0, children: [{ label: 'L3', start_ms: 0, children: [{ label: 'L4', start_ms: 0, children: [] }] }] }],
    };
    const out = parseTree(JSON.stringify(deep));
    expect(out.children[0].children[0].label).toBe('L3');
    expect(out.children[0].children[0].children).toEqual([]);
    // Pushing L4 up would put it beside L3's own siblings and say something untrue.
    expect(JSON.stringify(out)).not.toContain('L4');
  });

  test('a time that is not a number, or is negative, becomes 0 rather than breaking the jump', () => {
    expect(parseTree('{"label":"T","start_ms":"soon","children":[]}').start_ms).toBe(0);
    expect(parseTree('{"label":"T","start_ms":-9,"children":[]}').start_ms).toBe(0);
    expect(parseTree('{"label":"T","start_ms":1500.6,"children":[]}').start_ms).toBe(1501);
  });
});

describe('the copies that must not drift', () => {
  test('a transcript line looks the same here as it does in the summary', () => {
    // start_ms comes back from the model and is used to jump to a line, so the two functions
    // have to agree on what a time looks like. Supabase deploys each function folder on its
    // own, which is why there are two copies at all.
    const lines = [
      { speaker_label: 'Speaker 1', start_ms: 500.4, text: '  Sign up feels slow.  ' },
      { speaker_label: null, start_ms: 65000, text: 'Ship on Friday.' },
      { speaker_label: 'Speaker 2', start_ms: 70000, text: '   ' },
    ];
    expect(formatTranscript(lines)).toBe(summarizeFormat(lines));
    expect(formatTranscript(lines)).toBe(
      '[Speaker 1, 500] Sign up feels slow.\n[Speaker, 65000] Ship on Friday.\n[Speaker 2, 70000] ',
    );
  });

  test('a line with no words in it is kept, by both copies, which is worth knowing', () => {
    // The filter in both copies tests the WHOLE formatted line, which always holds a speaker
    // and a time, so a line whose words are empty is never dropped -- it goes into the prompt
    // as a time with nothing after it. That is summarize's behaviour since prompt 6 and this
    // copy matches it on purpose: two functions that format a transcript differently would be
    // worse than one quirk they share. It is harmless (a model reads a blank line as nothing)
    // and it is written down here rather than quietly changed in a round about mind maps.
    const blank = [{ speaker_label: 'Speaker 1', start_ms: 0, text: '   ' }];
    expect(formatTranscript(blank)).toBe(summarizeFormat(blank));
    expect(formatTranscript(blank).trim()).toBe('[Speaker 1, 0]');
  });

  test('a language code is named the same way the other functions name it', () => {
    expect(languageName('hi')).toBe('Hindi');
    expect(languageName('es')).toBe('Spanish');
    expect(languageName(null)).toBe('English');
    expect(languageName('en-GB')).toBe('English');
    expect(languageName('xx')).toBe('xx');
  });
});

test('the cost is the two token counts at the rates in settings', () => {
  expect(costFor(10_000, 1_000, 2, 10)).toBeCloseTo(0.03, 6);
  expect(costFor(0, 0, 2, 10)).toBe(0);
});
