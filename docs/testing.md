# Testing Guide

This project layers its automated checks so you can target the right suite for the work you are doing.

## Test Types & Locations

- **Unit tests** live under `tests/unit` and focus on pure logic (e.g. schema/crypto helpers).
- **Integration tests** sit in `tests/integration` and exercise API route handlers directly against Prisma.
- **UI tests** live in `tests/ui`, use JSDOM (`ui` project default; individual files may still carry a `@jest-environment jsdom` docblock), and run with React Testing Library. `jest.config.js` defines a `ui` project alongside `unit`/`integration`, so `tests/ui` is picked up by `jest` / `make test` like the other suites. Select it on its own with `pnpm exec jest --selectProjects ui`.
- **End-to-end tests** are in `e2e` and run with Playwright against a built Next.js app.

Integration suites share `tests/setup.integration.js` for MSW, deterministic timers, and database cleanup. Pure unit suites use `tests/setup.unit.js` so they stay database-free.

## Running the Suites

```bash
# install once
make install

# fast unit suite (no database needed)
make test-unit

# integration-only (requires Postgres running)
DATABASE_URL=postgresql://admin:admin123@127.0.0.1:5432/bunting_test make test-integration

# all suites with coverage (requires Postgres running)
DATABASE_URL=postgresql://admin:admin123@127.0.0.1:5432/bunting_test pnpm run test:cov

# playwright e2e against an already-running server on :3000
NEXTAUTH_SECRET=dev-secret make test-e2e

# or build, then start a production server and run against it; the server runs
# the boot check, so give it the environment of the `e2e` job in
# .github/workflows/admin-tests.yml (proxy auth, S3 and signing settings, and a
# database migrated with `prisma migrate deploy`)
pnpm run e2e:build
DATABASE_URL=postgresql://admin:admin123@127.0.0.1:5432/bunting_e2e pnpm exec prisma migrate deploy
AUTH_MODE=proxy NEXTAUTH_SECRET=e2e-secret NEXTAUTH_URL=http://localhost:3000 \
  DATABASE_URL=postgresql://admin:admin123@127.0.0.1:5432/bunting_e2e \
  S3_BUCKET=e2e-bucket S3_REGION=us-east-1 SIGNING_KEY_SECRET=e2e-signing-secret \
  pnpm run e2e
```

> **Tip:** Local Postgres is bundled in `docker-compose.yml`. Start it with `docker compose up -d postgres`, then create `bunting_test` and run `pnpm exec prisma db push` (or `pnpm run db:push`) to sync the schema. Prisma 7 reads the connection URL from `prisma.config.ts` (which loads `DATABASE_URL` via `dotenv`), so set that env var for the target database.

> **Note:** integration tests share a live Postgres connection and are only safe to run sequentially: the `integration` project always needs `--runInBand` (as `test:integration` and CI both do). Running the full suite without it (e.g. a plain `pnpm test`/`pnpm run test:cov` against a real database) can produce transient failures under parallel workers; this is a pre-existing gap, not something specific to a given suite.

## Continuous Integration

Three workflows run on every push and pull request to `main` and `develop`:

- **`Tests`** (`.github/workflows/admin-tests.yml`):
  - `test`: on Node 22 and 24, provisions a `postgres:17` service, pushes the schema with `pnpm exec prisma db push`, runs the unit suite with coverage (`pnpm run test:ci`), then the integration and UI projects together (`pnpm exec jest --selectProjects integration ui --runInBand`), and uploads coverage to Codecov.
  - `lint`: `pnpm run lint`, `pnpm run format`, `pnpm run type-check`, then `pnpm run generate-vectors` and a check that the committed conformance bundle (`conformance/`) matches what it generates.
  - `build`: `pnpm run build`.
  - `e2e`: builds the app, applies migrations to a fresh database with `prisma migrate deploy`, and runs the default Playwright specs in `AUTH_MODE=proxy` (see [E2E Flow](#e2e-flow)).
- **`Build`** (`.github/workflows/build.yml`): builds and type-checks.
- **`Image`** (`.github/workflows/image.yml`): builds the production `runner` image and runs `make smoke-deploy` against it (see [Core-Flow Smoke Test](#core-flow-smoke-test-make-smoke)). The `Release` workflow runs it again before publishing an image.

There are two `publish.route.test.ts` files. The unit one (`tests/unit/`) mocks storage and always runs. The integration one (`tests/integration/`) uploads to a real bucket and self-skips unless `S3_ENDPOINT` and a signing-key setting are present, so it does not run in the `Tests` workflow; the header of that file shows how to run it against the local MinIO.

## Database Utilities

`tests/db-utils.ts` exposes `truncateAll()` which integration suites call after every test via `tests/setup.integration.js`. If you add tables, extend the ordered list there so suites remain isolated.

## MSW

Mock external HTTP calls by editing `tests/msw/server.ts`. Use `server.use(...)` inside tests to add scenario-specific handlers. Any unexpected outbound request fails the test (`onUnhandledRequest: 'error'`).

## Coverage Strategy

Coverage reports on all of `src/lib` (`collectCoverageFrom: ['src/lib/**/*.{ts,tsx}']` in `jest.config.js`, with `src/app` ignored). The global thresholds are a "don't regress" baseline set just below current measured coverage (branches 70%, functions 40%, lines/statements 22%), not a hard quality bar. Ratchet these up as `src/lib` coverage grows.

## E2E Flow

`make test-e2e` runs `playwright test` against a server that is already listening on port 3000 (the default Playwright config has no `webServer`). `pnpm run e2e:build` builds the app; then `pnpm run e2e` uses `start-server-and-test` to launch `next start` on port 3000 (`e2e:start`) and run `playwright test` against it. `pnpm run e2e` doesn't build, so run `e2e:build` first. The default config (`playwright.config.ts`) ignores `smoke-key-paths.spec.ts` and runs the remaining specs (currently `e2e/smoke.spec.ts` and `e2e/proxy-identity.spec.ts`). The proxy-identity spec only runs when `AUTH_MODE=proxy` is set for the Playwright process, needs a migrated database behind the server, and checks that `/` sends a request without a proxy identity to sign-in but a request with one (`x-forwarded-email`, or `AUTH_PROXY_EMAIL_HEADER`) into the app. Remember to run `pnpm exec playwright install` once to download browsers.

## Core-Flow Smoke Test (`make smoke`)

The smoke test is a full-stack sanity check: it stands up a **fresh** environment and drives the real authoring key paths end-to-end through the browser, then tears everything down. Use it to confirm "nothing is broken" after a dependency bump, a Next.js upgrade, an auth change, or before a release.

```bash
make smoke
```

What it does (`scripts/smoke.sh`):

1. `docker compose down -v` then `up -d --build`: a clean stack (Postgres, MinIO, **dex** OIDC, app) with an empty database.
2. Polls `GET /api/health` until the app is ready.
3. Runs the Playwright spec `e2e/smoke-key-paths.spec.ts` against `http://localhost:3000`.
4. Tears the stack down (`down -v`).

The spec exercises, in order:

- **Sign in** via the real OIDC flow against dex (`admin@bunting.dev` / `password`), the same code path as production, with no auth bypass.
- **Create the first app** through the `/setup/app` wizard (first sign-in bootstraps the `ADMIN`).
- **Create a flag of each of the six types** (`bool`, `string`, `int`, `double`, `date`, `json`) through the flag form, entering a representative default value for each.
- **Publish** a signed config (validates → signs → uploads to MinIO) and asserts the success banner.

### Flags

| Flag           | Effect                                                                                                 |
| -------------- | ------------------------------------------------------------------------------------------------------ |
| `KEEP_STACK=1` | Leave the stack running after the test (for debugging). Tear down later with `docker compose down -v`. |
| `NO_BUILD=1`   | Skip the image rebuild (faster; only safe when dependencies are unchanged).                            |
| `STACK=deploy` | Run the production stack instead of the development one (what `make smoke-deploy` sets).               |

### How it stays green

The spec selects elements by **`data-testid`** rather than copy or layout, so UI wording changes don't break it. The hooks currently in place:

| testid                                                             | Where                    | Purpose                                  |
| ------------------------------------------------------------------ | ------------------------ | ---------------------------------------- |
| `sso-signin`                                                       | `SignInForm`             | "Continue with SSO" button               |
| `app-name`, `app-identifier`, `setup-next`, `create-app`           | `/setup/app`             | app creation wizard                      |
| `new-flag`                                                         | flags list (empty state) | create-first-flag button                 |
| `flag-name`, `flag-type-<type>`, `flag-default-value`, `flag-save` | `flag-form`              | flag editor (one `flag-type-*` per type) |
| `publish-button`, `publish-success`                                | `/dashboard/publish`     | publish trigger + success banner         |

If you add a flow you want covered, add a `data-testid` to the new control and extend `e2e/smoke-key-paths.spec.ts`.

### Relationship to the CI e2e job

This spec is **not** run by the default `make test-e2e` / CI `e2e` job. That job builds a production app in `proxy` auth mode against a migrated Postgres service and only runs the lightweight `e2e/smoke.spec.ts` and `e2e/proxy-identity.spec.ts`. The full-stack smoke needs the dex OIDC stack, so `playwright.config.ts` ignores `smoke-key-paths.spec.ts` and `make smoke` runs it via `playwright.smoke.config.ts`. `make smoke` (the development stack) runs on demand. Its production twin, `make smoke-deploy`, runs in CI; see below.

### Production-image smoke (`make smoke-deploy`)

`make smoke-deploy` (`STACK=deploy ./scripts/smoke.sh`) runs the same spec against the production stack: the `runner` image built from this checkout, run through `deploy/compose.yaml` with `deploy/compose.local.yaml` swapping in MinIO and dex (compose project `bunting-smoke`, settings in `deploy/local.env`). It exercises the production boot path (`NODE_ENV=production`, the startup configuration check, `prisma migrate deploy` from the entrypoint). The `Image` workflow runs it with `NO_BUILD=1` after building the image. Stop the development stack first when running it locally: the ports overlap.

## Environment Variables Used by Tests

Besides the admin's own settings (listed in the [Configuration Reference](https://benjaminbriggs.github.io/Bunting-Documentation/latest/developers/admin/configuration/)), the test tooling reads:

| Variable                               | Read by                              | Effect                                                                                           |
| -------------------------------------- | ------------------------------------ | ------------------------------------------------------------------------------------------------ |
| `CI`                                   | `playwright.config.ts`               | GitHub reporter, one worker, traces on first retry.                                              |
| `PLAYWRIGHT_BASE_URL`                  | `playwright.config.ts`, smoke config | Server the specs run against (default `http://localhost:3000`).                                  |
| `TEST_MODE`                            | `tests/setup.integration.js`         | Set to `true` by the integration setup, alongside `NODE_ENV=test` and a default `DATABASE_URL`.  |
| `TEST_DATABASE_URL`                    | `tests/helpers/database.js`          | Only that helper reads it, and no test imports the helper.                                       |
| `AUTH_MODE`, `AUTH_PROXY_EMAIL_HEADER` | `e2e/proxy-identity.spec.ts`         | The proxy-identity spec runs only when `AUTH_MODE=proxy`, and sends its identity in this header. |

## Removing Coverage Overrides

`scripts/check-istanbul.js` prints the version of `test-exclude` bundled with `babel-plugin-istanbul`. When it reports a `^7.x` release you can drop the overrides in `package.json`, reinstall, and re-run the suites to confirm no regressions.
