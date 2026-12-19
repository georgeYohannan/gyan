/**
 * Real names instead of "Speaker 1" (prompt 21).
 *
 * The transcript rows are never rewritten, so every one of these is about putting a name ON
 * words that still say the label underneath. That makes the word-boundary rule load-bearing
 * rather than tidy: "Speaker 1" sits inside "Speaker 10".
 */
import { listWithNames, speakerName, withNames } from '@/lib/speaker-names';

describe('the one formatter', () => {
  test('a speaker with no name keeps their label', () => {
    expect(speakerName('Speaker 1', {})).toBe('Speaker 1');
    expect(speakerName('Speaker 2', { 'Speaker 1': 'Priya' })).toBe('Speaker 2');
  });

  test('a speaker with a name shows the name', () => {
    expect(speakerName('Speaker 1', { 'Speaker 1': 'Priya' })).toBe('Priya');
  });

  test('a line with no speaker at all says Speaker, as it always has', () => {
    expect(speakerName(null, {})).toBe('Speaker');
    expect(speakerName(undefined, { 'Speaker 1': 'Priya' })).toBe('Speaker');
  });

  test('a name that is only spaces is ignored rather than drawn as nothing', () => {
    expect(speakerName('Speaker 1', { 'Speaker 1': '   ' })).toBe('Speaker 1');
  });

  test('a missing map is fine, because a shared page may be served without one', () => {
    expect(speakerName('Speaker 1', undefined)).toBe('Speaker 1');
    expect(speakerName('Speaker 1', null)).toBe('Speaker 1');
  });
});

describe('putting names into words Claude already wrote', () => {
  const names = { 'Speaker 1': 'Priya', 'Speaker 2': 'Sam' };

  test('every mention is swapped', () => {
    expect(withNames('Speaker 1 will send it. Speaker 2 will check it.', names)).toBe(
      'Priya will send it. Sam will check it.',
    );
  });

  test('"SPEAKER 10" IS LEFT ALONE WHEN "Speaker 1" IS NAMED', () => {
    // The reason the match is on a word boundary and the longest label goes first. Without it,
    // a meeting with ten speakers would quietly rename the wrong people.
    expect(withNames('Speaker 10 asked and Speaker 1 answered.', names)).toBe('Speaker 10 asked and Priya answered.');
  });

  test('a longer label wins over a shorter one that starts the same way', () => {
    const many = { 'Speaker 1': 'Priya', 'Speaker 12': 'Dev' };
    expect(withNames('Speaker 12 and Speaker 1 spoke.', many)).toBe('Dev and Priya spoke.');
  });

  test('nothing is touched when nobody is named', () => {
    expect(withNames('Speaker 1 will send it.', {})).toBe('Speaker 1 will send it.');
  });

  test('empty words stay empty rather than becoming undefined', () => {
    expect(withNames('', names)).toBe('');
  });

  test('a label with regular-expression characters in it cannot break the swap', () => {
    // A label comes from Deepgram today, but it is text in a column and nothing stops it being
    // anything -- so it is escaped before it becomes a pattern.
    expect(withNames('A (1) said it', { 'A (1)': 'Priya' })).toBe('Priya said it');
  });

  test('a list of lines is swapped the same way', () => {
    expect(listWithNames(['Speaker 1 agreed', 'Speaker 2 did not'], names)).toEqual(['Priya agreed', 'Sam did not']);
  });

  test('a list is handed straight back when nobody is named, not copied', () => {
    const items = ['Speaker 1 agreed'];
    expect(listWithNames(items, {})).toBe(items);
  });
});
