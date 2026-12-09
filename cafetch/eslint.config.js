// https://docs.expo.dev/guides/using-eslint/
const { defineConfig } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');

module.exports = defineConfig([
  expoConfig,
  {
    ignores: ['**/dist/**', '**/backend/**', '**/.expo/**', '**/_expo/**'],
  },
  {
    // These are intentional async data-loading and hydration effects.
    rules: {
      'react-hooks/set-state-in-effect': 'off',
    },
  },
]);
