import cloudflare from '@cloudflare/oxlint-config';
import { defineConfig } from 'oxlint';

function defer(files: Array<string>, rules: Array<string>, excludeFiles?: Array<string>) {
  return { files, excludeFiles, rules: Object.fromEntries(rules.map(rule => [rule, 'off' as const])) };
}

export default defineConfig({
  extends: [cloudflare],
  env: cloudflare.env,
  ignorePatterns: [...(cloudflare.ignorePatterns ?? []), '.wrangler/**', 'dist/**'],
  options: { typeAware: true, typeCheck: false },
  // Existing findings only. See docs/oxlint-baseline.md before re-enabling a rule.
  overrides: [
    // Frontend
    defer(['src/**'], [
      '@nkzw/no-instanceof',
      'quality/no-unsafe-dictionary-type',
      'react/button-has-type',
      'react/refs',
      'react/set-state-in-effect',
      'typescript/no-floating-promises',
      'typescript/no-non-null-assertion',
      'typescript/no-unsafe-argument',
      'typescript/no-unsafe-assignment',
      'typescript/no-unsafe-member-access',
      'typescript/no-unsafe-type-assertion',
    ]),
    defer([
      'src/components/EventRegistration.tsx',
      'src/components/MfaEnrollment.tsx',
      'src/components/MfaManagement.tsx',
      'src/components/MfaRegeneration.tsx',
      'src/components/MfaReplacement.tsx',
      'src/components/PaymentInfoButton.tsx',
      'src/components/RouteFocus.tsx',
      'src/lib/auth.tsx',
      'src/lib/feedback.tsx',
      'src/lib/use-member-lifecycle.ts',
    ], ['react-hooks/exhaustive-deps']),
    // Worker
    defer(['worker/**'], [
      '@nkzw/no-instanceof',
      'quality/no-unsafe-dictionary-type',
      'typescript/no-non-null-assertion',
      'typescript/no-unsafe-argument',
      'typescript/no-unsafe-assignment',
      'typescript/no-unsafe-member-access',
      'typescript/no-unsafe-type-assertion',
    ], ['worker/tests/**']),
    {
      files: ['worker/auth/password-notification.ts', 'worker/auth/recovery.ts'],
      rules: { 'no-console': ['error', { allow: ['warn'] }] },
    },
    defer(['worker/auth/email.ts'], ['preserve-caught-error']),
    defer(['worker/auth/mfa-environment.ts', 'worker/auth/production.ts'], [
      'unicorn/no-typeof-undefined',
    ]),
    // Worker tests
    defer(['worker/tests/dev-email-budget.test.mjs', 'worker/tests/login-limits.test.mjs', 'worker/tests/phase45-presentation.test.mjs'], [
      '@nkzw/no-instanceof',
    ]),
    defer(['worker/tests/**'], [
      'typescript/no-floating-promises',
      'typescript/no-non-null-assertion',
      'typescript/no-unsafe-argument',
      'typescript/no-unsafe-assignment',
      'typescript/no-unsafe-member-access',
    ]),
    defer(['worker/tests/fixtures/events-ui.tsx'], ['quality/no-unsafe-dictionary-type']),
    defer(['worker/tests/fixtures/mfa-regeneration-ui.tsx', 'worker/tests/fixtures/mfa-replacement-ui.tsx'], [
      'react/button-has-type',
    ]),
    defer(['worker/tests/fixtures/events-ui.tsx', 'worker/tests/fixtures/locations-ui.tsx', 'worker/tests/fixtures/mfa-regeneration-ui.tsx'], [
      'typescript/no-unsafe-type-assertion',
    ]),
    // Tooling
    defer(['scripts/**', '.github/scripts/**', '.github/tests/**', 'vite.config.ts', 'oxlint.config.ts'], [
      'typescript/no-floating-promises',
    ]),
  ],
});
