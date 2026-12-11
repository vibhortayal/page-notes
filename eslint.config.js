// ESLint flat config. Small on purpose: catch real mistakes, no style rules.
const js = require('@eslint/js');
const globals = require('globals');

module.exports = [
  { ignores: ['node_modules/', '.e2e-build/', '.e2e-build-real/', 'playwright-report/', 'test-results/'] },
  js.configs.recommended,
  {
    // Extension code: classic scripts running in pages, the service worker and extension pages.
    files: ['**/*.js'],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'script',
      globals: { ...globals.browser, ...globals.webextensions, ...globals.serviceworker, chrome: 'readonly' }
    },
    rules: {
      'no-empty': ['error', { allowEmptyCatch: false }],
      // A caught error you do not need is fine (and `catch {` would need a newer syntax check).
      'no-unused-vars': ['error', { caughtErrors: 'none' }]
    }
  },
  {
    // lib/*.js also load as Node modules for the unit tests.
    files: ['lib/**/*.js'],
    languageOptions: { globals: { module: 'readonly', require: 'readonly' } }
  },
  {
    // Tests and tooling run in Node.
    files: ['test/**/*.js', 'scripts/**/*.js', 'eslint.config.js', 'playwright.config.js'],
    languageOptions: { globals: { ...globals.node } }
  },
  {
    // e2e tests run snippets inside the extension's service worker (sw.evaluate), where these background.js functions exist.
    files: ['test/e2e/**/*.js'],
    languageOptions: { globals: { syncScripts: 'readonly', openOn: 'readonly', handleInstalled: 'readonly', saveCapsule: 'readonly', fireCapsule: 'readonly', PageNotesTextStore: 'readonly' } }
  }
];
