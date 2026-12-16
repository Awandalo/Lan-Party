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
      'curly',
      'quality/no-conditional-empty-object-spread',
      'quality/no-unknown-returns',
      'quality/no-unsafe-dictionary-type',
      'react/button-has-type',
      'react/refs',
      'react/set-state-in-effect',
      'typescript/array-type',
      'typescript/no-floating-promises',
      'typescript/no-misused-promises',
      'typescript/no-non-null-assertion',
      'typescript/no-unnecessary-type-assertion',
      'typescript/no-unsafe-argument',
      'typescript/no-unsafe-assignment',
      'typescript/no-unsafe-call',
      'typescript/no-unsafe-member-access',
      'typescript/no-unsafe-return',
      'typescript/no-unsafe-type-assertion',
      'typescript/use-unknown-in-catch-callback-variable',
      'unicorn/catch-error-name',
      'unicorn/numeric-separators-style',
      'unicorn/prefer-string-replace-all',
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
    defer(['src/lib/event-document.ts'], ['eqeqeq']),
    defer(['src/components/NewsComments.tsx', 'src/components/NewsEditor.tsx', 'src/components/NewsReactions.tsx'], [
      'import/consistent-type-specifier-style',
    ]),
    defer(['src/lib/event-document.ts', 'src/lib/role-presentation.ts'], [
      'no-control-regex',
    ]),
    defer(['src/components/MemberRoleEditor.tsx'], ['no-unused-expressions']),
    defer(['src/components/EventEditor.tsx'], ['preserve-caught-error']),
    defer(['src/lib/registration-allocation.ts'], ['quality/no-array-filter-map', 'unicorn/no-useless-spread']),
    defer(['src/components/FeedbackDisplay.tsx'], ['react/error-boundaries']),
    defer(['src/components/EventEditor.tsx', 'src/pages/Events.tsx', 'src/pages/Registration.tsx', 'src/pages/ResetPassword.tsx'], [
      'react/no-unescaped-entities',
    ]),
    defer(['src/App.tsx', 'src/lib/feedback.tsx'], [
      'react/preserve-manual-memoization',
    ]),
    defer(['src/components/EventOverviewActions.tsx'], ['react/purity']),
    defer(['src/components/EventDescription.tsx', 'src/components/MfaRecovery.tsx', 'src/lib/payment-info.ts'], [
      'unicorn/consistent-function-scoping',
    ]),
    defer(['src/components/RoleAssignedMembers.tsx', 'src/pages/Members.tsx'], [
      'unicorn/prefer-at',
    ]),
    defer(['src/components/EventActionsMenu.tsx'], ['unicorn/prefer-number-properties']),
    // Worker
    defer(['worker/**'], [
      '@nkzw/no-instanceof',
      'curly',
      'no-control-regex',
      'no-useless-assignment',
      'quality/no-conditional-empty-object-spread',
      'quality/no-unsafe-dictionary-type',
      'typescript/array-type',
      'typescript/no-non-null-assertion',
      'typescript/no-unnecessary-type-assertion',
      'typescript/no-unsafe-argument',
      'typescript/no-unsafe-assignment',
      'typescript/no-unsafe-member-access',
      'typescript/no-unsafe-type-assertion',
      'unicorn/catch-error-name',
      'unicorn/numeric-separators-style',
      'unicorn/prefer-set-has',
      'unicorn/prefer-string-replace-all',
    ], ['worker/tests/**']),
    defer(['worker/news-comments.ts', 'worker/news-reactions.ts'], [
      'import/consistent-type-specifier-style',
    ]),
    defer(['worker/auth/password-notification.ts', 'worker/auth/recovery.ts'], [
      'no-console',
    ]),
    defer(['worker/auth/login-limits.ts'], ['no-promise-executor-return', 'unicorn/prefer-at']),
    defer(['worker/auth/email.ts'], ['preserve-caught-error']),
    defer(['worker/news-comment-text.ts'], ['quality/no-array-filter-map']),
    defer(['worker/auth/lifecycle-http.ts', 'worker/event-registration-data.ts', 'worker/role-administration.ts'], [
      'quality/no-chained-type-assertions',
    ]),
    defer(['worker/auth/registration.ts', 'worker/feedback-data.ts'], [
      'quality/no-unknown-returns',
    ]),
    defer(['worker/feedback-data.ts', 'worker/feedback-read.ts'], [
      'typescript/no-misused-spread',
    ]),
    defer(['worker/event-registration-data.ts', 'worker/payment-info-data.ts'], [
      'typescript/no-unsafe-call',
    ]),
    defer(['worker/auth/mfa-crypto.ts', 'worker/event-registration-data.ts'], [
      'typescript/no-unsafe-return',
    ]),
    defer(['worker/feedback.ts', 'worker/manage.ts'], [
      'unicorn/consistent-function-scoping',
    ]),
    defer(['worker/auth/accounts.ts'], ['unicorn/no-hex-escape']),
    defer(['worker/auth/mfa-environment.ts', 'worker/auth/production.ts'], [
      'unicorn/no-typeof-undefined',
    ]),
    defer(['worker/event-registration-data.ts'], ['unicorn/prefer-array-flat-map']),
    defer(['worker/auth/login-limits.ts', 'worker/event-data.ts', 'worker/event-registration-removal.ts', 'worker/news-data.ts'], [
      'unicorn/prefer-single-call',
    ]),
    defer(['worker/feedback-read.ts', 'worker/members.ts'], [
      'unicorn/prefer-string-raw',
    ]),
    // Worker tests
    defer(['worker/tests/dev-email-budget.test.mjs', 'worker/tests/login-limits.test.mjs', 'worker/tests/phase45-presentation.test.mjs'], [
      '@nkzw/no-instanceof',
    ]),
    defer(['worker/tests/**'], [
      'curly',
      'no-promise-executor-return',
      'no-unused-vars',
      'prefer-const',
      'quality/no-conditional-empty-object-spread',
      'typescript/array-type',
      'typescript/no-floating-promises',
      'typescript/no-non-null-assertion',
      'typescript/no-unsafe-argument',
      'typescript/no-unsafe-assignment',
      'typescript/no-unsafe-member-access',
      'typescript/require-array-sort-compare',
      'unicorn/consistent-function-scoping',
      'unicorn/numeric-separators-style',
      'unicorn/prefer-string-replace-all',
    ]),
    defer(['worker/tests/login-limits.test.mjs'], ['no-console']),
    defer(['worker/tests/phase4-prod-activation.test.mjs', 'worker/tests/phase5-prod-activation.test.mjs'], [
      'no-unused-expressions',
    ]),
    defer(['worker/tests/mfa-environment.test.mjs', 'worker/tests/news.test.mjs'], [
      'no-useless-assignment',
    ]),
    defer(['worker/tests/fixtures/locations-ui.tsx', 'worker/tests/fixtures/roles-ui.tsx', 'worker/tests/mfa-recovery.test.mjs'], [
      'quality/no-array-filter-map',
    ]),
    defer(['worker/tests/account-rules.fixture.ts', 'worker/tests/auth-database.fixture.ts', 'worker/tests/auth-foundation.fixture.ts'], [
      'quality/no-unknown-returns',
    ]),
    defer(['worker/tests/fixtures/events-ui.tsx'], ['quality/no-unsafe-dictionary-type']),
    defer(['worker/tests/fixtures/mfa-regeneration-ui.tsx', 'worker/tests/fixtures/mfa-replacement-ui.tsx'], [
      'react/button-has-type',
    ]),
    defer(['worker/tests/authorization.test.mjs'], ['typescript/no-misused-spread']),
    defer(['worker/tests/auth-foundation.fixture.ts'], ['typescript/no-unnecessary-type-assertion', 'unicorn/prefer-number-properties']),
    defer(['worker/tests/fixtures/feedback-ui.tsx', 'worker/tests/fixtures/mfa-regeneration-ui.tsx', 'worker/tests/fixtures/roles-ui.tsx'], [
      'typescript/no-unsafe-call',
    ]),
    defer(['worker/tests/fixtures/administration-navigation.tsx', 'worker/tests/fixtures/mfa-regeneration-ui.tsx'], [
      'typescript/no-unsafe-return',
    ]),
    defer(['worker/tests/fixtures/events-ui.tsx', 'worker/tests/fixtures/locations-ui.tsx', 'worker/tests/fixtures/mfa-regeneration-ui.tsx'], [
      'typescript/no-unsafe-type-assertion',
    ]),
    defer(['worker/tests/feedback-presentation.test.mjs', 'worker/tests/member-attendance-presentation.test.mjs'], [
      'unicorn/no-array-fill-with-reference-type',
    ]),
    defer(['worker/tests/authentication-state.test.mjs', 'worker/tests/bill-presentation.test.mjs'], [
      'unicorn/prefer-set-has',
    ]),
    defer(['worker/tests/fixtures/mfa-replacement-ui.tsx', 'worker/tests/site-page.test.mjs'], [
      'unicorn/prefer-string-raw',
    ]),
    // Tooling
    defer(['scripts/**', '.github/scripts/**', '.github/tests/**', 'vite.config.ts', 'oxlint.config.ts'], [
      'curly',
      'typescript/no-floating-promises',
    ]),
    defer(['.github/scripts/resend-dns.mjs', 'scripts/ci-plan.mjs', 'scripts/github-issue-monitor.mjs', 'scripts/preview-layout.mjs'], [
      'no-console',
    ]),
    defer(['scripts/ci-plan.mjs'], ['no-control-regex']),
    defer(['scripts/finish-wizard-browser.test.mjs'], ['no-promise-executor-return']),
    defer(['scripts/ci-plan.test.mjs'], ['no-regex-spaces', 'unicorn/prefer-string-raw']),
    defer(['scripts/github-issue-monitor.mjs'], ['no-unused-vars', 'typescript/use-unknown-in-catch-callback-variable']),
    defer(['.github/scripts/resend-dns.mjs', 'scripts/github-issue-monitor.mjs'], [
      'quality/no-conditional-empty-object-spread',
    ]),
    defer(['scripts/finish-wizard-browser.test.mjs', 'scripts/preview-layout.mjs'], [
      'typescript/no-misused-promises',
    ]),
    defer(['scripts/ci-plan.mjs', 'scripts/ci-plan.test.mjs'], [
      'typescript/require-array-sort-compare',
    ]),
    defer(['.github/scripts/resend-dns.mjs', 'scripts/github-issue-monitor.mjs', 'scripts/github-issue-monitor.test.mjs'], [
      'unicorn/consistent-function-scoping',
    ]),
    defer(['.github/scripts/resend-dns.mjs', '.github/tests/resend-dns.test.mjs', 'scripts/finish-wizard-browser.test.mjs'], [
      'unicorn/numeric-separators-style',
    ]),
    defer(['scripts/ci-plan.mjs', 'scripts/github-issue-monitor.mjs'], [
      'unicorn/prefer-import-meta-properties',
    ]),
    defer(['.github/scripts/resend-dns.mjs', 'scripts/ci-plan.test.mjs'], [
      'unicorn/prefer-string-replace-all',
    ]),
  ],
});
