/** @type {import('stylelint').Config} */
export default {
  extends: ['stylelint-config-standard'],
  rules: {
    // bloque, bloque__elemento y bloque--variante
    'selector-class-pattern': [
      '^[a-z]+(-[a-z]+)*(__[a-z]+(-[a-z]+)*)?(--[a-z]+(-[a-z]+)*)?$',
      { message: 'Expected class selector to be block__element--modifier' },
    ],
    'import-notation': 'string',
    // 15.5 px son 0.96875rem.
    'number-max-precision': 5,
    // Los colores salen de tokens.css.
    'color-no-hex': true,
    'color-named': 'never',
    'declaration-no-important': true,
    'selector-max-id': 0,
    'selector-max-specificity': '0,3,1',
  },
  overrides: [{ files: ['src/styles/tokens.css'], rules: { 'color-no-hex': null } }],
};
