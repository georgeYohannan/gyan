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
 */
const state = {
  /** Every call, so a test can assert what was handed to the print engine. */
  calls: [],
  /** The uri the stand-in says it wrote. Deliberately NOT the name the caller wanted. */
  uri: 'file:///stand-in/print/3f9c1a2b.pdf',
  /** Set to make printing throw, standing in for an engine that refused. */
  fail: false,
};

function reset() {
  state.calls = [];
  state.uri = 'file:///stand-in/print/3f9c1a2b.pdf';
  state.fail = false;
}

module.exports = {
  __print: state,
  __resetPrint: reset,

  Orientation: { portrait: 'portrait', landscape: 'landscape' },

  async printToFileAsync(options) {
    state.calls.push({ what: 'printToFileAsync', options });
    if (state.fail) throw new Error('the print engine refused');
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
