/**
 * Making a note id, tested on a runtime that has no Web Crypto -- which is what a phone is.
 *
 * WHY THIS FILE EXISTS. On 2026-12-14 the founder's first recording on a real phone died with
 * **Cannot read property 'randomUUID' of undefined**. Three places called
 * `globalThis.crypto.randomUUID()`, and React Native's engine has no `globalThis.crypto` at
 * all, so the read threw before `randomUUID` was reached. It broke recording, uploading a file
 * and sending a bot -- every way of making a note except pasting text.
 *
 * Nothing caught it because Node has had `globalThis.crypto` since Node 19 and every browser
 * has it, so Jest and the browser scripts both ran somewhere it happened to exist. The only
 * honest way to test this from here is to take it away, which is what these tests do.
 */
import { readdirSync, readFileSync, statSync } from 'fs';
import { join } from 'path';

import { newId } from '@/lib/new-id';

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

/** Puts `globalThis.crypto` back exactly as it was, whatever a test did to it. */
const original = Object.getOwnPropertyDescriptor(globalThis, 'crypto');

function setCrypto(value: unknown) {
  Object.defineProperty(globalThis, 'crypto', {
    value,
    configurable: true,
    writable: true,
  });
}

afterEach(() => {
  if (original) Object.defineProperty(globalThis, 'crypto', original);
  else delete (globalThis as { crypto?: unknown }).crypto;
});

describe('on a runtime that has Web Crypto, such as a browser', () => {
  test('it is a version 4 uuid', () => {
    expect(newId()).toMatch(UUID_V4);
  });

  test('and it really uses it rather than the fallback', () => {
    const fake = jest.fn(() => '11111111-1111-4111-8111-111111111111');
    setCrypto({ randomUUID: fake });
    expect(newId()).toBe('11111111-1111-4111-8111-111111111111');
    expect(fake).toHaveBeenCalledTimes(1);
  });
});

/**
 * THE TEST THE BUG EXISTED FOR. Reverting `src/lib/new-id.ts` to
 * `return globalThis.crypto.randomUUID()` makes this throw the founder's exact error.
 */
describe('on a PHONE, where there is no Web Crypto at all', () => {
  test('it still hands back a version 4 uuid instead of throwing', () => {
    setCrypto(undefined);
    expect(newId()).toMatch(UUID_V4);
  });

  test('a thousand of them are all different', () => {
    setCrypto(undefined);
    const seen = new Set<string>();
    for (let i = 0; i < 1000; i++) seen.add(newId());
    expect(seen.size).toBe(1000);
  });

  test('every one of them is well formed, not just the first', () => {
    setCrypto(undefined);
    for (let i = 0; i < 200; i++) expect(newId()).toMatch(UUID_V4);
  });
});

describe('on an older browser that has getRandomValues but not randomUUID', () => {
  test('it fills the bytes itself and still makes a uuid', () => {
    const fill = jest.fn((a: Uint8Array) => {
      for (let i = 0; i < a.length; i++) a[i] = i * 7;
      return a;
    });
    setCrypto({ getRandomValues: fill });
    expect(newId()).toMatch(UUID_V4);
    expect(fill).toHaveBeenCalledTimes(1);
  });

  test('and a crypto object with neither one is not trusted either', () => {
    setCrypto({});
    expect(newId()).toMatch(UUID_V4);
  });
});

/**
 * THE RULE, enforced rather than remembered.
 *
 * The same mistake was in three files, which is what a rule is for. Every id comes from
 * `newId()`; nothing else in the app touches `globalThis.crypto`, because the next person to
 * need a random id will not have read any of the above.
 */
describe('nothing else in the app reaches for Web Crypto', () => {
  const SRC = join(__dirname, '..', 'src');
  const ALLOWED = join('lib', 'new-id.ts');

  function walk(dir: string): string[] {
    return readdirSync(dir).flatMap((name) => {
      const full = join(dir, name);
      if (statSync(full).isDirectory()) return walk(full);
      return /\.tsx?$/.test(name) ? [full] : [];
    });
  }

  test('only new-id.ts mentions crypto.randomUUID or getRandomValues', () => {
    const offenders = walk(SRC).filter((file) => {
      if (file.endsWith(ALLOWED)) return false;
      const source = readFileSync(file, 'utf8');
      return /\bcrypto\s*\.\s*(randomUUID|getRandomValues)|globalThis\.crypto/.test(source);
    });
    expect(offenders.map((f) => f.replace(SRC, 'src'))).toEqual([]);
  });
});
