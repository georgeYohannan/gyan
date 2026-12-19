/**
 * Real names instead of "Speaker 1" (prompt 21).
 *
 * The transcript rows are never rewritten, so every one of these is about putting a name ON
 * words that still say the label underneath. That makes the word-boundary rule load-bearing
 * rather than tidy: "Speaker 1" sits inside "Speaker 10".
 */
import fs from 'fs';
import path from 'path';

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

/**
 * Suggesting names from a calendar, WITHOUT STORING ANY OF IT.
 *
 * Gyan's privacy policy says it keeps no calendar content at all -- not a title, not an
 * attendee, not a link -- and that promise is kept by not having a column to break it with.
 * This reads the source and insists on that, which is the only version of the claim that stays
 * true when somebody adds a feature next month.
 */
describe('a calendar name is read live and never written down', () => {
  const root = path.join(__dirname, '..');
  const read = (file: string) => fs.readFileSync(path.join(root, file), 'utf8');

  test('NO MIGRATION ANYWHERE MENTIONS AN ATTENDEE, once the comments are taken out', () => {
    const sql = fs
      .readdirSync(path.join(root, 'supabase/migrations'))
      .map((f) => read(`supabase/migrations/${f}`))
      .join('\n');
    // The word appears in the COMMENTS at length, saying why there is no column for one. With
    // the comments stripped, nothing should be left -- no column, no index, no function, no
    // check. The same trick the test that keeps Recall.ai's name in one file uses.
    const code = sql
      .split('\n')
      .map((line) => line.replace(/--.*$/, ''))
      .join('\n');
    expect(code.toLowerCase()).not.toContain('attendee');
  });

  test('the function that reads them hands back NAMES and never an address', () => {
    const pipeline = read('supabase/functions/calendar/pipeline.ts');
    const fn = pipeline.slice(
      pipeline.indexOf('export async function attendeeNamesForEvent'),
      pipeline.indexOf('export async function listUpcoming'),
    );
    expect(fn).toContain('person.name');
    // An address is calendar content and has no business leaving that function.
    expect(fn).not.toContain('person.email');
  });

  test('and it writes nothing: no insert, no update, no rpc', () => {
    const pipeline = read('supabase/functions/calendar/pipeline.ts');
    const fn = pipeline.slice(
      pipeline.indexOf('export async function attendeeNamesForEvent'),
      pipeline.indexOf('export async function listUpcoming'),
    );
    for (const write of ['.insert(', '.update(', '.upsert(', '.rpc(']) {
      expect(fn).not.toContain(write);
    }
  });

  test('the app asks about ONE NOTE and nothing else', () => {
    const lib = read('src/lib/speaker-names.ts');
    const fn = lib.slice(lib.indexOf('export async function calendarAttendeeNames'), lib.indexOf('THE ONE FORMATTER'));
    expect(fn).toContain('meeting_id: meetingId');
    // No account, no calendar, no address travels with the question.
    expect(fn).not.toContain('account');
    expect(fn).not.toContain('email');
  });

  test('a failure is an empty list, never an error on the screen', () => {
    const lib = read('src/lib/speaker-names.ts');
    const fn = lib.slice(lib.indexOf('export async function calendarAttendeeNames'), lib.indexOf('THE ONE FORMATTER'));
    // A suggestion that could not be fetched must never stop somebody typing a name themselves.
    expect(fn).toContain('return [];');
    expect(fn).toContain('catch');
  });
});
