/**
 * A new id for a note, made here rather than by the database.
 *
 * WHY THE APP MAKES IT AT ALL. Pressing Start twice cannot make two notes, because the second
 * one hits the same primary key. `create_note`, `startBot` and `startRecording` all rely on
 * that, and it only works if the id exists before the first call goes out.
 *
 * THE BUG THIS FILE EXISTS FOR, found by the founder on 2026-12-14 on the first recording ever
 * attempted on a real phone: **Cannot read property 'randomUUID' of undefined**. Three places
 * called `globalThis.crypto.randomUUID()`, and one of them carried a comment claiming
 * "crypto.randomUUID is in every browser and on both phone platforms". That was written from
 * memory and it is wrong. React Native's JavaScript engine has no Web Crypto at all:
 * `globalThis.crypto` is undefined, so the read throws before `randomUUID` is ever reached.
 * It broke recording, uploading a file AND sending a bot -- every way of making a note except
 * pasting text.
 *
 * WHY NOTHING CAUGHT IT. Node has had `globalThis.crypto` since Node 19, and every browser has
 * it, so Jest and the browser scripts both ran on a runtime that happened to provide it. The
 * third time in two days that something was true everywhere a test could look and false in the
 * one place that ships. `__tests__/new-id-test.ts` takes `globalThis.crypto` away and asserts
 * this still works, which is the only honest way to test it from here.
 *
 * THE ORDER BELOW. The real thing where it exists, then the standard fallback, then one that
 * needs nothing. The last step is NOT cryptographically secure, and that is a deliberate,
 * checked decision rather than an oversight: a note id is not a secret anywhere in Gyan. Every
 * read is gated by Row Level Security on account membership, every storage path is checked
 * against the account that owns it, and there is no public or anonymous read policy on any
 * table -- so guessing an id gets nobody anything. What the id has to be is unique, and 122
 * random bits is unique.
 *
 * To make even that step cryptographically secure, add `expo-crypto` (`npx expo install
 * expo-crypto`) and prefer `Crypto.randomUUID()` above. It is an Expo module with native code,
 * so it only works in a build made after it was added -- which is why it is not used here, and
 * the only reason.
 */
export function newId(): string {
  const web = globalThis.crypto as Crypto | undefined;

  if (web && typeof web.randomUUID === 'function') return web.randomUUID();

  const bytes = new Uint8Array(16);
  if (web && typeof web.getRandomValues === 'function') {
    web.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
  }

  // The two bytes that make it a version 4 UUID rather than a random string that looks like one.
  // Without them the database's own uuid type still accepts it, but nothing reading it back can
  // tell what sort of id it is.
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;

  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
