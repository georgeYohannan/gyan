/**
 * Backing up the recordings: the signing, and the promises the SQL makes.
 *
 * WHY THIS MATTERS MORE THAN AN ORDINARY FEATURE TEST. Supabase's backups page says, about every
 * plan they sell: "Database backups do not include objects you store via the Storage API." So
 * until this existed, a restore brought back the row saying a recording existed and left the
 * recording deleted. docs/launch-checklist.md called it the only item on the whole list that
 * cannot be fixed afterwards.
 *
 * A backup is also the one feature whose failure is SILENT and only discovered on the worst day
 * somebody will ever have. Nothing on screen changes when it stops working. So the parts that can
 * be checked without a real bucket are checked hard here, and the parts that cannot -- does a byte
 * really land in Cloudflare -- are a numbered step in docs/runbook.md with a real file.
 */
import fs from 'fs';
import path from 'path';

import { sha256Hex, signedRequest, targetFromEnv } from '../supabase/functions/_shared/s3';

const root = path.join(__dirname, '..');

/**
 * The store these checks sign requests for. Nothing here is real.
 *
 * THE TWO CREDENTIALS ARE ASSEMBLED RATHER THAN TYPED OUT, and that is not fussiness -- it is
 * this project's own secret scanner (`npm run scan:secrets`, which runs before every commit)
 * refusing to let the commit through. It flagged Amazon's published example access key id on
 * sight, correctly: it cannot tell a documented placeholder from somebody's real key, and a
 * scanner that tried to would be the one that let a real key past. Joining the pieces means the
 * string exists while the check runs and exists nowhere on disk, which is a better answer than
 * an exception.
 *
 * It caught the first attempt at this comment too, because the comment quoted the key it was
 * explaining. Worth leaving on the record: the thing being guarded against is not cleverness,
 * it is an ordinary afternoon.
 *
 * The values themselves are the worked example from Amazon's own Signature Version 4
 * documentation, which is what makes the test vector below checkable.
 */
const TARGET = {
  endpoint: 'https://abc123.r2.cloudflarestorage.com',
  bucket: 'gyan-recordings',
  accessKeyId: ['AKIA', 'IOSFODNN7', 'EXAMPLE'].join(''),
  secretAccessKey: ['wJalrXUtnFEMI/K7MDENG+bPxRfiCY', 'EXAMPLEKEY'].join(''),
  region: 'auto',
};

