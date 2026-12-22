/**
 * A SERVER FUNCTION NEVER USES A SHARED HELPER IT FORGOT TO IMPORT.
 *
 * This test exists because of a real bug. `supabase/functions/calendar/index.ts` used
 * `UUID.test(meetingId)` to check that a note id looked like a note id, and `UUID` was never in
 * its import list. The file type-checked, deployed, and threw `ReferenceError: UUID is not
 * defined` the first time anybody asked for the people who were in a meeting -- a feature that
 * shipped on 2026-12-18 and had therefore never worked at all.
 *
 * WHY NOTHING ELSE CAUGHT IT. `npm run typecheck` runs over `src/`, not over the Deno functions,
 * which import each other by URL-shaped paths TypeScript here is not asked to resolve. Jest only
 * sees a function's file when a test imports it, and `index.ts` files call `Deno.serve` at the
 * top level, so no unit test imports one. The gap is specific and it is permanent: the HTTP entry
 * point of every server function is the one piece of Gyan that nothing executes until a real
 * request arrives.
 *
 * So the check is done by READING. For every helper that `_shared` exports, any function file
 * using that name must either import it or declare its own. A name that is neither is a
 * ReferenceError waiting for a user.
 */
import fs from 'fs';
import path from 'path';

const functionsDir = path.join(__dirname, '..', 'supabase', 'functions');
const sharedDir = path.join(functionsDir, '_shared');

function walk(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const full = path.join(dir, e.name);
    return e.isDirectory() ? walk(full) : [full];
  });
}

/** Comments and string literals out, so a name inside either is not read as a use of it. */
function codeOnly(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/^\s*\/\/.*$/gm, ' ')
    .replace(/'(?:[^'\\\n]|\\.)*'/g, "''")
    .replace(/"(?:[^"\\\n]|\\.)*"/g, '""')
    .replace(/`(?:[^`\\]|\\.)*`/g, '``');
}

/** Every name `_shared` hands out, and the file it comes from. */
function sharedExports(): Map<string, string> {
  const names = new Map<string, string>();
  for (const file of walk(sharedDir).filter((f) => f.endsWith('.ts'))) {
    const code = codeOnly(fs.readFileSync(file, 'utf8'));
    const where = path.relative(functionsDir, file);
    for (const [, name] of code.matchAll(/^export\s+(?:async\s+)?(?:const|let|function|class)\s+([A-Za-z_$][\w$]*)/gm)) {
      names.set(name, where);
    }
  }
  return names;
}

/** Every name a file brings in, from anywhere, however it brings it in. */
function imported(code: string): Set<string> {
  const names = new Set<string>();
  // `import {...} from` and `export {...} from` both bring a name into scope; the second is a
  // re-export, which `recap/settings.ts` uses to hand the mailbox settings on without copying them.
  for (const [, block] of code.matchAll(/(?:import|export)\s*(?:type\s*)?\{([^}]*)\}\s*from/gs)) {
    for (const part of block.split(',')) {
      const name = part.trim().replace(/^type\s+/, '').split(/\s+as\s+/).pop();
      if (name) names.add(name.trim());
    }
  }
  // `import x from`, `import * as x from`, and a plain `const { a, b } = ...` destructure.
  for (const [, name] of code.matchAll(/import\s+(?:\*\s+as\s+)?([A-Za-z_$][\w$]*)\s+from/g)) names.add(name);
  return names;
}

/** Every name a file declares for itself, so its own `UUID` is not called a mistake. */
function declared(code: string): Set<string> {
  const names = new Set<string>();
  const patterns = [
    /(?:^|\s)(?:const|let|var)\s+([A-Za-z_$][\w$]*)/g,
    /(?:^|\s)(?:async\s+)?function\s+([A-Za-z_$][\w$]*)/g,
    /(?:^|\s)(?:class|type|interface|enum)\s+([A-Za-z_$][\w$]*)/g,
    /(?:^|\s)(?:const|let|var)\s*\{([^}]*)\}\s*=/g,
  ];
  for (const pattern of patterns) {
    for (const [, hit] of code.matchAll(pattern)) {
      for (const part of hit.split(',')) {
        const name = part.trim().split(':').pop()?.trim().split(/\s+/)[0];
        if (name && /^[A-Za-z_$][\w$]*$/.test(name)) names.add(name);
      }
    }
  }
  return names;
}

const shared = sharedExports();
const functionFiles = walk(functionsDir)
  .filter((f) => f.endsWith('.ts') && !f.startsWith(sharedDir + path.sep))
  .map((f) => ({ file: path.relative(functionsDir, f), code: codeOnly(fs.readFileSync(f, 'utf8')) }));

describe('every server function imports what it uses', () => {
  test('there are shared helpers and function files to check', () => {
    // So this cannot pass by finding nothing, which is how a reading test dies quietly.
    expect(shared.size).toBeGreaterThan(15);
    expect(functionFiles.length).toBeGreaterThan(20);
    expect(shared.has('UUID')).toBe(true);
  });

  test.each(functionFiles.map(({ file }) => file))('%s', (file) => {
    const entry = functionFiles.find((f) => f.file === file);
    if (!entry) throw new Error(`no such file: ${file}`);
    const { code } = entry;
    const known = new Set([...imported(code), ...declared(code)]);

    const missing: string[] = [];
    for (const [name, from] of shared) {
      if (known.has(name)) continue;
      // Used as a bare identifier: not `o.UUID`, not `UUID:` in an object, not `'UUID'`.
      const used = new RegExp(String.raw`(?<![.\w$])${name}\s*(?![\w$:]|\s*[,}]\s*(?:from|=))`, 'g');
      if (used.test(code)) missing.push(`${name} (exported by ${from})`);
    }

    expect(missing).toEqual([]);
  });
});
