/**
 * The one helper every reader of a summary goes through (prompt 21).
 *
 * The thing worth testing here is NOT the new path -- it is the old one. Every note the founder
 * has ever made has its words in the four old columns and nothing in `sections`, so if this
 * fallback is wrong, 400 notes go blank at once and no test about templates would notice.
 */
import { summarySections, summaryToPlainText, type Summary } from '@/lib/summaries';

const older: Summary = {
  language: 'en',
  overview: 'A note written before templates existed.',
  sections: null,
  template_id: null,
  template_name: null,
  key_points: ['Something that was said'],
  decisions: ['Something that was settled'],
  open_questions: [],
};

const sales: Summary = {
  language: 'en',
  overview: 'A note written as a sales call.',
  sections: [
    { key: 'what_they_want', heading: 'What the customer wants', items: ['Sign up on an old phone'] },
    { key: 'objections', heading: 'Objections and concerns', items: ['It is slow'] },
  ],
  template_id: 't-sales',
  template_name: 'Sales call',
  key_points: [],
  decisions: [],
  open_questions: [],
};

describe('a note written before templates existed', () => {
  test('reads under the three headings it has always had', () => {
    expect(summarySections(older).map((one) => one.heading)).toEqual(['Key points', 'Decisions', 'Open questions']);
  });

  test('with its own words under them, in the same order as before', () => {
    const [keyPoints, decisions, openQuestions] = summarySections(older);
    expect(keyPoints.items).toEqual(['Something that was said']);
    expect(decisions.items).toEqual(['Something that was settled']);
    expect(openQuestions.items).toEqual([]);
  });

  test('and its keys are the ones the four old columns use, so nothing has to be migrated', () => {
    expect(summarySections(older).map((one) => one.key)).toEqual(['key_points', 'decisions', 'open_questions']);
  });
});

describe('a note written with a template', () => {
  test('reads under that template’s own headings, in its own order', () => {
    expect(summarySections(sales).map((one) => one.heading)).toEqual([
      'What the customer wants',
      'Objections and concerns',
    ]);
  });

  test('the old columns are ignored when sections are there, not merged in', () => {
    const odd: Summary = { ...sales, key_points: ['Should not appear'] };
    expect(JSON.stringify(summarySections(odd))).not.toContain('Should not appear');
  });

  test('an empty sections list falls back rather than drawing nothing', () => {
    // A row whose jsonb is `[]` is not a note with no sections -- it is a note something went
    // wrong with, and the four old columns are the better answer than a blank page.
    const empty: Summary = { ...older, sections: [] };
    expect(summarySections(empty).map((one) => one.heading)).toEqual(['Key points', 'Decisions', 'Open questions']);
  });
});

describe('what the Copy button copies', () => {
  test('a template’s own headings go into the copied words', () => {
    const text = summaryToPlainText('Customer call', sales, []);
    expect(text).toContain('What the customer wants');
    expect(text).toContain('- Sign up on an old phone');
    expect(text).not.toContain('Key points');
  });

  test('an older note copies exactly as it always did', () => {
    const text = summaryToPlainText('Weekly call', older, []);
    expect(text).toContain('Key points');
    expect(text).toContain('- Something that was said');
    // An empty section is left out, which is what it has always done.
    expect(text).not.toContain('Open questions');
  });
});
