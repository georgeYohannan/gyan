/**
 * Handing a finished file to the person, on a PHONE, in a build that carries everything it
 * needs. The other half -- a build too old to carry it -- is
 * __tests__/download-missing-native-test.ts, and the story of why that file exists is at the
 * top of it.
 *
 * There was no test here at all until 2026-12-19, which is how the export path shipped to two
 * phones and opened on neither.
 */
import * as ExpoPrint from 'expo-print';
import * as ExpoSharing from 'expo-sharing';
import fs from 'fs';
import path from 'path';

import { MESSAGES, printDocument, saveFile } from '@/lib/download';

/**
 * The stand-in print engine's own dial, from `__mocks__/expo-print.js`.
 *
 * Reached through a plain import rather than `jest.requireMock`, because the two are not the
 * same object -- the trap written up at the top of __tests__/audio-player-test.tsx.
 */
const print = ExpoPrint as unknown as {
  __print: { calls: { what: string; options: unknown }[]; uri: string; fail: boolean };
  __resetPrint: () => void;
};

/** The stand-in share sheet's dial, from `__mocks__/expo-sharing.js`. */
const sharing = ExpoSharing as unknown as {
  __sharing: {
    shared: { url: string; options: Record<string, unknown> }[];
    available: boolean;
    fail: boolean;
  };
  __resetSharing: () => void;
};

const NAME = 'Weekly team call.pdf';
const HTML = '<html><body>Weekly team call</body></html>';

beforeEach(() => {
  print.__resetPrint();
  sharing.__resetSharing();
});

describe('making a PDF with the phone’s own print engine', () => {
  test('it is rendered and handed to the share sheet', async () => {
    const result = await printDocument(HTML, NAME);

    expect(result).toEqual({ ok: true });
    expect(print.__print.calls).toEqual([{ what: 'printToFileAsync', options: { html: HTML } }]);
    expect(sharing.__sharing.shared).toHaveLength(1);
    expect(sharing.__sharing.shared[0].options.mimeType).toBe('application/pdf');
  });

  /**
   * The print engine names the file itself, so without the move every exported PDF on a phone
   * would reach the share sheet called something like `3f9c1a2b.pdf`.
   */
  test('it is shared under the name the person expects, not the engine’s', async () => {
    await printDocument(HTML, NAME);

    // Decoded, because a file uri escapes the spaces in a meeting’s title.
    expect(decodeURIComponent(sharing.__sharing.shared[0].url)).toContain(NAME);
    expect(sharing.__sharing.shared[0].url).not.toContain('3f9c1a2b');
    expect(sharing.__sharing.shared[0].options.dialogTitle).toBe(NAME);
  });

  test('a device that cannot share is told so, and nothing is printed', async () => {
    sharing.__sharing.available = false;

    await expect(printDocument(HTML, NAME)).resolves.toEqual({
      ok: false,
      message: MESSAGES.cannotShare,
    });
    expect(print.__print.calls).toEqual([]);
  });

  test('a print engine that refuses is a "try again", not a too-old app', async () => {
    print.__print.fail = true;

    await expect(printDocument(HTML, NAME)).resolves.toEqual({
      ok: false,
      message: MESSAGES.problem,
    });
  });
});

describe('writing a Word or Markdown file', () => {
  test('it is written and handed over under its own kind', async () => {
    const result = await saveFile({
      name: 'notes.md',
      bytes: '# Weekly team call',
      mimeType: 'text/markdown',
    });

    expect(result).toEqual({ ok: true });
    expect(sharing.__sharing.shared).toHaveLength(1);
    expect(sharing.__sharing.shared[0].options.mimeType).toBe('text/markdown');
  });

  test('a share sheet that refuses is a "try again"', async () => {
    sharing.__sharing.fail = true;

    await expect(
      saveFile({ name: 'notes.md', bytes: '# Weekly team call', mimeType: 'text/markdown' }),
    ).resolves.toEqual({ ok: false, message: MESSAGES.problem });
  });
});

/**
 * The rule, read off the file itself.
 *
 * No test that RUNS the code can catch this coming back: the moment somebody writes
 * `import * as Print from 'expo-print'` at the top of download.ts again, the stand-in in
 * `__mocks__` makes the import succeed and every test in both files still passes -- which is
 * exactly how the fault reached two phones. Only the source says it.
 */
describe('the rule that keeps it from coming back', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'src', 'lib', 'download.ts'), 'utf8');

  test.each(['expo-print', 'expo-sharing'])('%s is not imported at the top of download.ts', (name) => {
    expect(source).not.toMatch(new RegExp(`^\\s*import[^\\n]*['"]${name}['"]`, 'm'));
  });

  test('both are reached with require() inside a function instead', () => {
    expect(source).toMatch(/require\('expo-print'\)/);
    expect(source).toMatch(/require\('expo-sharing'\)/);
  });
});
