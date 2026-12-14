# Contributing

Contributions to Bunting Admin are welcome: bug fixes, docs, tests and new features. This guide covers working on the admin's code. The SDKs have their own repositories: [Bunting-Swift](https://github.com/BenjaminBriggs/Bunting-Swift) and [Bunting-Android](https://github.com/BenjaminBriggs/Bunting-Android).

Product documentation (using, deploying and configuring the admin, and its API) lives on the [documentation site](https://benjaminbriggs.github.io/Bunting-Documentation/). This file and [`docs/`](docs/README.md) cover only what contributors need.

## Prerequisites

- Node.js 22 or later (`package.json` requires `>=22`; CI tests on 22 and 24)
- pnpm 11 (`npm install -g pnpm@11`)
- Docker with Docker Compose

## Run it without a local toolchain

`docker compose up -d` starts the whole stack, including the admin itself in development mode with your `src/` mounted for hot reload, on <http://localhost:3000>. That path is described on the site under [Local Development](https://benjaminbriggs.github.io/Bunting-Documentation/latest/developers/admin/local-development/).

## Run the dev server from source

1. Install dependencies:

   ```bash
   make install        # pnpm install --frozen-lockfile
   ```

2. Create `.env` in the repository root. Both Next.js and the Prisma CLI (through `prisma.config.ts`) read it. These values match the Docker services:

   ```bash
   DATABASE_URL="postgresql://admin:admin123@localhost:5432/bunting_admin"
   S3_ENDPOINT="http://localhost:9000"
   S3_ACCESS_KEY_ID="admin"
   S3_SECRET_ACCESS_KEY="admin123"
   S3_BUCKET="bunting-configs"
   S3_REGION="us-east-1"
   CDN_BASE_URL="http://localhost:9000/bunting-configs"
   SIGNING_KEY_SECRET="bunting-dev-signing-secret-change-me"
   AUTH_MODE="oidc"
   OIDC_ISSUER="http://auth.localhost:5556/dex"
   OIDC_CLIENT_ID="bunting-admin"
   OIDC_CLIENT_SECRET="bunting-dev-secret"
   OIDC_PROVIDER_NAME="Dev SSO"
   NEXTAUTH_URL="http://localhost:3000"
   NEXTAUTH_SECRET="bunting-dev-secret-change-in-production"
   ```

   `.env.example` lists the rest. Every variable is described in the [Configuration Reference](https://benjaminbriggs.github.io/Bunting-Documentation/latest/developers/admin/configuration/).

3. Start the services and push the schema:

   ```bash
   make setup          # docker compose up -d, wait for MinIO, prisma db push
   ```

   `make setup` starts every service in `docker-compose.yml`, including the containerized admin on port 3000. Stop it before running your own dev server:

   ```bash
   docker compose stop app
   ```

4. Start the dev server and open <http://localhost:3000>:

   ```bash
   make dev
   ```

   Choose **Continue with SSO** and sign in as `admin@bunting.dev` / `password`. The first account to sign in becomes an admin. The server fetches the issuer at `auth.localhost`; if your machine doesn't resolve that name, add `127.0.0.1 auth.localhost` to `/etc/hosts`.

### Local services

| Service              | URL                              | Credentials                                    |
| -------------------- | -------------------------------- | ---------------------------------------------- |
| PostgreSQL           | `localhost:5432`                 | `admin` / `admin123`, database `bunting_admin` |
| MinIO API            | <http://localhost:9000>          | `admin` / `admin123`                           |
| MinIO console        | <http://localhost:9001>          | `admin` / `admin123`                           |
| Dex (OpenID Connect) | <http://auth.localhost:5556/dex> | `admin@bunting.dev` / `password`               |
| pgAdmin              | <http://localhost:5050>          | `admin@example.com` / `admin123`               |
| Prisma Studio        | <http://localhost:5555>          | run `pnpm run db:studio`                       |

The local schema is created with `prisma db push`, not migrations. If it drifts, reset the volumes with `docker compose down -v` and run `make setup` again.

### Make targets

```bash
make help             # list targets
make install          # pnpm install --frozen-lockfile
make setup            # start services and push the schema
make dev              # Next.js dev server
make build            # production build
make start            # serve the production build
make lint             # ESLint
make format           # Prettier check
make type-check       # tsc --noEmit
make test             # all Jest suites
make test-unit        # unit tests
make test-integration # integration tests (needs Postgres)
make smoke            # full-stack smoke on a fresh Docker stack
make smoke-deploy     # the same smoke against the production image and deploy bundle
make db-generate      # regenerate the Prisma client
make db-migrate       # prisma migrate dev
make clean            # remove .next, coverage and node_modules
make test-e2e         # Playwright end-to-end tests, against a server already on :3000
```

## Code style

- TypeScript everywhere. `make type-check` must pass.
- Lint with `make lint` (ESLint with the Next.js config).
- Prettier is configured through `@guardian/prettier`. Run `make format` before committing.
- Match the file's existing comment density and naming idiom.

## Test and type-check gate

Every PR must pass:

```bash
make lint && make type-check && make test
```

Integration tests need Postgres:

```bash
DATABASE_URL=postgresql://admin:admin123@127.0.0.1:5432/bunting_test make test
```

[docs/testing.md](docs/testing.md) covers the suites, coverage, Playwright and the smoke runs; [tests/README.md](tests/README.md) covers the test tree.

## Pull requests

1. Open an issue first for non-trivial changes: alignment saves rework.
2. Branch from `main` and keep pull requests focused.
3. All tests pass, no type errors, lint and formatting clean, and the build succeeds (`make lint`, `make type-check`, `make test`, `pnpm run format`, `make build`).
4. Fill in the template:
   - **What changed**, and why.
   - **Docs**: when a change is user-facing (an API, a default, a setting, an error message, dashboard behavior, anything someone using or running Bunting could notice), open a pull request in the [docs repository](https://github.com/BenjaminBriggs/Bunting-Documentation). [Which page to update](https://benjaminbriggs.github.io/Bunting-Documentation/latest/contributing/writing-docs/#which-page-to-update) says where it goes. Link it here, and link this pull request from it by its full URL. Otherwise tick **No docs needed** and say why.
   - **Checks**, including a `CHANGELOG.md` entry for user-facing changes.
5. The CI and **Docs gate** checks must pass before merge. The Docs gate also fact-checks the docs against this repository (every environment variable, every API route and method, the `package.json` version, the conformance bundle version, and every link to the site). Run the same check locally, with the docs checked out next to this repository as `bunting-documentation`:

   ```bash
   python3 ../bunting-documentation/scripts/check_facts.py --docs ../bunting-documentation --admin . --scope admin
   ```

Contributor workflow (tests, CI, smoke runs) lives in this repository's [`docs/`](docs/README.md); update it when you change that workflow.

## Changelog

[`CHANGELOG.md`](CHANGELOG.md) follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/). Add an entry under `[Unreleased]` for every user-facing change, in the matching section (`Added`, `Changed`, `Fixed` or `Known issues`). Start the entry with `**BREAKING**:` when operators or API clients must change something. Write it for someone upgrading the admin, not as a commit message.

## Releasing

1. In a pull request to `main`, set `version` in `package.json` and move the `CHANGELOG.md` entries from **Unreleased** under the new version. Its companion docs pull request adds the version to the [Compatibility](https://benjaminbriggs.github.io/Bunting-Documentation/latest/reference/compatibility/) release matrix and, if operators must act, a version note to [Upgrading](https://benjaminbriggs.github.io/Bunting-Documentation/latest/developers/admin/upgrading/#version-notes); the **Docs gate** check fails until the matrix has it. Merge both.
2. Tag the merge commit and push the tag: `git tag v1.2.3 && git push origin v1.2.3`.

The `Release` workflow checks the tag matches `package.json`, runs the production smoke, then publishes the multi-arch image to GHCR and a GitHub release with the deploy bundle. A tag with a suffix (`v1.2.3-rc.1`) is published as a pre-release with only its exact image tag.

Deployments can skip versions, which only works if migration history is append-only: never edit, squash or delete a migration that has been released. Breaking changes to environment variables or the deploy bundle need a major version and a version note in [Upgrading](https://benjaminbriggs.github.io/Bunting-Documentation/latest/developers/admin/upgrading/#version-notes).

A product release spans all four repositories; the order of operations is in [Releasing Bunting](https://benjaminbriggs.github.io/Bunting-Documentation/latest/contributing/releasing/).

## Where docs live

| Topic                                                                | Home                                                                          |
| -------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| Using, deploying, configuring and upgrading the admin; the Admin API | [Documentation site](https://benjaminbriggs.github.io/Bunting-Documentation/) |
| Test suites, CI and smoke runs                                       | [docs/testing.md](docs/testing.md)                                            |
| The test tree                                                        | [tests/README.md](tests/README.md)                                            |
| The production deploy bundle                                         | [deploy/README.md](deploy/README.md)                                          |
| Cross-SDK conformance vectors                                        | [conformance/README.md](conformance/README.md)                                |

`CONTRIBUTING.md` applies to the whole repository.
