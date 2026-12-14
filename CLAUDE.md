# CLAUDE.md

Bunting Admin is the web dashboard for the Bunting feature flag system. It manages flags, A/B tests, and rollouts for Apple and Android apps; publishes signed config artifacts to S3; and generates the bootstrap files (`BuntingConfig.plist` for Swift, `bunting_config.json` for Android) the SDKs use to bootstrap.

**See README.md for the project overview and tech stack, and the docs site (below) for everything else.**

Status: 1.0.0 release candidate, with single-instance deployment assumptions (in-memory rate limiting, boot-time auto-migration). Apps fetch `config.json` and `config.json.sig` over public HTTPS, usually through an operator-supplied CDN in front of S3.

---

## Architecture

```
src/app/
  dashboard/          # Admin UI pages (flags, tests, rollouts, releases, settings)
  api/                # Next.js API routes (apps, flags, tests, rollouts, config, bootstrap, keys, users, access-list, activity, health)
src/lib/
  config-generator.ts # Transforms DB state → config artifact JSON
  config-comparison.ts # Diffs local state against published S3 config
  bucketing.ts        # Deterministic user bucketing (SHA-256 → percentage; 64-bit big-endian, matches the SDK)
  changes-context.tsx # React context tracking unpublished changes
  authz.ts            # requireAdmin / getRequestRole (per-route authorization)
  activity-log.ts     # Best-effort change trail (logActivity) → activity_logs
  logger.ts           # Structured pino logger (server-only; LOG_LEVEL)
  db.ts               # Prisma 7 client singleton (pg driver adapter)
src/components/
  features/flags/     # FlagValueInput and flag-specific components
  features/rules/     # Rule builder UI
src/types/
  index.ts            # Core types; schema_version = 1
  rules.ts            # Rule/condition types
prisma/schema.prisma  # PostgreSQL schema (App, Flag, TestRollout, AuditLog, ActivityLog, SigningKey, User, AccessList, Rule, Publication)
```

Key relationships: every `Flag` and `TestRollout` belongs to an `App`. Flags store `defaultValues` and `variants` as JSON keyed by environment (`development`, `beta`, `production`). `TestRollout` covers both A/B tests (`type = TEST`) and rollouts (`type = ROLLOUT`).

---

## Dev Commands

```bash
make install          # pnpm install --frozen-lockfile
make setup            # docker compose up + prisma db push
make dev              # next dev (http://localhost:3000)
make build            # next build
make test             # jest (all)
make test-unit        # jest tests/unit
make test-integration # jest --selectProjects integration
make test-e2e        # playwright e2e against a server already on :3000 (pnpm run e2e:build && pnpm run e2e starts one)
make smoke            # full-stack core-flow smoke (fresh docker stack; on demand, not in CI)
make smoke-deploy     # same smoke against the production image + deploy/compose.yaml (CI: Image workflow)
make lint             # eslint
make type-check       # tsc --noEmit
make db-migrate       # prisma migrate dev
make db-generate      # prisma generate
pnpm run db:studio    # Prisma Studio at http://localhost:5555
```

Tests must pass and `make build` must succeed before committing.

---

## Documentation

Product documentation lives on the docs site, not in this repository: https://benjaminbriggs.github.io/Bunting-Documentation/latest/ (source: https://github.com/BenjaminBriggs/Bunting-Documentation, usually checked out at `../bunting-documentation`). It is the single source of truth for environments, flag types, versioning, the wire contract, the publish and signing pipeline, the bootstrap files, auth and roles, every environment variable, deployment, and the Admin API. Don't restate those facts here, in READMEs or in code comments; link to the page with an absolute `/latest/` URL instead. Never link out of this repository with a relative path (`../docs/...`).

This repository keeps only this file, `README.md` (front door), `CHANGELOG.md`, `SECURITY.md`, contributor docs (`CONTRIBUTING.md`, `docs/`, `tests/README.md`), `deploy/README.md` (ships in the release bundle) and `conformance/README.md`.

When a change is user-facing (anything someone using or running Bunting could notice), update the docs in the same piece of work:

1. Find the page to update in https://benjaminbriggs.github.io/Bunting-Documentation/latest/contributing/writing-docs/#which-page-to-update.
2. Open a pull request in Bunting-Documentation and link it in this pull request's **Docs** section; link this pull request from the docs one. If nobody could notice the change, tick **No docs needed** and say why.
3. The **Docs gate** check enforces this and fact-checks the docs against this repository (every environment variable, every API route and method, the `package.json` version, the conformance bundle version, and every link to the site). Run the same check locally: `python3 ../bunting-documentation/scripts/check_facts.py --docs ../bunting-documentation --admin . --scope admin`.

---

## Conventions

- Flag keys are normalized to `namespace/snake_case` (e.g. `"Store/New Paywall"` → `"store/new_paywall"`; `normalizeKey` in `src/lib/utils.ts`). Keys are unique per app.
- Prisma returns flag `type` as uppercase (`BOOL`); the wire format and config artifact use lowercase (`bool`). Handle both.
- API routes under `src/app/api/` use Zod for request validation. Error envelope: `{ "error": "string" }` with optional `"details"` for Zod failures.
- `src/app/api/config/publish` serializes the config JSON exactly once before signing — do not reserialize after signing or the signature will be invalid.
- The dashboard calls all three test/rollout route sets: `/api/test-rollouts` (both types; the only one that completes and abandons) and the type-filtered `/api/tests` and `/api/rollouts` (their own create bodies, plus rollout percentage). A validation change usually belongs in all of them.
- Edge-safety: modules reachable from `src/middleware.ts` (the auth chain — `auth`, `auth-session`, `access-control`) must NOT statically import `@/lib/db` or `@/lib/logger`; they pull Node-only deps (`pg`, `pino`) into the edge bundle and crash it. Import them lazily via dynamic `import()` (see `access-control.ts` `getDb`). Enforced by ESLint `no-restricted-imports`.
- Server-only modules (`db`, `jws-signer`, `signing-keys`, `key-export`, `key-protection`, `crypto`) carry `import 'server-only'` so the build fails if they leak into a client bundle. Use the pino logger (`@/lib/logger`) in server code; `console.*` is lint-banned in `src/lib` + `src/app/api` (except the edge files).

---

## Authentication & authorization

- **Authentication** is enforced globally in `src/middleware.ts` (edge); unauthenticated requests never reach a handler.
- **Authorization** is enforced per-route via `requireAdmin` (`src/lib/authz.ts`) in node-runtime handlers — the role comes from the NextAuth session (oidc) or the access list (proxy). Which routes are ADMIN-only is listed in the [Admin API reference](https://benjaminbriggs.github.io/Bunting-Documentation/latest/reference/admin-api/#authorization), where each such route's section starts with **Admin only**; the Docs gate checks that list against the handlers that call `requireAdmin`, so change both together. Client-side identity (home/setup sign-in redirects, the dashboard's app loading, the user menu, admin gating in settings, the "you" marker in user management) comes from `GET /api/me` via `useCurrentUser` (`src/lib/current-user.ts`) or the app context's `currentUser`, never NextAuth's `useSession`: proxy mode has no NextAuth client session. See https://benjaminbriggs.github.io/Bunting-Documentation/latest/reference/admin-api/#authorization and https://benjaminbriggs.github.io/Bunting-Documentation/latest/developers/admin/authentication/#roles.
