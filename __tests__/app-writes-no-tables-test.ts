/**
 * THE APP MAY NOT WRITE TO A TABLE. It asks a function instead.
 *
 * WHY THIS EXISTS, and it is worth the paragraph. On 2026-12-21 a migration took the tick
 * permission off the `action_items` table and put it in `tick_action_item()`, for a good reason
 * written out in that file: `done`, `done_at` and `done_by` have to move together, and a column
 * grant cannot make three columns agree. One call site in the app was not moved with it. Ticking
 * a to-do from the note screen then failed for every person on every note, for nine days, until
 * the founder pressed the button on 30 December.
 *
 * NOTHING CAUGHT IT, and the reasons are the interesting part:
 *
 *   - The ~3,700 unit tests did not, because the one covering that code asserted the direct
 *     write and a mock has no permissions to refuse.
 *   - The ~1,300 browser scripts did not, because tests/fixtures/fake-api.ts answers every call
 *     with invented data. A fake server cannot take a grant away.
 *   - The 411 live database checks did not, and SHOULD NOT HAVE: they proved the database was
 *     right, which it was. The database did exactly what it was told.
 *
 * So the gap was never "is the database correct". It was "does the app still believe something
 * about the database that stopped being true". That question is answered by reading the app's own
 * source, which is what this file does. It would have failed on 21 December.
 *
 * It is deliberately a crude text check rather than anything clever. The rule it enforces is
 * crude -- the permission sweep in scripts/db-check already proves that not one table in Gyan is
 * writable by a signed-in person, with the single exception below -- so a crude check is the
 * right shape, and it cannot be defeated by accident.
 */
import fs from 'fs';
import path from 'path';

const root = path.join(__dirname, '..');

/**
 * THE ONE EXCEPTION, and it is a real one rather than an excuse.
 *
 * `profiles` has column-level update permissions -- seven columns on your own row, proved by the
 * live permission sweep -- so writing to it from the app is correct and deliberate. Every other
 * table in Gyan is closed to the app entirely.
 */
const ALLOWED_TABLE = 'profiles';

function sourceFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(full);
    return /\.(ts|tsx)$/.test(entry.name) ? [full] : [];
  });
}

/**
 * Finds `.from('<table>')` followed by a write, allowing for the chain being spread over lines.
 *
 * The window is deliberately generous: a real chain is
 *     .from('action_items').update({ done }).eq('id', id)
 * but prettier will happily break that across four lines, and a check that only looked at one
 * line would have missed the very bug it was written for.
 */
function directWrites(source: string): { table: string; how: string }[] {
  const found: { table: string; how: string }[] = [];
  for (const match of source.matchAll(/\.from\(\s*['"]([a-z_]+)['"]\s*\)([\s\S]{0,200})/g)) {
    const table = match[1];
    const after = match[2];
    // Stop at the end of the statement, so the NEXT call in the file is not read as part of this one.
    const chain = after.split(/;\s*\n|\n\s*\n/)[0];
    const write = /\.(update|insert|upsert|delete)\s*\(/.exec(chain);
    if (write) found.push({ table, how: write[1] });
  }
  return found;
}

describe('the app asks a function; it does not write to a table', () => {
  const files = sourceFiles(path.join(root, 'src'));

  test('there are source files to read, so this cannot pass by finding nothing', () => {
    expect(files.length).toBeGreaterThan(50);
  });

  test('IT CAN SEE THE BUG IT WAS WRITTEN FOR', () => {
    // The exact line that was in src/lib/summaries.ts from 21 to 30 December, including the
    // version prettier would have produced. If this check ever stops matching, it has stopped
    // working, and every test below it would pass for the wrong reason.
    expect(directWrites(`getSupabase().from('action_items').update({ done }).eq('id', id)`)).toEqual([
      { table: 'action_items', how: 'update' },
    ]);
    expect(
      directWrites(`getSupabase()\n  .from('action_items')\n  .update({ done })\n  .eq('id', id)`),
    ).toEqual([{ table: 'action_items', how: 'update' }]);
  });

  test('reading a table is still fine, and is not mistaken for writing', () => {
    expect(directWrites(`.from('action_items').select('id, done').eq('meeting_id', m)`)).toEqual([]);
  });

  test('NO FILE IN src/ WRITES TO ANY TABLE BUT profiles', () => {
    const offences: string[] = [];
    for (const file of files) {
      for (const { table, how } of directWrites(fs.readFileSync(file, 'utf8'))) {
        if (table === ALLOWED_TABLE) continue;
        offences.push(`${path.relative(root, file)} does .${how}() straight to "${table}"`);
      }
    }
    // Printed in full rather than counted, so a failure says which line to fix.
    expect(offences).toEqual([]);
  });

  test('the allowed exception is genuinely used, so the rule is not vacuous', () => {
    // If nothing wrote to profiles any more, ALLOWED_TABLE should be removed rather than left
    // sitting there quietly permitting something nobody does.
    const all = files.flatMap((f) => directWrites(fs.readFileSync(f, 'utf8')));
    expect(all.some((w) => w.table === ALLOWED_TABLE)).toBe(true);
  });
});
