# Tests

Jest suites for Bunting Admin. How to run them, what CI runs, and the Playwright and smoke tests are covered in [docs/testing.md](../docs/testing.md).

## Layout

| Path           | Jest project  | What it holds                                                                                                                                                                                                  |
| -------------- | ------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `unit/`        | `unit`        | Pure logic and route handlers with their dependencies mocked: config validation and decoding, bucketing, signing and key protection, auth resolution, rate limiting, versioning, and more. No database needed. |
| `integration/` | `integration` | Route handlers and library code against a real Postgres (flags, publish, signing keys, test and rollout lifecycle, access control, config generation). Run with `--runInBand`.                                 |
| `ui/`          | `ui`          | React components under JSDOM with React Testing Library.                                                                                                                                                       |
| `../e2e/`      | (Playwright)  | Browser specs; not run by Jest.                                                                                                                                                                                |

`jest.config.js` defines the three projects. Select one with `pnpm exec jest --selectProjects <name>`.

## Shared files

| File                                                                        | Used by                                | Purpose                                                                                                                                                                                                                  |
| --------------------------------------------------------------------------- | -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `setup.unit.js`                                                             | `unit`                                 | A 5-second timeout and a fixed `Date.now`.                                                                                                                                                                               |
| `setup.integration.js`                                                      | `integration`                          | A fixed `Date.now`; sets `NODE_ENV=test`, `TEST_MODE=true` and a default `DATABASE_URL` (`postgresql://postgres:postgres@127.0.0.1:5432/bunting_test`); starts MSW; empties the tables in `db-utils.ts` after each test. |
| `db-utils.ts`                                                               | `setup.integration.js`                 | `truncateAll()`. Add new tables to its ordered list so suites stay isolated.                                                                                                                                             |
| `msw/server.ts`                                                             | integration suites                     | MSW server. Unexpected outbound requests fail the test; add per-test handlers with `server.use(...)`.                                                                                                                    |
| `empty-module.js`                                                           | `jest.config.js`                       | Stands in for `server-only` and `client-only`, which throw outside Next.js.                                                                                                                                              |
| `helpers/legacy-test-groups.ts`, `helpers/legacy-test-groups.artifact.json` | `integration/test-group-order.test.ts` | A test stored before group positions existed, and the artifact it was published as.                                                                                                                                      |

`helpers/database.js`, `helpers/factories.js`, `helpers/mockData.js` and `helpers/testData.js` are not imported by any test.

## Adding a test

- Put it in the folder for its project, named `*.test.ts` (`*.test.tsx` for `ui/`).
- Unit tests must not need a database; mock Prisma or the module under test's dependencies.
- Integration tests get a clean database for every test; seed what you need inside the test.