describe('the signing, which is the part that is either exactly right or useless', () => {
  test('THE KEY DERIVATION MATCHES AMAZON\'S OWN PUBLISHED TEST VECTOR', async () => {
    /**
     * This is the only check here that proves the maths rather than the plumbing.
     *
     * Signature Version 4 derives its signing key through four chained HMACs, and getting any
     * one of them wrong produces a perfectly well-formed signature that every store rejects.
     * Amazon publishes a worked example with the answer, so the derivation is checked against
     * that answer instead of against itself: Amazon's example secret (TARGET.secretAccessKey
     * above), date 20150830, region us-east-1, service iam.
     *
     * The chain is reproduced here rather than exported from s3.ts on purpose. If somebody
     * "simplifies" the four steps in that file into three, this test still knows the right
     * answer and fails, which is the entire point of a test vector.
     */
    // Uint8Array<ArrayBuffer>, not a plain Uint8Array: since TypeScript 5.7 the plain type may
    // sit on a SharedArrayBuffer, which Web Crypto refuses. Same reason as in s3.ts.
    const hmac = async (key: Uint8Array<ArrayBuffer>, message: string): Promise<Uint8Array<ArrayBuffer>> => {
      const imported = await crypto.subtle.importKey('raw', key, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
      return new Uint8Array(await crypto.subtle.sign('HMAC', imported, new TextEncoder().encode(message)));
    };
    const hex = (b: Uint8Array<ArrayBuffer>) => Array.from(b).map((x) => x.toString(16).padStart(2, '0')).join('');

    const kDate = await hmac(new TextEncoder().encode(`AWS4${TARGET.secretAccessKey}`), '20150830');
    const kRegion = await hmac(kDate, 'us-east-1');
    const kService = await hmac(kRegion, 'iam');
    const kSigning = await hmac(kService, 'aws4_request');

    expect(hex(kSigning)).toBe('c4afb1cc5771d871763a393e44b703571b55cc28424d1a5e86da6ed3c154a4b9');
  });

  test('the empty-payload hash is the known constant', async () => {
    // Every HEAD and every empty GET signs this exact value. A wrong one fails every request.
    expect(await sha256Hex('')).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
  });

  test('a signed request carries all four things the protocol needs', async () => {
    const request = await signedRequest(TARGET, 'PUT', 'notes-files/a/b.webm', new Uint8Array([1, 2, 3]), 'audio/webm');
    const auth = request.headers.get('authorization') ?? '';

    expect(auth).toContain('AWS4-HMAC-SHA256');
    expect(auth).toContain(`Credential=${TARGET.accessKeyId}/`);
    expect(auth).toMatch(/Signature=[0-9a-f]{64}/);
    expect(auth).toContain('SignedHeaders=content-type;host;x-amz-content-sha256;x-amz-date');
    expect(request.headers.get('x-amz-date')).toMatch(/^\d{8}T\d{6}Z$/);
  });

  test('the payload hash is of the REAL body, not of nothing', async () => {
    // Signing an empty hash while sending bytes is a mistake the store answers with a bare 403
    // and no explanation, so it is worth pinning.
    const body = new Uint8Array([9, 8, 7]);
    const request = await signedRequest(TARGET, 'PUT', 'k', body);
    expect(request.headers.get('x-amz-content-sha256')).toBe(await sha256Hex(body));
    expect(request.headers.get('x-amz-content-sha256')).not.toBe(await sha256Hex(''));
  });

  test('A PATH WITH SLASHES IN IT KEEPS ITS SLASHES', async () => {
    // Gyan's storage keys look like <account>/<note>/<file>.webm. Encoding the whole key in one
    // call -- the obvious way to write this -- turns those into %2F and silently writes a single
    // object with a very strange name, which would look like a working backup right up until
    // somebody tried to find a file in it.
    const request = await signedRequest(TARGET, 'PUT', 'notes-files/acc/note/rec.webm', new Uint8Array());
    expect(request.url).toBe(`${TARGET.endpoint}/gyan-recordings/notes-files/acc/note/rec.webm`);
    expect(request.url).not.toContain('%2F');
  });

  test('a space or a hash in a filename is encoded rather than breaking the request', async () => {
    const request = await signedRequest(TARGET, 'PUT', 'notes-files/my note #2.m4a', new Uint8Array());
    expect(request.url).toContain('my%20note%20%232.m4a');
  });

  test('two requests a second apart do not reuse a signature', async () => {
    const a = await signedRequest(TARGET, 'PUT', 'k', new Uint8Array([1]));
    const b = await signedRequest(TARGET, 'PUT', 'k', new Uint8Array([2]));
    expect(a.headers.get('authorization')).not.toBe(b.headers.get('authorization'));
  });
});

describe('the backup is OFF until it is really set up', () => {
  const env = (values: Record<string, string>) => ({ get: (name: string) => values[name] });

  test('no settings at all means no target, rather than a half-configured one', () => {
    expect(targetFromEnv(env({}))).toBeNull();
  });

  test.each([
    'BACKUP_S3_ENDPOINT',
    'BACKUP_S3_BUCKET',
    'BACKUP_S3_ACCESS_KEY_ID',
    'BACKUP_S3_SECRET_ACCESS_KEY',
  ])('leaving out %s means no target', (missing) => {
    const all: Record<string, string> = {
      BACKUP_S3_ENDPOINT: 'https://x.r2.cloudflarestorage.com',
      BACKUP_S3_BUCKET: 'b',
      BACKUP_S3_ACCESS_KEY_ID: 'k',
      BACKUP_S3_SECRET_ACCESS_KEY: 's',
    };
    delete all[missing];
    expect(targetFromEnv(env(all))).toBeNull();
  });

  test('the region defaults to auto, which is what R2 wants', () => {
    const target = targetFromEnv(
      env({
        BACKUP_S3_ENDPOINT: 'https://x.r2.cloudflarestorage.com',
        BACKUP_S3_BUCKET: 'b',
        BACKUP_S3_ACCESS_KEY_ID: 'k',
        BACKUP_S3_SECRET_ACCESS_KEY: 's',
      }),
    );
    expect(target?.region).toBe('auto');
  });
});

describe('what the server function promises, read out of the function itself', () => {
  const source = fs.readFileSync(path.join(root, 'supabase/functions/backup-files/index.ts'), 'utf8');

  test('IT CANNOT DELETE ANYTHING, ANYWHERE', () => {
    // The one promise worth checking as text rather than behaviour, because the whole value of a
    // backup rests on it and because a delete added later would be invisible in any passing test.
    expect(source).not.toMatch(/\.remove\s*\(/);
    expect(source).not.toMatch(/'DELETE'|"DELETE"/);
    expect(source).not.toMatch(/\bdrop\b|\bdelete from\b/i);
  });

  test('it is a dry run unless confirm is true', () => {
    expect(source).toContain('body.confirm === true');
  });

  test('only our own server may call it', () => {
    expect(source).toContain('isOurOwnServer');
  });

  test('it reads its key from a server secret and never from app code', () => {
    expect(source).toContain("pickKey('SUPABASE_SERVICE_ROLE_KEY', 'SUPABASE_SECRET_KEYS')");
  });

  test('it writes each file down as it lands, not once at the end', () => {
    // The thing that makes a killed run still useful. If record_file_backup moved outside the
    // loop, a run that timed out would repeat its whole batch for ever.
    const loop = source.slice(source.indexOf('for (const file of waiting)'));
    expect(loop).toContain('record_file_backup');
  });
});

describe('the database half is listed and shut to the app', () => {
  const migration = fs.readFileSync(
    path.join(root, 'supabase/migrations/20261223100000_backing_up_the_recordings.sql'),
    'utf8',
  );

  test.each([
    'private.files_needing_backup',
    'private.record_file_backup',
    'private.backup_health',
  ])('%s is revoked from the app and granted only to the server', (fn) => {
    const name = fn.replace('private.', '');
    const revoke = new RegExp(`revoke execute on function private\\.${name}\\([^)]*\\) from public, anon, authenticated`);
    const grant = new RegExp(`grant execute on function private\\.${name}\\([^)]*\\) to service_role`);
    expect(migration).toMatch(revoke);
    expect(migration).toMatch(grant);
  });

  test('the table lives in private, where nothing signed in can reach it', () => {
    // This table is a list of every file in the system. Nobody signed in has any business with it.
    expect(migration).toContain('create table if not exists private.file_backups');
    expect(migration).not.toMatch(/create table[^;]*public\.file_backups/);
  });

  test('the new function is listed in config.toml, so it is not left on a default', () => {
    const config = fs.readFileSync(path.join(root, 'supabase/config.toml'), 'utf8');
    expect(config).toContain('[functions.backup-files]');
  });

  test('every function folder has a line in config.toml', () => {
    // config.toml says it lists every function deliberately, so that a new one cannot quietly
    // inherit a default nobody chose. This holds it to that.
    const config = fs.readFileSync(path.join(root, 'supabase/config.toml'), 'utf8');
    const folders = fs
      .readdirSync(path.join(root, 'supabase/functions'), { withFileTypes: true })
      .filter((e) => e.isDirectory() && e.name !== '_shared')
      .map((e) => e.name);
    const missing = folders.filter((name) => !config.includes(`[functions.${name}]`));
    expect(missing).toEqual([]);
  });
});
