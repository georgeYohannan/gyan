// Signing a request to an S3-compatible store, by hand.
//
// WHY BY HAND AND NOT WITH AMAZON'S OWN LIBRARY. `@aws-sdk/client-s3` is tens of megabytes and
// pulls in a large part of the AWS SDK; a server function that wakes up, copies some files and
// goes back to sleep would spend most of its life loading it. All that is needed here is one
// signed PUT and one signed HEAD, and the signing rules for those are short and fixed. This is
// about seventy lines and has no dependencies at all.
//
// WHAT IT IS FOR. Copying customers' recordings out of Supabase Storage to somewhere Supabase
// does not control, because Supabase's own backups page says, on every plan:
//
//     "Database backups do not include objects you store via the Storage API."
//
// So a restore brings back the row that says a recording exists and the recording itself stays
// deleted -- which is worse than a clean failure, because the app then shows a note with a player
// that cannot play. See docs/runbook.md.
//
// It is written against Cloudflare R2, which speaks the S3 protocol, but there is nothing
// Cloudflare-specific in here: any S3-compatible store works by changing the endpoint.

/**
 * HMAC-SHA256 with a raw-bytes key, which is what the signing chain needs.
 *
 * The `Uint8Array<ArrayBuffer>` rather than a plain `Uint8Array` is not decoration. Since
 * TypeScript 5.7 a bare Uint8Array may sit on a SharedArrayBuffer, which the Web Crypto
 * functions will not accept, so the plain type no longer satisfies them. Naming the buffer is
 * how the compiler is told these are ordinary arrays -- the alternative being a cast, which
 * would silence the question rather than answer it.
 */
type Bytes = Uint8Array<ArrayBuffer>;

async function hmac(key: Bytes, message: string): Promise<Bytes> {
  const imported = await crypto.subtle.importKey('raw', key, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return new Uint8Array(await crypto.subtle.sign('HMAC', imported, new TextEncoder().encode(message)));
}

function hex(bytes: Bytes): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function sha256Hex(body: Bytes | string): Promise<string> {
  const bytes = typeof body === 'string' ? new TextEncoder().encode(body) : body;
  return hex(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)));
}

export type S3Target = {
  /** e.g. https://<account id>.r2.cloudflarestorage.com */
  endpoint: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  /** R2 uses 'auto'. A real AWS bucket would name its region. */
  region: string;
};

/**
 * Builds a signed request for one object.
 *
 * Path style (`/<bucket>/<key>`) rather than virtual-host style, because R2's endpoint is per
 * account rather than per bucket and path style is what it documents.
 *
 * Every path segment is encoded separately, so that a key containing a slash keeps its slashes --
 * Gyan's storage keys look like `<account>/<note>/<file>.webm`, and encoding the whole key in one
 * go would turn those into %2F and quietly write one object with a very strange name.
 */
export async function signedRequest(
  target: S3Target,
  method: 'PUT' | 'HEAD' | 'GET',
  key: string,
  body?: Bytes,
  contentType?: string,
): Promise<Request> {
  const endpoint = target.endpoint.replace(/\/+$/, '');
  const host = new URL(endpoint).host;
  const encodedKey = key.split('/').map(encodeURIComponent).join('/');
  const canonicalPath = `/${encodeURIComponent(target.bucket)}/${encodedKey}`;
  const url = `${endpoint}${canonicalPath}`;

  const now = new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const dateStamp = amzDate.slice(0, 8);
  const payloadHash = await sha256Hex(body ?? '');

  // Only these are signed. Adding more means signing more, and nothing here needs more.
  const headers: Record<string, string> = {
    host,
    'x-amz-content-sha256': payloadHash,
    'x-amz-date': amzDate,
  };
  if (contentType) headers['content-type'] = contentType;

  const names = Object.keys(headers).sort();
  const canonicalHeaders = names.map((n) => `${n}:${headers[n].trim()}\n`).join('');
  const signedHeaders = names.join(';');

  const canonicalRequest = [
    method,
    canonicalPath,
    '', // no query string on any request this makes
    canonicalHeaders,
    signedHeaders,
    payloadHash,
  ].join('\n');

  const scope = `${dateStamp}/${target.region}/s3/aws4_request`;
  const stringToSign = [
    'AWS4-HMAC-SHA256',
    amzDate,
    scope,
    await sha256Hex(canonicalRequest),
  ].join('\n');

  // The four-step key derivation the protocol specifies. Each step narrows what the resulting
  // key can be used for: this day, this region, this service, this kind of request.
  const kDate = await hmac(new TextEncoder().encode(`AWS4${target.secretAccessKey}`), dateStamp);
  const kRegion = await hmac(kDate, target.region);
  const kService = await hmac(kRegion, 's3');
  const kSigning = await hmac(kService, 'aws4_request');
  const signature = hex(await hmac(kSigning, stringToSign));

  return new Request(url, {
    method,
    headers: {
      ...headers,
      Authorization:
        `AWS4-HMAC-SHA256 Credential=${target.accessKeyId}/${scope}, ` +
        `SignedHeaders=${signedHeaders}, Signature=${signature}`,
    },
    body: body as BodyInit | undefined,
  });
}

/** Reads the store's settings, or says plainly that the backup is switched off. */
export function targetFromEnv(env: { get(name: string): string | undefined }): S3Target | null {
  const endpoint = env.get('BACKUP_S3_ENDPOINT');
  const bucket = env.get('BACKUP_S3_BUCKET');
  const accessKeyId = env.get('BACKUP_S3_ACCESS_KEY_ID');
  const secretAccessKey = env.get('BACKUP_S3_SECRET_ACCESS_KEY');
  if (!endpoint || !bucket || !accessKeyId || !secretAccessKey) return null;
  return { endpoint, bucket, accessKeyId, secretAccessKey, region: env.get('BACKUP_S3_REGION') || 'auto' };
}
