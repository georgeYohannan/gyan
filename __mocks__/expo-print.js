/**
 * A stand-in for `expo-print`, used by every test automatically.
 *
 * Like `__mocks__/expo-audio.js`, this exists because the real module reaches for its native
 * side the moment it is imported, so under Jest the import alone throws -- and that takes down
 * every test file that can reach the note screen, not just the ones about exporting.
 *
 * AS UNHELPFUL AS THE REAL THING. `printToFileAsync` hands back a uri the caller did not
 * choose, which is the real behaviour and the whole reason download.ts moves the file
 * afterwards. Tests drive it through the `__print` handle.
 *
 * AND IT REALLY WRITES THE FILE, into jest-expo's working stand-in for `expo-file-system`.
 * A uri with nothing at it would make the move that follows throw "File does not exist", so
 * the one step this mock exists to set up -- renaming `3f9c1a2b.pdf` to the name the person
 * asked for -- could never have been tested at all.
 */
const { Directory, File, Paths } = require('expo-file-system');

/** Where the stand-in engine writes, which is not where download.ts wants the file to end up. */
const ENGINE_FOLDER = 'stand-in-print';
const ENGINE_NAME = '3f9c1a2b.pdf';

const state = {
  /** Every call, so a test can assert what was handed to the print engine. */
  calls: [],
  /** The uri the stand-in wrote to last. Deliberately NOT the name the caller wanted. */
  uri: null,
  /** Set to make printing throw, standing in for an engine that refused. */
  fail: false,
};

function reset() {
  state.calls = [];
  state.uri = null;
  state.fail = false;
}

/** Writes a stand-in PDF and hands back where it went. */
function writeOne() {
  const folder = new Directory(Paths.cache, ENGINE_FOLDER);
  if (!folder.exists) folder.create({ intermediates: true });
  const file = new File(folder, ENGINE_NAME);
  if (file.exists) file.delete();
  file.create();
  file.write('%PDF-1.4 stand-in');
  return file.uri;
}

module.exports = {
  __print: state,
  __resetPrint: reset,

  Orientation: { portrait: 'portrait', landscape: 'landscape' },

  async printToFileAsync(options) {
    state.calls.push({ what: 'printToFileAsync', options });
    if (state.fail) throw new Error('the print engine refused');
    state.uri = writeOne();
    return { uri: state.uri, numberOfPages: 1 };
  },
  async printAsync(options) {
    state.calls.push({ what: 'printAsync', options });
    if (state.fail) throw new Error('the print engine refused');
  },
  async selectPrinterAsync() {
    return { name: 'Stand-in printer', url: 'ipp://stand-in' };
  },
};
