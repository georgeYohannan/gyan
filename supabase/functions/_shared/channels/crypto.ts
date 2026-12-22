// THE ONLY PLACE IN GYAN THAT ENCRYPTS ANYTHING.
//
// Every other vendor credential Gyan holds is a server secret -- Deepgram's key, Anthropic's,
// the mailbox password -- which means it lives in Supabase's function secrets and never touches
// the database. The calendar went further and keeps NO token at all: the OAuth callback hands
// the refresh token to the bot service and forgets it in the same function call, so there is
// nothing on the account to leak and nothing to encrypt.
//
// A channel webhook breaks that pattern, and it is worth being clear about why rather than
// reaching for encryption because it sounds careful. A Slack webhook URL is a bearer credential:
// anybody holding it can post into that channel, for as long as it exists. It has to come back
// out of storage every time a note is posted, and there is no third party to hand it to. So it
// is stored, and storing it is the thing that needs defending.
//
// WHAT THIS BUYS AND WHAT IT DOES NOT.
//
// It buys exactly one thing, and it is worth having: THE KEY IS NOT IN THE DATABASE. A dump of
// the `integrations` table -- a backup on somebody's laptop, a snapshot restored into the wrong
// project, an admin reading rows in the dashboard -- yields base64 and nothing else. That is a
// real and common shape of leak, and Supabase's own at-rest encryption does not help with it,
// because a dump is taken through a door that is already past it.
//
// It does NOT protect against somebody who can run Gyan's server functions, because they can ask
// this file to decrypt. It is not a substitute for the row rules, which are what stop one
// account reading another's. It is one layer, honestly described.
//
// AES-256-GCM, because it authenticates as well as encrypts: a ciphertext somebody has edited
// fails to decrypt rather than decrypting into something else. The IV is 12 bytes, random per
// message, and stored beside the ciphertext -- an IV is not a secret, but reusing one with the
// same key is the one mistake that breaks GCM outright, so it is generated per call and never
// derived from anything.

/** A 12-byte IV is what GCM is specified for, and what every implementation agrees on. */
const IV_BYTES = 12;

/** What `CHANNEL_SECRET_KEY` has to be: 32 raw bytes, base64, which is 44 characters. */
export const KEY_BYTES = 32;

export class ChannelCryptoError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ChannelCryptoError';
  }
}

export type Sealed = { cipher: string; iv: string };

function toBase64(bytes: Uint8Array): string {
  let text = '';
  for (const b of bytes) text += String.fromCharCode(b);
  return btoa(text);
}

function fromBase64(text: string): Uint8Array {
  const raw = atob(text);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

/**
 * Turn the secret into a key object.
 *
 * It REFUSES a key of the wrong length rather than padding or hashing one into shape. Accepting
 * anything would mean a half-set secret -- an empty string, a truncated paste -- quietly becoming
 * a valid key that encrypts everything to something nobody can ever decrypt again, and the only
 * symptom would be posting failing months later with no way back to the cause.
 */
export async function keyFrom(secret: string | undefined): Promise<CryptoKey> {
  if (!secret) throw new ChannelCryptoError('no key');
  let raw: Uint8Array;
  try {
    raw = fromBase64(secret.trim());
  } catch {
    throw new ChannelCryptoError('key is not base64');
  }
  if (raw.length !== KEY_BYTES) {
    throw new ChannelCryptoError(`key is ${raw.length} bytes, not ${KEY_BYTES}`);
  }
  return crypto.subtle.importKey('raw', raw as BufferSource, { name: 'AES-GCM' }, false, [
    'encrypt',
    'decrypt',
  ]);
}

/** Encrypt a webhook address. A fresh random IV every single time. */
export async function seal(plain: string, key: CryptoKey): Promise<Sealed> {
  if (!plain) throw new ChannelCryptoError('nothing to seal');
  const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
  const sealed = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: iv as BufferSource },
    key,
    new TextEncoder().encode(plain),
  );
  return { cipher: toBase64(new Uint8Array(sealed)), iv: toBase64(iv) };
}

/**
 * Decrypt one back.
 *
 * Every failure comes out as the same error with no detail, on purpose. The difference between
 * "that is not valid base64", "the tag did not verify" and "the key is wrong" is exactly the kind
 * of thing that tells somebody probing which of their guesses was closer.
 */
export async function open(sealed: Sealed, key: CryptoKey): Promise<string> {
  try {
    const plain = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: fromBase64(sealed.iv) as BufferSource },
      key,
      fromBase64(sealed.cipher) as BufferSource,
    );
    return new TextDecoder().decode(plain);
  } catch {
    throw new ChannelCryptoError('could not open');
  }
}
