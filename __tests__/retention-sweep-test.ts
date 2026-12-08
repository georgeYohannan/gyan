/**
 * @jest-environment node
 */
/**
 * The nightly tidy-up is the only thing that deletes old on/off rows.
 *
 * `purge_calendar_choices` deletes a calendar_choices row a day after its meeting. The privacy
 * policy says that happens by itself. Until the retention sweep called it, nothing did: the
 * function existed, and the sweep called run_retention, release_stale_bots and old_exports
 * and stopped there.
 *
 * A dry run must still change nothing. The SQL has no preview mode — it deletes — so the call
 * belongs inside the confirm check, next to the other deletes.
 */
import fs from 'fs';
import path from 'path';

const src = fs.readFileSync(
  path.join(__dirname, '..', 'supabase/functions/retention/index.ts'),
  'utf8',
);

describe('the retention sweep deletes old meeting choices', () => {
  test('it calls purge_calendar_choices, and only when deletion was asked for', () => {
    const call = src.indexOf("admin.rpc('purge_calendar_choices')");
    expect(call).toBeGreaterThan(-1);

    const confirm = src.indexOf('const reallyDelete = body.confirm === true');
    expect(call).toBeGreaterThan(confirm);

    const before = src.slice(Math.max(0, call - 250), call);
    expect(before).toMatch(/if \(reallyDelete\)/);
    expect(before).toContain('purgeError');
  });

  test('a failure to delete them is not reported as a finished sweep', () => {
    expect(src).toContain("throw new Error('purge_calendar_choices_failed')");
  });
});
