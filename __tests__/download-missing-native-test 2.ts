/**
 * What a phone does when the app it is running was built BEFORE exporting existed.
 *
 * WHAT HAPPENED ON 2026-12-19. `expo-print` and `expo-sharing` are NATIVE: their JavaScript is
 * only a doorway to code compiled into the installed app, and asking for one that was not
 * compiled in throws the moment it is IMPORTED. src/lib/download.ts imported both at the top of
 * the file, the note screen reaches download.ts through export-dialog.tsx, and so an iPhone and
 * an Android phone -- both running development builds made on 12 and 14 December, three days
 * before those two packages were added -- could not open a NOTE. Not export one: open one. The
 * iPhone said `Cannot find native module 'ExpoPrint'`; Android said `Cannot read property
 * 'ErrorBoundary' of undefined`, which is Expo Router asking a screen that never loaded for its
 * error handler, and reads like a different bug entirely.
 *
 * A new build is what makes exporting WORK. This file is about the other half: that one missing
 * native part can only break the thing that needs it.
 *
 * WHY THIS IS A FILE OF ITS OWN. Pretending a package is missing means `jest.doMock` and a
 * module registry reset, and a registry reset reaches every other test in the same file --
 * including the ones in __tests__/download-test.ts that need the real stand-ins. Keeping the
 * two apart is cheaper than keeping them from interfering.
 *
 * AND WHY NO TEST CAUGHT IT. `__mocks__/expo-print.js` stands in for the real module
 * automatically, so under Jest the import has always succeeded. That mock was written because
 * the real module throws on import -- the very fault below -- and it hid it everywhere else.
 */

/** The error the real module throws inside an app it was never compiled into. */
function missing(name: 'ExpoPrint' | 'ExpoSharing') {
  return () => {
    throw new Error(`Cannot find native module '${name}'`);
  };
}

/**
 * Loads a fresh copy of download.ts with one of the two native packages unavailable.
 *
 * Only the named one is replaced; the other keeps the stand-in from `__mocks__`, which is how
 * a real phone fails too -- one package compiled in, the other not.
 */
function loadWithout(which: 'expo-print' | 'expo-sharing') {
  jest.resetModules();
  jest.doMock(which, missing(which === 'expo-print' ? 'ExpoPrint' : 'ExpoSharing'));
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return require('@/lib/download') as typeof import('@/lib/download');
}

afterEach(() => {
  jest.dontMock('expo-print');
  jest.dontMock('expo-sharing');
  jest.resetModules();
});

describe('loading the file at all', () => {
  /**
   * THE BUG ITSELF. Everything else here is about the message; this is about the note screen
   * existing. If this throws, a note cannot be opened.
   */
  test('download.ts loads with the print engine missing', () => {
    expect(() => loadWithout('expo-print')).not.toThrow();
  });

  test('download.ts loads with the share sheet missing', () => {
    expect(() => loadWithout('expo-sharing')).not.toThrow();
  });
});

describe('what the person is told', () => {
  test('asking for a PDF says the app is too old, rather than nothing at all', async () => {
    const download = loadWithout('expo-print');

    await expect(download.printDocument('<html></html>', 'Weekly team call.pdf')).resolves.toEqual({
      ok: false,
      message: download.MESSAGES.tooOld,
    });
  });

  test('saving a Word or Markdown file says the same', async () => {
    const download = loadWithout('expo-sharing');

    await expect(
      download.saveFile({ name: 'notes.md', bytes: '# Weekly team call', mimeType: 'text/markdown' }),
    ).resolves.toEqual({ ok: false, message: download.MESSAGES.tooOld });
  });

  /**
   * "Try again in a moment" is what a person is told when the print engine refused and trying
   * again might work. Nothing anybody can do in a moment compiles a native module, so telling
   * them that here would send them round a loop for ever. The two messages must differ, and the
   * right one has to name the way out.
   */
  test('it does not say "try again in a moment", because trying again cannot work', () => {
    const download = loadWithout('expo-print');

    expect(download.MESSAGES.tooOld).not.toBe(download.MESSAGES.problem);
    expect(download.MESSAGES.tooOld.toLowerCase()).toContain('install');
  });
});
