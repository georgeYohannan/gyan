/**
 * The privacy policy says the on and off rows for a calendar meeting are deleted
 * once the meeting is past. purge_calendar_choices() does that delete, and it
 * deletes the moment it is called. The nightly sweep is what has to call it.
 * A dry run must not: this function's promise is that calling it with nothing
 * changes nothing, and the purge has no dry-run switch of its own.
 */
import fs from 'fs';
import path from 'path';

const source = fs.readFileSync(
  path.join(__dirname, '..', 'supabase', 'functions', 'retention', 'index.ts'),
  'utf8',
);

describe('the nightly sweep deletes past calendar choices', () => {
  test('it calls purge_calendar_choices when asked to delete for real', () => {
    const call = source.indexOf("admin.rpc('purge_calendar_choices')");
    expect(call).toBeGreaterThan(-1);
    const before = source.slice(Math.max(0, call - 220), call);
    expect(before).toContain('if (reallyDelete)');
  });

  test('the answer reports how many rows went', () => {
    expect(source).toContain('choices_purged: choicesPurged');
  });
});
