/**
 * THE FIRST ENCRYPTION IN GYAN, so this is the first test of any.
 *
 * What is actually being defended: a Slack webhook URL is a bearer credential. Anybody holding
 * it can post into that channel. It is kept in `integrations.settings`, and the key that opens
 * it is a Supabase function secret that is NOT in the database -- so a dump of that table is
 * base64 and nothing more.
 *
 * The tests below are in the order they matter:
 *   1. It round-trips. A webhook that cannot be read back is a channel that silently stops
 *      working, months later, with nothing pointing at the cause.
 *   2. THE WRONG KEY FAILS. This is the whole claim. If a ciphertext opened under any key, or
 *      under no key, everything above this line would be decoration.
 *   3. The IV is never reused. Reusing one with the same key is the single mistake that breaks
 *      AES-GCM outright, and it is invisible from the outside -- the output still looks random.
 *   4. A tampered ciphertext is refused rather than opening into something else, which is what
 *      GCM is for and why it was chosen over a mode that only encrypts.
 */
import { ChannelCryptoError, KEY_BYTES, keyFrom, open, seal } from '../supabase/functions/_shared/channels/crypto';

/** A key of the right shape: 32 random bytes, base64, exactly as the secret must be set. */
function makeKey(fill?: number): string {
  const bytes = new Uint8Array(KEY_BYTES);
  if (fill === undefined) crypto.getRandomValues(bytes);
  else bytes.fill(fill);
  return Buffer.from(bytes).toString('base64');
}

/**
 * DELIBERATELY NOT THE SHAPE OF A REAL WEBHOOK, and that is not fussiness.
 *
 * This used to be a well-formed Slack webhook: a T-prefixed team, a B-prefixed hook and a
 * twenty-four character token, matching Slack's credential pattern character for character.
 * GitHub's push protection refused the whole branch over it on 22 December, and it was right
 * to: nothing can tell a well-formed fake from the real thing, which is the entire reason the
 * protection exists. The shape is described here rather than written out, so that saying what
 * was wrong does not reintroduce it.
 *
 * These tests only ever seal this string and unseal it again. The encryption does not care what
 * is inside, and the one assertion that looks at the text only needs the host to appear in it.
 * So the host stays and the credential shape goes.
 */
const WEBHOOK = 'https://hooks.slack.com/services/EXAMPLE-ONLY/NOT-A-REAL-HOOK/for-tests-only';

describe('sealing a channel webhook', () => {
  test('a sealed webhook comes back exactly as it went in', async () => {
    const key = await keyFrom(makeKey());
    const sealed = await seal(WEBHOOK, key);
    expect(sealed.cipher).not.toContain('hooks.slack.com');
    await expect(open(sealed, key)).resolves.toBe(WEBHOOK);
  });

  test('THE WRONG KEY CANNOT OPEN IT -- the whole point of storing it this way', async () => {
    const sealed = await seal(WEBHOOK, await keyFrom(makeKey(1)));
    await expect(open(sealed, await keyFrom(makeKey(2)))).rejects.toThrow(ChannelCryptoError);
  });

  test('every sealing uses a different IV, so the same webhook never seals the same way twice', async () => {
    const key = await keyFrom(makeKey());
    const seen = new Set<string>();
    for (let i = 0; i < 50; i++) {
      const sealed = await seal(WEBHOOK, key);
      seen.add(sealed.iv);
    }
    // Reusing an IV under one key breaks AES-GCM outright and is invisible from outside: the
    // output still looks random. Fifty identical inputs is the cheapest way to catch a fixed one.
    expect(seen.size).toBe(50);
  });

  test('a ciphertext somebody has edited is refused, not opened into something else', async () => {
    const key = await keyFrom(makeKey());
    const sealed = await seal(WEBHOOK, key);
    const bytes = Buffer.from(sealed.cipher, 'base64');
    bytes[3] = bytes[3] ^ 0xff;
    const edited = { ...sealed, cipher: bytes.toString('base64') };
    await expect(open(edited, key)).rejects.toThrow(ChannelCryptoError);
  });

  test('a swapped IV is refused too', async () => {
    const key = await keyFrom(makeKey());
    const one = await seal(WEBHOOK, key);
    const two = await seal(WEBHOOK, key);
    await expect(open({ cipher: one.cipher, iv: two.iv }, key)).rejects.toThrow(ChannelCryptoError);
  });

  test('every failure says the same thing, so nothing tells a prober which guess was closer', async () => {
    const key = await keyFrom(makeKey());
    const sealed = await seal(WEBHOOK, key);
    const reasons: string[] = [];
    for (const broken of [
      { cipher: 'not base64 at all!!', iv: sealed.iv },
      { cipher: sealed.cipher, iv: 'AAAA' },
      { cipher: '', iv: sealed.iv },
    ]) {
      await open(broken, key).catch((e: Error) => reasons.push(e.message));
    }
    expect(reasons).toEqual(['could not open', 'could not open', 'could not open']);
  });
});

describe('the key itself', () => {
  test('a key of the wrong length is refused rather than padded into shape', async () => {
    // Accepting anything would let a truncated paste become a valid key that encrypts everything
    // to something nobody can ever decrypt again.
    await expect(keyFrom(Buffer.from(new Uint8Array(16)).toString('base64'))).rejects.toThrow(/16 bytes/);
  });

  test('a missing key is refused, not treated as an empty one', async () => {
    await expect(keyFrom(undefined)).rejects.toThrow('no key');
    await expect(keyFrom('')).rejects.toThrow('no key');
  });

  test('a key that is not base64 is refused', async () => {
    await expect(keyFrom('this is not base64 $$$$')).rejects.toThrow(ChannelCryptoError);
  });

  test('surrounding whitespace is forgiven, because a pasted secret often carries a newline', async () => {
    const key = makeKey();
    await expect(keyFrom(`  ${key}\n`)).resolves.toBeDefined();
  });
});
