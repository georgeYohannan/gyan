// THE SMALL CRYPTOGRAPHIC PIECES, in one place because there are now two things signing state.
//
// They were written inside `_shared/calendar/oauth.ts` in prompt 15, which was right while the
// calendar was the only thing that needed them. Prompt 22 adds Slack's install flow, which needs
// the identical four functions for the identical reason -- and a second copy of a constant-time
// comparison is exactly the kind of duplicate that rots: one of them gets a "small improvement"
// later and nobody notices the two no longer agree.
//
// Nothing here decides anything. It is HMAC, base64url, and a comparison that does not leak
// where two strings first differ. What is being signed, and what is accepted, stays with the
// feature that signs it.

export async function mac(message: string, secret: string): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  return new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(message)));
}

/** Base64 that survives being a query parameter, so a state needs no further escaping. */
export function base64Url(bytes: Uint8Array): string {
  let text = '';
  for (const b of bytes) text += String.fromCharCode(b);
  return btoa(text).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function fromBase64Url(text: string): Uint8Array {
  const padded = text.replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(padded + '='.repeat((4 - (padded.length % 4)) % 4));
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

/** Constant time for equal-length strings, and no early exit on length either. */
export function sameString(a: string, b: string): boolean {
  const length = Math.max(a.length, b.length);
  let different = a.length ^ b.length;
  for (let i = 0; i < length; i++) {
    different |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  }
  return different === 0;
}
