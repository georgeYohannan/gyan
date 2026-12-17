/**
 * A stand-in for `expo-sharing`, used by every test automatically. See `__mocks__/expo-print.js`
 * for why these exist at all.
 *
 * `isAvailableAsync` answers TRUE by default, because almost no test is about a device that
 * cannot share -- and `__sharing.available = false` is how the one that is says so. That is the
 * same choice `__mocks__/expo-audio.js` makes about microphone permission.
 */
const state = {
  /** Everything that was shared, in order. */
  shared: [],
  available: true,
  /** Set to make sharing throw. */
  fail: false,
};

function reset() {
  state.shared = [];
  state.available = true;
  state.fail = false;
}

module.exports = {
  __sharing: state,
  __resetSharing: reset,

  async isAvailableAsync() {
    return state.available;
  },
  async shareAsync(url, options) {
    state.shared.push({ url, options });
    if (state.fail) throw new Error('sharing refused');
  },
  getSharedPayloads() {
    return [];
  },
  async getResolvedSharedPayloadsAsync() {
    return [];
  },
  clearSharedPayloads() {},
  useIncomingShare() {
    return {
      sharedPayloads: [],
      resolvedSharedPayloads: [],
      isResolving: false,
      error: null,
      clearSharedPayloads() {},
      refreshSharePayloads() {},
    };
  },
};
