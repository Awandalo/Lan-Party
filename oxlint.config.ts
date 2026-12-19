import cloudflare from '@cloudflare/oxlint-config';
import { defineConfig } from 'oxlint';

export default defineConfig({
  extends: [cloudflare],
  env: cloudflare.env,
  ignorePatterns: [...(cloudflare.ignorePatterns ?? []), '.wrangler/**', 'dist/**'],
  options: { typeAware: true, typeCheck: false },
  overrides: [
    {
      files: ['worker/auth/password-notification.ts', 'worker/auth/recovery.ts'],
      rules: { 'no-console': ['error', { allow: ['warn'] }] },
    },
  ],
});
