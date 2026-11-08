// @ts-check
import js from '@eslint/js';
import angular from 'angular-eslint';
import betterTailwind from 'eslint-plugin-better-tailwindcss';
import { getDefaultSelectors } from 'eslint-plugin-better-tailwindcss/defaults';
import { MatcherType, SelectorKind } from 'eslint-plugin-better-tailwindcss/types';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  {
    ignores: [
      '**/dist/**',
      '**/node_modules/**',
      '**/.angular/**',
      '**/.wrangler/**',
      'apps/server/src/vendor/**',
      'apps/desktop/src-tauri/**',
      'apps/mobile/android/**',
      'apps/mobile/www/**',
      'e2e/.state/**',
      'e2e/playwright-report/**',
      'e2e/test-results/**',
      'coverage/**',
    ],
  },
  {
    files: ['**/*.ts'],
    extends: [js.configs.recommended, ...tseslint.configs.recommended, ...tseslint.configs.stylistic],
    rules: {
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
      '@typescript-eslint/no-non-null-assertion': 'off',
      // Security: no dynamic code, no innerHTML-style sinks (SECURITY.md §7).
      'no-eval': 'error',
      'no-implied-eval': 'error',
      'no-new-func': 'error',
      'no-restricted-properties': [
        'error',
        { property: 'innerHTML', message: 'Never use innerHTML (XSS); render text with Angular templates.' },
        { property: 'outerHTML', message: 'Never use outerHTML (XSS).' },
        { property: 'insertAdjacentHTML', message: 'Never use insertAdjacentHTML (XSS).' },
        { property: 'bypassSecurityTrustHtml', message: 'Never bypass Angular sanitization.' },
        { property: 'bypassSecurityTrustScript', message: 'Never bypass Angular sanitization.' },
        { property: 'bypassSecurityTrustUrl', message: 'Never bypass Angular sanitization.' },
        { property: 'bypassSecurityTrustResourceUrl', message: 'Never bypass Angular sanitization.' },
        { object: 'localStorage', message: 'Use LOCAL_STORE (IndexedDB, ciphertext only).' },
        { object: 'sessionStorage', message: 'Use LOCAL_STORE (IndexedDB, ciphertext only).' },
      ],
    },
  },
  {
    files: ['apps/client/src/**/*.ts'],
    extends: [...angular.configs.tsRecommended],
    processor: angular.processInlineTemplates,
    rules: {
      // Components are elements (bn-foo) or, for styled native controls that must keep their
      // semantics (button, a), attributes (button[bnButton]).
      '@angular-eslint/component-selector': ['error', [{ type: 'element', prefix: 'bn', style: 'kebab-case' }, { type: 'attribute', prefix: 'bn', style: 'camelCase' }]],
      '@angular-eslint/directive-selector': ['error', { type: 'attribute', prefix: 'bn', style: 'camelCase' }],
      // Component styles are forbidden: style with Tailwind utilities in templates; reusable UI is a
      // component. Hand-written CSS (detailed animations only) lives in src/styles (SECURITY.md §7).
      'no-restricted-syntax': [
        'error',
        {
          selector: "Decorator[expression.callee.name='Component'] Property[key.name=/^(styles|styleUrl|styleUrls)$/]",
          message: 'No component styles: use Tailwind utilities in the template (see DESIGN.md, SECURITY.md §7).',
        },
        {
          selector: "Decorator[expression.callee.name='Injectable']",
          message: 'Services use @Service() (auto-provided in root; @Service({ autoProvided: false }) to provide it yourself), not @Injectable.',
        },
      ],
    },
  },
  {
    files: ['apps/client/src/**/*.html'],
    extends: [...angular.configs.templateRecommended, ...angular.configs.templateAccessibility],
    rules: {
      // Static style="" attributes are blocked by CSP; [style.x] bindings use CSSOM, which CSP allows.
      '@angular-eslint/template/no-inline-styles': ['error', { allowBindToStyle: true }],
    },
  },
  {
    // Tailwind classes in their canonical form (`divide-ink-900/6`, not `divide-ink-900/[0.06]`),
    // using Tailwind's own canonicalizer, the same check as the VS Code extension. `eslint --fix`
    // (pnpm lint:fix) rewrites them. Covers templates (inline and .html) and the class strings in
    // TS: UPPER_CASE constants and variant maps (ui/fields/control.ts, ui/button.ts) and strings returned
    // by computed() (host `[class]` bindings). No collapsing (`text-sm leading-snug` stays), like
    // the editor.
    files: ['apps/client/src/**/*.ts', 'apps/client/src/**/*.html'],
    plugins: { 'better-tailwindcss': betterTailwind },
    settings: {
      'better-tailwindcss': {
        entryPoint: 'apps/client/src/styles.css',
        selectors: [
          ...getDefaultSelectors(),
          { kind: SelectorKind.Variable, name: '^[A-Z][A-Z0-9_]*$', match: [{ type: MatcherType.String }, { type: MatcherType.ObjectValue }] },
          { kind: SelectorKind.Callee, name: '^computed$', match: [{ type: MatcherType.AnonymousFunctionReturn, match: [{ type: MatcherType.String }] }] },
        ],
      },
    },
    rules: { 'better-tailwindcss/enforce-canonical-classes': ['error', { collapse: false }] },
  },
  {
    files: ['**/*.spec.ts', 'e2e/**/*.ts', 'apps/server/test/**/*.ts'],
    rules: { '@typescript-eslint/no-explicit-any': 'off' },
  },
);
