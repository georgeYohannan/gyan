/**
 * The two copies of the zip writer must make byte-for-byte identical files.
 *
 * WHY THERE ARE TWO. `supabase/functions/_shared/zip.ts` runs in Deno and builds the "download
 * everything" file; `src/lib/zip.ts` runs on a phone and in a browser and builds a Word
 * document, because a .docx is a zip of XML. A Deno function is bundled from
 * supabase/functions and cannot import out of it, and pulling server code into the app's bundle
 * would tie a phone release to a change made for a server.
 *
 * So the duplication is deliberate, and this file is what makes it safe: the only thing wrong
 * with two copies is that they drift, and a test that compares their output catches that on the
 * day rather than the month somebody notices Word will not open an export.
 */
import { crc32 as appCrc, makeZip as appZip, safeZipName as appSafeName } from '@/lib/zip';
import {
  crc32 as serverCrc,
  makeZip as serverZip,
  safeZipName as serverSafeName,
} from '../supabase/functions/_shared/zip';

const AT = new Date('2026-12-16T09:30:00Z');

function bytes(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

describe('the app and the server build the same zip', () => {
  test.each([
    ['one small text file', [{ name: 'hello.txt', bytes: bytes('hello'), at: AT }]],
    [
      'the files a Word document is made of',
      [
        { name: '[Content_Types].xml', bytes: bytes('<Types/>'), at: AT },
        { name: '_rels/.rels', bytes: bytes('<Relationships/>'), at: AT },
        { name: 'word/document.xml', bytes: bytes('<document/>'), at: AT },
      ],
    ],
    ['an empty file', [{ name: 'empty.txt', bytes: new Uint8Array(0), at: AT }]],
    [
      'words that are not English',
      [{ name: 'hindi.txt', bytes: bytes('हमने कीमत चालीस रखने का फैसला किया'), at: AT }],
    ],
    ['no files at all', []],
  ])('%s', (_what, entries) => {
    const fromApp = appZip(entries);
    const fromServer = serverZip(entries);
    expect(Array.from(fromApp)).toEqual(Array.from(fromServer));
    // And it really is a zip: "PK" at the front.
    if (entries.length > 0) {
      expect(fromApp[0]).toBe(0x50);
      expect(fromApp[1]).toBe(0x4b);
    }
  });

  test('the checksum agrees too', () => {
    for (const text of ['', 'a', 'hello world', 'हमने कीमत', '😀']) {
      expect(appCrc(bytes(text))).toBe(serverCrc(bytes(text)));
    }
  });

  test('and so does the name cleaning', () => {
    for (const name of ['word/document.xml', '../../etc/passwd', 'a b/c.txt', '', 'x'.repeat(300)]) {
      expect(appSafeName(name)).toBe(serverSafeName(name));
    }
  });
});
