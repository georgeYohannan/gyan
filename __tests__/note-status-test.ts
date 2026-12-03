import {
  BOT_LIVE_STATUSES,
  STATUSES,
  WORKING_STATUSES,
  isWorking,
} from '@/components/ui/status-badge';
import { STATUS_FROM_DB as FROM_DB_LIST } from '@/lib/notes';
import { STATUS_TO_DB } from '@/lib/notes-search';
import { STATUS_FROM_DB as FROM_DB_NOTE } from '@/lib/transcripts';

/**
 * The eleventh status, and the rules about it that cost real money when they are wrong.
 *
 * A calendar booking made on Thursday for Monday used to be written down as 'joining'. Two things
 * followed from that one word: Home believed a call was being joined and asked the server for news
 * about it all weekend, and the bot-hour cap reserved a full-length meeting for four days -- see
 * the header of supabase/migrations/20261204100000_bot_hours.sql.
 */
describe('Scheduled: a meeting that has not happened yet', () => {
  test('is a status the app knows', () => {
    expect(STATUSES).toContain('Scheduled');
  });

  test('is NOT work in progress, so no screen polls it', () => {
    // The whole point. If this ever flips, Home goes back to asking for news about a meeting that
    // is days away, every few seconds, for as long as the tab is open.
    expect(WORKING_STATUSES).not.toContain('Scheduled');
    expect(isWorking('Scheduled')).toBe(false);
  });

  test('offers no Stop recording, because nothing is recording', () => {
    // A booking is cancelled from Upcoming meetings. That is a different act from making a bot
    // already sitting in a call get out of it.
    expect(BOT_LIVE_STATUSES).not.toContain('Scheduled');
  });

  test('every other status is still work in progress', () => {
    // Guards the opposite mistake: leaving a real working state out of the list, which would make
    // a note that IS being made look finished and never update itself.
    const settled: readonly string[] = ['Scheduled', 'Ready', 'Failed'];
    for (const status of STATUSES) {
      expect(isWorking(status)).toBe(!settled.includes(status));
    }
  });
});

/**
 * Gyan holds the same lower-case-to-Title-Case map in three places: the notes list, the note page
 * and (inverted) the search filters. Adding a status means editing all three, and the third is
 * the one that gets forgotten -- a note would then quietly show as "Queued" for ever.
 */
describe('the three copies of the status map agree', () => {
  test('the list and the note page map every status the same way', () => {
    expect(FROM_DB_NOTE).toEqual(FROM_DB_LIST);
  });

  test('every status can go to the database and come back unchanged', () => {
    for (const status of STATUSES) {
      const stored = STATUS_TO_DB[status];
      expect(typeof stored).toBe('string');
      expect(FROM_DB_LIST[stored]).toBe(status);
    }
  });

  test('neither map carries a status the app does not know', () => {
    for (const shown of Object.values(FROM_DB_LIST)) {
      expect(STATUSES).toContain(shown);
    }
    expect(Object.keys(FROM_DB_LIST).sort()).toEqual(Object.values(STATUS_TO_DB).sort());
  });

  test('scheduled is spelled the same on both sides', () => {
    expect(STATUS_TO_DB.Scheduled).toBe('scheduled');
    expect(FROM_DB_LIST.scheduled).toBe('Scheduled');
  });
});
