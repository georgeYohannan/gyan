/**
 * The two pure pieces of the admin screen: turning a number of days into a date, and saying what
 * a code's expiry means in words.
 *
 * Both are here rather than in the screen because they are the parts that can be wrong QUIETLY.
 * A date a day out, or "expires" in front of a date from last month, looks right on screen and
 * is read as true.
 */
import { MESSAGES, MOST_DAYS, expiryFromDays, expiryWords } from '@/lib/admin';

const DAY = 24 * 60 * 60 * 1000;
/** A fixed moment, so "30 days from now" is a number this file can check rather than trust. */
const NOW = Date.parse('2027-01-01T09:00:00.000Z');

describe('expiryFromDays', () => {
  beforeEach(() => {
    jest.spyOn(Date, 'now').mockReturnValue(NOW);
  });
  afterEach(() => {
    jest.restoreAllMocks();
  });

  test('an empty box means the code never expires', () => {
    expect(expiryFromDays('')).toBeUndefined();
    expect(expiryFromDays('   ')).toBeUndefined();
  });

  test('30 is thirty days from now, to the millisecond', () => {
    expect(expiryFromDays('30')).toBe(new Date(NOW + 30 * DAY).toISOString());
  });

  test('1 is the smallest number that works, and 0 is not a number of days', () => {
    expect(expiryFromDays('1')).toBe(new Date(NOW + DAY).toISOString());
    expect(() => expiryFromDays('0')).toThrow(MESSAGES.badExpiry);
  });

  test('two years is allowed and a day more is not', () => {
    expect(expiryFromDays(String(MOST_DAYS))).toBe(new Date(NOW + MOST_DAYS * DAY).toISOString());
    expect(() => expiryFromDays(String(MOST_DAYS + 1))).toThrow(MESSAGES.badExpiry);
  });

  test('a year typed into a days box is refused rather than honoured', () => {
    // THE MISTAKE THIS EXISTS FOR. "2027" in a box labelled days is five and a half years, and
    // nothing on the screen would ever say so. A code meant to last for ever says so by being
    // left empty.
    expect(() => expiryFromDays('2027')).toThrow(MESSAGES.badExpiry);
  });

  test('anything that is not plain digits is refused', () => {
    for (const typed of ['3e2', '-5', '1.5', 'thirty', '30 days', '٣٠']) {
      expect(() => expiryFromDays(typed)).toThrow(MESSAGES.badExpiry);
    }
  });

  test('the answer is always in the future', () => {
    const at = expiryFromDays('365');
    expect(new Date(at!).getTime()).toBeGreaterThan(NOW);
  });
});

describe('expiryWords', () => {
  const say = (at: string) => `on ${at.slice(0, 10)}`;

  beforeEach(() => {
    jest.spyOn(Date, 'now').mockReturnValue(NOW);
  });
  afterEach(() => {
    jest.restoreAllMocks();
  });

  test('no date at all says so plainly', () => {
    expect(expiryWords(undefined, say)).toBe('never expires');
  });

  test('a date still to come is in the present tense', () => {
    expect(expiryWords(new Date(NOW + 10 * DAY).toISOString(), say)).toBe('expires on 2027-01-11');
  });

  test('a date that has gone by is in the PAST tense', () => {
    // The founder scans this list for a code to send somebody. "expires 1 June" in front of a
    // date last year reads as though it still works.
    expect(expiryWords(new Date(NOW - 10 * DAY).toISOString(), say)).toBe('expired on 2026-12-22');
  });

  test('the moment it passes counts as gone', () => {
    expect(expiryWords(new Date(NOW).toISOString(), say)).toBe('expired on 2027-01-01');
  });
});
