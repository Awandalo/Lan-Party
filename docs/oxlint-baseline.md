# Cloudflare Oxlint baseline

Issue [#81](https://github.com/Awandalo/Lan-Party/issues/81) implements Sentinel Q09. The repository previously had no lint command. The existing frontend, Vite, and Worker TypeScript checks passed before the migration.

## Compatibility and scope

- Run `npm ci` and `npm run lint` on Node.js 22.18+ on the 22.x line, or Node.js 24+. CI uses Node.js 24. The Cloudflare preset requires a newer development Node than the project’s existing 22.12 floor. The runtime engine entry remains as before.
- Development dependencies are pinned to `@cloudflare/oxlint-config@0.3.0`, `oxlint@1.98.0`, and `tsrs@7.1.0-rc.5`. This uses standalone Oxlint with the existing Vite setup. npm pins the inherited `@nkzw/oxlint-config@4.2.1` and platform-specific optional binaries in the lockfile. Existing dependency versions were preserved, an isolated `npm ci` succeeded, and the npm advisory comparison identified no new affected package.
- The type-aware rules use tsrs. Compiler errors are handled by the existing three TypeScript commands in `npm run typecheck`. The Worker config alias at `worker/tsconfig.json` extends the existing Worker project so discovery resolves Cloudflare types without changing any compiler options.
- `npm run lint` scans JS and TS using Oxlint’s normal traversal and Git ignore behavior, including the frontend, Worker, Worker tests and fixtures, repository scripts, and GitHub helper scripts. Generated and local output under `.wrangler/` and `dist/`, and dependencies, are outside the lint scope. SQL, YAML, Markdown and PowerShell continue to use their existing checks where applicable.
- The path-aware workflow runs the same command for frontend and full plans. The docs-only plan still skips dependency installation and lint. The final completion check rejects failed, skipped or missing lint on a lint-enabled plan.

Preset setup and supported Node versions are documented by [Cloudflare](https://github.com/cloudflare/oxlint-config#usage). Type-aware backend behavior is documented by [Oxlint](https://oxc.rs/docs/guide/usage/linter/type-aware).

## Initial findings and exceptions

The unmodified rule set first reported 10,024 diagnostics, including extra unsafe-type reports because type discovery did not select the Worker project. With the Worker alias in place it reported **5,824 diagnostics across 55 rules** in a 389-file scan. The table gives the corrected starting counts before applying baseline exceptions.

Each row records a temporary migration exception from the initial baseline. Sparse findings were scoped to the affected files, and repeated findings were scoped to the relevant frontend, Worker implementation, Worker test or tooling paths. The current [lint config](../oxlint.config.ts) records the remaining delivery-warning allowance.

Review async handling, unsafe type boundaries and React hooks individually before changing behavior. Treat formatting and style rules separately from correctness changes. Several test diagnostics are from the existing Node test and fixture patterns. Keep existing test assertions and protections when reviewing those rules.

| Temporarily deferred rule | Frontend | Worker | Worker tests | Tooling |
| --- | ---: | ---: | ---: | ---: |
| `@nkzw/no-instanceof` | 20 | 38 | 3 | – |
| `curly` | 775 | 968 | 597 | 89 |
| `eqeqeq` | 3 | – | – | – |
| `import/consistent-type-specifier-style` | 6 | 5 | – | – |
| `no-console` | – | 2 | 1 | 7 |
| `no-control-regex` | 2 | 21 | – | 1 |
| `no-promise-executor-return` | – | 1 | 17 | 2 |
| `no-regex-spaces` | – | – | – | 5 |
| `no-unused-expressions` | 1 | – | 2 | – |
| `no-unused-vars` | – | – | 17 | 1 |
| `no-useless-assignment` | – | 6 | 2 | – |
| `prefer-const` | – | – | 23 | – |
| `preserve-caught-error` | 2 | 1 | – | – |
| `quality/no-array-filter-map` | 1 | 1 | 3 | – |
| `quality/no-chained-type-assertions` | – | 6 | – | – |
| `quality/no-conditional-empty-object-spread` | 50 | 16 | 41 | 2 |
| `quality/no-unknown-returns` | 7 | 2 | 4 | – |
| `quality/no-unsafe-dictionary-type` | 8 | 79 | 2 | – |
| `react-hooks/exhaustive-deps` | 15 | – | – | – |
| `react/button-has-type` | 166 | – | 13 | – |
| `react/error-boundaries` | 2 | – | – | – |
| `react/no-unescaped-entities` | 6 | – | – | – |
| `react/preserve-manual-memoization` | 2 | – | – | – |
| `react/purity` | 1 | – | – | – |
| `react/refs` | 33 | – | – | – |
| `react/set-state-in-effect` | 28 | – | – | – |
| `typescript/array-type` | 145 | 70 | 12 | – |
| `typescript/no-floating-promises` | 11 | – | 864 | 53 |
| `typescript/no-misused-promises` | 21 | – | – | 2 |
| `typescript/no-misused-spread` | – | 2 | 3 | – |
| `typescript/no-non-null-assertion` | 46 | 100 | 28 | – |
| `typescript/no-unnecessary-type-assertion` | 6 | 10 | 1 | – |
| `typescript/no-unsafe-argument` | 116 | 14 | 21 | – |
| `typescript/no-unsafe-assignment` | 74 | 21 | 36 | – |
| `typescript/no-unsafe-call` | 10 | 3 | 6 | – |
| `typescript/no-unsafe-member-access` | 255 | 22 | 98 | – |
| `typescript/no-unsafe-return` | 9 | 3 | 4 | – |
| `typescript/no-unsafe-type-assertion` | 58 | 100 | 6 | – |
| `typescript/require-array-sort-compare` | – | – | 20 | 2 |
| `typescript/use-unknown-in-catch-callback-variable` | 14 | – | – | 1 |
| `unicorn/catch-error-name` | 28 | 15 | – | – |
| `unicorn/consistent-function-scoping` | 3 | 2 | 7 | 3 |
| `unicorn/no-array-fill-with-reference-type` | – | – | 2 | – |
| `unicorn/no-hex-escape` | – | 2 | – | – |
| `unicorn/no-typeof-undefined` | – | 2 | – | – |
| `unicorn/no-useless-spread` | 1 | – | – | – |
| `unicorn/numeric-separators-style` | 71 | 39 | 170 | 7 |
| `unicorn/prefer-array-flat-map` | – | 2 | – | – |
| `unicorn/prefer-at` | 2 | 2 | – | – |
| `unicorn/prefer-import-meta-properties` | – | – | – | 2 |
| `unicorn/prefer-number-properties` | 1 | – | 2 | – |
| `unicorn/prefer-set-has` | – | 7 | 2 | – |
| `unicorn/prefer-single-call` | – | 11 | – | – |
| `unicorn/prefer-string-raw` | – | 4 | 3 | 2 |
| `unicorn/prefer-string-replace-all` | 6 | 15 | 35 | 3 |
| **Total** | **2,005** | **1,592** | **2,045** | **182** |

## Rule follow-ups

- `curly` is enabled without an exception. The first follow-up adds the missing braces for all 2,429 diagnostics in the initial inventory. The counts above record the initial scan.
- `eqeqeq` is enabled without an exception. Three rich-text attribute checks now compare explicitly to `null` and `undefined`, preserving both forms and rejecting unsupported values.
- `import/consistent-type-specifier-style` is enabled without an exception. Five News files now use top-level `import type` declarations alongside their existing runtime imports.
- `no-regex-spaces` uses explicit indentation counts in CI policy tests.
- `no-unused-expressions` replaces three side-effect-only ternaries with explicit branches.
- `prefer-const` uses constant bindings for test data and fixtures whose variables are never reassigned.
- `unicorn/prefer-import-meta-properties` uses Node's `import.meta.filename` in the CI planner and issue monitor entry points.
- `unicorn/no-array-fill-with-reference-type` builds separate rows for the oversized feedback and attendance fixtures.
- `unicorn/no-useless-spread` iterates the sorted waitlist directly while promotions replace the waiting list with a new array.
- `unicorn/prefer-array-flat-map` projects people from active registration parties in one pass.
- `unicorn/prefer-at` uses end-relative indexing for pagination cursors and login-attempt batch results.
- `unicorn/prefer-number-properties` uses `Number.parseFloat` and `Number.NaN` where their global equivalents were used.
- `no-unused-vars` removes unused imports and bindings while retaining fixture setup and field omissions.
- `unicorn/no-hex-escape` uses equivalent Unicode escapes for the email address character range.
- `unicorn/prefer-set-has` uses sets for field allowlists and repeated membership checks. The bill summary test still checks text substrings.
- `unicorn/prefer-single-call` groups adjacent statement additions without changing D1 batch order.
- `unicorn/prefer-string-raw` keeps literal backslashes in SQL, regex strings, and test fixtures.
- `no-useless-assignment` removes initial values and test result assignments that were always overwritten while retaining the underlying calls.
- `typescript/no-misused-spread` uses explicit code-point counts for feedback text and named fixture fields for authorization tests.
- `typescript/no-unnecessary-type-assertion` uses existing narrowing and typed asset imports.
- `typescript/require-array-sort-compare` specifies numeric order for status codes and lexical order for paths and role IDs.
- `typescript/use-unknown-in-catch-callback-variable` narrows caught values and supplies a fallback for unexpected frontend rejections.
- `no-promise-executor-return` uses block bodies for Promise executors that schedule timers, register listeners, or capture a resolver.
- `quality/no-array-filter-map` combines filtering and mapping while preserving order and selection.
- `react/no-unescaped-entities` escapes JSX apostrophes without changing the displayed text.
- `unicorn/numeric-separators-style` groups digits in numeric literals while preserving their values.
- `unicorn/prefer-string-replace-all` uses explicit replace-all calls for global substitutions.
- `typescript/array-type` uses the preset's generic array spelling.
- `unicorn/catch-error-name` standardizes catch binding names.
- `unicorn/consistent-function-scoping` moves helpers to the smallest scope that contains the values they use.
- `preserve-caught-error` retains the cause of Event Editor date errors. The email adapter converts provider failures to delivery outcomes before raising an application error, keeping raw provider details private.
- `react/purity` moves the registration deadline clock into an external store that updates the menu when the event ends.
- `quality/no-conditional-empty-object-spread` uses conditional spreads that keep the same optional fields.
- `quality/no-chained-type-assertions` constructs typed registration drafts and lifecycle commands after validation and identifies the row types in the role catalogue batch.
- `react/error-boundaries` keeps feedback change parsing and formatting in the error handler and renders JSX outside it.
- `react/preserve-manual-memoization` gives the navigation and feedback callbacks explicit dependencies.
- `typescript/no-misused-promises` uses void event callbacks and handles rejected requests in local fixture servers.
- `no-control-regex` uses explicit ASCII control-code checks and preserves the existing tab and newline allowances.
- `no-console` uses stdout and stderr for Node tooling. Two Worker authentication files allow only the existing sanitized delivery warnings.
- `quality/no-unknown-returns` uses JSON value types at parsing boundaries, a generic feedback cache loader, and typed MFA callbacks and test helpers. Existing input validation still runs after parsing.
- `typescript/no-unsafe-call` and `typescript/no-unsafe-return` use typed endpoint responses, check parsed arrays before using their elements, and give browser fixtures explicit callback and state types.
- `typescript/no-floating-promises` explicitly leaves top-level registration to the Node test runner and uses the existing fire-and-forget convention for router navigation.
- `react/button-has-type` makes native implicit submit behavior explicit on previously untyped buttons.
- `@nkzw/no-instanceof` uses the preset's exception-class convention and typed DOM checks for focus, inputs, and event targets.
- `unicorn/no-typeof-undefined` checks the type of the build marker before reading it, including profiles that leave the marker undeclared.
- `react-hooks/exhaustive-deps` makes reactive dependencies explicit and keeps lifecycle events tied to the open, close, visibility, or session transition that triggers them.

- The unsafe-type and dictionary rules use typed D1 projections, checked JSON boundaries, and typed fixtures. Required values are established before use without non-null assertions.
- `react/refs` and `react/set-state-in-effect` track the active request and view context through committed effects, state keyed to the current view, and subscribed event panel reads.

All temporary baseline deferrals have been removed from [the lint config](../oxlint.config.ts). Its two file-specific `console.warn` allowances retain sanitized delivery warnings.
