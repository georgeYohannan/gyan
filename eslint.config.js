// What the linter checks, and why this file exists at all.
//
// `npm run lint` has been in package.json and in CLAUDE.md since the first week, described there
// as having "known lint warnings that are not fixed yet". The second security audit (2026-12-22)
// found that it had NEVER RUN: there was no config file, no eslint installed, and nothing in
// package.json pointing at either -- while source files carried `eslint-disable-next-line`
// comments for a linter that was not there. The warnings were not known. There were none, because
// nothing had ever looked.
//
// Flat config, which is what Expo SDK 53 and later use (docs.expo.dev/guides/using-eslint,
// read on 2026-12-22 rather than remembered). `eslint-config-expo/flat` brings the React,
// React Hooks and React Native rules Expo considers the baseline.
const { defineConfig, globalIgnores } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');

module.exports = defineConfig([
  // Built output, the Expo cache, and the stock example app nobody ships.
  globalIgnores(['dist/*', '.expo/*', 'example/*', 'node_modules/*', 'test-results/*']),
  expoConfig,
  {
    // The Deno server functions. They are not bundled into the app and TypeScript deliberately
    // excludes them (tsconfig.json), because they import from URLs and use a `Deno` global that
    // does not exist anywhere else in this project. Linting them with the app's rules reports
    // every import as unresolved and says nothing true.
    ignores: ['supabase/functions/**'],
  },
  {
    // The helper scripts in scripts/ are plain Node, run from a terminal, and were never part of
    // the app. Without this they are linted as if they were browser code, so every one of them
    // reports `__dirname is not defined` -- which is not a finding, it is the config not knowing
    // what kind of file it is looking at. Added 2026-12-23.
    //
    // AND A THING WORTH KNOWING ABOUT `npm run lint` ITSELF, measured on 2026-12-23 rather than
    // assumed: `expo lint` only looks at `src/`. The "178 problems (35 errors, 143 warnings)" in
    // CLAUDE.md is the count for `src/` alone. Nothing in scripts/, __tests__/ or tests/ has ever
    // been looked at by that command -- running eslint over them directly reports a further
    // **64 problems (5 errors, 59 warnings)**, none of them from this round. So the seven
    // `__dirname` errors this block silences were never in the 178 and removing them does not
    // move it. That is a smaller version of exactly what audit-2 found: a lint number everybody
    // quoted that turned out to describe less than everybody thought.
    files: ['scripts/**/*.js'],
    languageOptions: {
      sourceType: 'commonjs',
      globals: { __dirname: 'readonly', __filename: 'readonly', module: 'writable', require: 'readonly', process: 'readonly', console: 'readonly', Buffer: 'readonly' },
    },
  },
]);
