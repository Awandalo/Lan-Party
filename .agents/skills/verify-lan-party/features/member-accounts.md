# Member accounts

Members register, verify an address and use account pages with the resulting session.

## Sub-features

- Registration and explicit email confirmation, login/logout, profile and security settings.
- Account recovery and MFA when those fixtures are available.

## How to get to it (user POV)

Start at **Log in** in the header. The active local auth setup also exposes `/register`, `/local-mail`, `/account` and `/account/security`.

## Driving it with browser controls

Preconditions: Follow the README's local auth setup using a disposable Worker config, the local mail transport and a Vite development frontend. Use a fictional `.test` mailbox and keep the configured origin consistent.

- Submit registration. Use the local mailbox to follow the verification link and explicitly confirm. Verify the account is unverified before the action and verified afterward through its sign-in result.
- Sign in, open the account page, reload, and confirm the same session. Use **Sign out** and revisit the protected route to verify the session has ended.
- Exercise recovery or MFA with a dedicated fictional account and capture the outcome separately.

## Gotchas

The baseline has no local-mail credentials, development-only mailbox UI, or seeded accounts. Use the documented local secrets only in the isolated runtime, never browser-exposed values or a real provider.
