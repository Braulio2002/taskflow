import js from '@eslint/js';
import checkFile from 'eslint-plugin-check-file';
import sonarjs from 'eslint-plugin-sonarjs';
import { defineConfig } from 'eslint/config';
import tseslint from 'typescript-eslint';

// El dominio y los casos de uso reciben la hora, los identificadores y el azar: así una prueba siempre da lo mismo.
const nonDeterministic = [
  { object: 'Date', property: 'now', message: 'Receive a Clock instead.' },
  { object: 'Math', property: 'random', message: 'Receive the value instead.' },
  { object: 'crypto', property: 'randomUUID', message: 'Receive an IdGenerator instead.' },
];

export default defineConfig(
  { ignores: ['dist', 'coverage'] },
  {
    files: ['**/*.ts'],
    extends: [
      js.configs.recommended,
      tseslint.configs.strictTypeChecked,
      tseslint.configs.stylisticTypeChecked,
      sonarjs.configs.recommended,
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
      '@typescript-eslint/switch-exhaustiveness-check': ['error', { considerDefaultExhaustiveForUnions: false }],
      '@typescript-eslint/consistent-type-imports': 'error',
      '@typescript-eslint/naming-convention': [
        'error',
        { selector: 'typeLike', format: ['PascalCase'] },
        { selector: 'function', format: ['camelCase'] },
        { selector: 'variable', modifiers: ['const', 'global'], format: ['camelCase', 'UPPER_CASE'] },
        { selector: 'variable', format: ['camelCase'] },
        {
          selector: 'variable',
          types: ['boolean'],
          format: ['PascalCase'],
          prefix: ['is', 'has', 'can', 'should'],
        },
      ],
      'check-file/filename-naming-convention': ['error', { '**/*.ts': 'KEBAB_CASE' }, { ignoreMiddleExtensions: true }],
      'check-file/folder-naming-convention': ['error', { '{src,tests}/**/': 'KEBAB_CASE' }],
    },
  },
  {
    files: ['src/**/domain/**/*.ts', 'src/**/application/**/*.ts'],
    ignores: ['**/tests/**'],
    rules: {
      'no-restricted-properties': ['error', ...nonDeterministic],
      'no-restricted-syntax': [
        'error',
        { selector: 'NewExpression[callee.name="Date"][arguments.length=0]', message: 'Receive a Clock instead.' },
        { selector: 'TSUnknownKeyword', message: 'Data is parsed at the edge; here it already has a type.' },
      ],
    },
  },
  {
    // Fastify distingue sus dos estilos por la promesa: una ruta o un plugin es `async` aunque no espere nada.
    files: ['src/**/*.routes.ts', 'src/core/http/**/*.ts', 'src/core/tests/http-server.test.ts'],
    rules: { '@typescript-eslint/require-await': 'off' },
  },
  { files: ['src/**/*.use-case.ts'], rules: { 'max-lines': ['error', 120] } },
  {
    files: ['**/tests/**/*.ts', 'tests/**/*.ts'],
    rules: {
      'sonarjs/no-hardcoded-passwords': 'off',
      'sonarjs/no-hardcoded-ip': 'off',
    },
  },
  { files: ['**/*.js', '**/*.cjs'], extends: [js.configs.recommended] },
);
