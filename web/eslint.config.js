import js from '@eslint/js';
import query from '@tanstack/eslint-plugin-query';
import checkFile from 'eslint-plugin-check-file';
import a11y from 'eslint-plugin-jsx-a11y-x';
import reactHooks from 'eslint-plugin-react-hooks';
import sonarjs from 'eslint-plugin-sonarjs';
import { defineConfig } from 'eslint/config';
import tseslint from 'typescript-eslint';

// Las reglas del negocio reciben la hora, los identificadores y el azar: así una prueba siempre da lo mismo.
const nonDeterministic = [
  { object: 'Date', property: 'now', message: 'Receive the time instead.' },
  { object: 'Math', property: 'random', message: 'Receive the value instead.' },
  { object: 'crypto', property: 'randomUUID', message: 'Receive the id instead.' },
];

// Todo lo que lee una persona sale de los archivos *.texts.ts.
const looseTexts = [
  { selector: 'JSXText[value=/[a-z]/i]', message: 'Take the text from a *.texts.ts file.' },
  {
    selector: 'JSXAttribute[name.name=/^(alt|title|label|placeholder|aria-label)$/] > Literal[value=/[a-z]/i]',
    message: 'Take the text from a *.texts.ts file.',
  },
];

const onlyThroughHooks = 'Use a hook of the feature: components and pages do not call the API.';

export default defineConfig(
  { ignores: ['dist', 'coverage', 'playwright-report', 'test-results'] },
  {
    files: ['**/*.{ts,tsx}'],
    extends: [
      js.configs.recommended,
      tseslint.configs.strictTypeChecked,
      tseslint.configs.stylisticTypeChecked,
      sonarjs.configs.recommended,
      reactHooks.configs.flat.recommended,
      a11y.configs.strict,
      query.configs['flat/recommended-strict'],
    ],
    plugins: { 'check-file': checkFile },
    languageOptions: { parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname } },
    linterOptions: { reportUnusedDisableDirectives: 'error' },
    rules: {
      'no-console': 'error',
      'max-lines': ['error', 400],
      'max-lines-per-function': ['error', 50],
      'max-params': ['error', 4],
      'max-depth': ['error', 3],
      complexity: ['error', 10],
      'sonarjs/cognitive-complexity': ['error', 15],
      'react-hooks/exhaustive-deps': 'error',
      'no-restricted-globals': ['error', { name: 'fetch', message: 'Use requestApi, from shared/services.' }],
      'no-restricted-syntax': ['error', ...looseTexts],
      '@typescript-eslint/switch-exhaustiveness-check': ['error', { considerDefaultExhaustiveForUnions: false }],
      '@typescript-eslint/consistent-type-imports': 'error',
      // React Router corta la navegación con una respuesta: `throw redirect(…)`.
      '@typescript-eslint/only-throw-error': ['error', { allow: [{ from: 'lib', name: 'Response' }] }],
      '@typescript-eslint/restrict-template-expressions': ['error', { allowNumber: true }],
      // React espera `void` donde se le puede dar una función asíncrona, como en `onSubmit`.
      '@typescript-eslint/no-misused-promises': ['error', { checksVoidReturn: { attributes: false } }],
      '@typescript-eslint/naming-convention': [
        'error',
        { selector: 'typeLike', format: ['PascalCase'] },
        { selector: 'function', format: ['camelCase', 'PascalCase'] },
        { selector: 'variable', modifiers: ['const', 'global'], format: ['camelCase', 'UPPER_CASE'] },
        { selector: 'variable', format: ['camelCase'] },
        {
          selector: 'variable',
          types: ['boolean'],
          format: ['PascalCase'],
          prefix: ['is', 'has', 'can', 'should'],
        },
      ],
      'check-file/filename-naming-convention': [
        'error',
        {
          'src/**/{components,pages,layouts}/**/!(index|icons).{ts,tsx}': 'PASCAL_CASE',
          'src/**/hooks/*.ts': 'CAMEL_CASE',
          'src/**/{constants,focus,guards,model,schemas,services,store,time,types,utils}/*.ts': 'KEBAB_CASE',
        },
        { ignoreMiddleExtensions: true },
      ],
      'check-file/folder-naming-convention': ['error', { '{src,e2e}/**/': 'KEBAB_CASE' }],
    },
  },
  {
    // Aquí `password` es el nombre de un campo y su valor, el texto que se lee al lado.
    files: ['src/**/*.texts.ts'],
    rules: { 'sonarjs/no-hardcoded-passwords': 'off' },
  },
  {
    files: ['src/shared/services/http-client.ts'],
    rules: { 'no-restricted-globals': 'off' },
  },
  {
    files: ['src/**/{components,pages}/**/*.{ts,tsx}'],
    ignores: ['**/tests/**'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            { regex: '^\\./.*service|features/.*service|services/http-client', message: onlyThroughHooks },
            { regex: '\\.service(\\.ts)?$', message: onlyThroughHooks },
          ],
        },
      ],
    },
  },
  {
    files: ['src/features/**/model/**/*.ts'],
    rules: {
      'no-restricted-properties': ['error', ...nonDeterministic],
      'no-restricted-globals': ['error', 'window', 'document', 'localStorage', 'sessionStorage', 'fetch'],
      'no-restricted-syntax': [
        'error',
        { selector: 'NewExpression[callee.name="Date"][arguments.length=0]', message: 'Receive the time instead.' },
        { selector: 'TSUnknownKeyword', message: 'Rules work with validated data.' },
      ],
    },
  },
  {
    files: ['**/tests/**/*.{ts,tsx}', 'e2e/**/*.ts'],
    rules: {
      // En una prueba el texto a la vista es lo que se comprueba.
      'no-restricted-syntax': 'off',
    },
  },
);
