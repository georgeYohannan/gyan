/**
 * EVERY DOOR A SERVER FUNCTION KNOCKS ON EXISTS, AND IS IN A SCHEMA THE API ACTUALLY SERVES.
 *
 * This test exists because of a real bug, found on 2026-12-31 by a founder trying to back up his
 * recordings for the first time. `backup-files` asked the database for its work through
 * `.schema('private')`, and the Supabase API exposes two schemas: `public` and `graphql_public`.
 * Every call it made came back `PGRST106 Invalid schema: private`. The nightly recordings backup
 * had therefore NEVER COMPLETED A RUN, in either project, since the day it was written.
 *
 * WHY NOTHING CAUGHT IT. `backup-files-test.ts` checks the request signing -- thoroughly, against
 * Amazon's own published vector -- and signing was never the broken part. `edge-doors-test.ts`
 * proves the doors refuse forged callers, so it never makes a call that is meant to succeed.
 * And nothing ran the function end to end, because that needs an off-site store and there was
 * none until tonight. The fault sat in the one line no test looked at.
 *
 * So this reads instead. Two rules, both cheap, both permanent:
 *   1. A server function may only name a schema the API serves.
 *   2. Every `rpc('name')` it calls must exist as `function public.name` in the migrations.
 *
 * Rule 2 is the stronger one: it catches a function calling a door that was renamed, never
 * written, or left in `private` -- which is exactly what happened here.
 */
import fs from 'fs';
import path from 'path';

const functionsDir = path.join(__dirname, '..', 'supabase', 'functions');
const migrationsDir = path.join(__dirname, '..', 'supabase', 'migrations');

const sql = fs
  .readdirSync(migrationsDir)
  .filter((f) => f.endsWith('.sql'))
  .sort()
  .map((f) => fs.readFileSync(path.join(migrationsDir, f), 'utf8'))
  .join('\n');

/** Whitespace flattened, so a grant wrapped over two lines still reads as one statement. */
const flatSql = sql.replace(/\s+/g, ' ');

function walk(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const full = path.join(dir, e.name);
    return e.isDirectory() ? walk(full) : [full];
  });
}

/** Comments out, so a schema name discussed in a comment is not read as a call. */
function codeOnly(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/^\s*\/\/.*$/gm, ' ');
}

const serverFiles = walk(functionsDir).filter((f) => f.endsWith('.ts'));

/** The only schemas Supabase serves over PostgREST. Changing this list is a dashboard setting. */
const EXPOSED = ['public', 'graphql_public'];

describe('a server function can reach everything it calls', () => {
  test('no server function names a schema the API does not expose', () => {
    const offences: string[] = [];
    for (const file of serverFiles) {
      const code = codeOnly(fs.readFileSync(file, 'utf8'));
      for (const m of code.matchAll(/\.schema\('([a-z_]+)'\)/g)) {
        if (!EXPOSED.includes(m[1])) {
          offences.push(`${path.relative(functionsDir, file)} asks for schema '${m[1]}'`);
        }
      }
    }
    expect(offences).toEqual([]);
  });

  test('every rpc a server function calls exists as a function in the public schema', () => {
    const missing: string[] = [];
    for (const file of serverFiles) {
      const code = codeOnly(fs.readFileSync(file, 'utf8'));
      for (const m of code.matchAll(/\.rpc\('([a-z_0-9]+)'/g)) {
        const name = m[1];
        const defined = new RegExp(`create (or replace )?function public\\.${name}\\s*\\(`).test(sql);
        if (!defined) missing.push(`${path.relative(functionsDir, file)} calls rpc('${name}')`);
      }
    }
    expect(missing).toEqual([]);
  });
});

describe('the recordings backup doors', () => {
  const wrapperSql = fs.readFileSync(
    path.join(migrationsDir, '20261231200000_the_backup_could_never_be_called.sql'),
    'utf8',
  );
  const doors: [string, string][] = [
    ['files_needing_backup', 'int'],
    ['record_file_backup', 'uuid, text, bigint, timestamptz, text'],
    ['backup_health', ''],
  ];

  // Every assertion below compares a boolean or a short list. The migrations run to half a
  // megabyte, and a failed `toContain` against all of them prints the lot.
  test.each(doors)('public.%s exists and hands the work to the private one', (name) => {
    expect(new RegExp(`create or replace function public\\.${name}\\s*\\(`).test(wrapperSql)).toBe(true);
    expect(new RegExp(`private\\.${name}\\s*\\(`).test(wrapperSql)).toBe(true);
  });

  test('both the doors and the private work behind them are server-only', () => {
    const missing: string[] = [];
    for (const [name, args] of doors) {
      for (const schema of ['public', 'private']) {
        const revoke = `revoke execute on function ${schema}.${name}(${args}) from public, anon, authenticated;`;
        const grant = `grant execute on function ${schema}.${name}(${args}) to service_role;`;
        if (!flatSql.includes(revoke)) missing.push(`no revoke for ${schema}.${name}`);
        if (!flatSql.includes(grant)) missing.push(`no service_role grant for ${schema}.${name}`);
      }
    }
    expect(missing).toEqual([]);
  });
});
