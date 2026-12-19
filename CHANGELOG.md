# Changelog

All notable changes to Bunting Admin are documented here. Operator upgrade steps for each version are in [Upgrading](https://benjaminbriggs.github.io/Bunting-Documentation/latest/developers/admin/upgrading/#version-notes).

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow [Semantic Versioning](https://semver.org/).

## [Unreleased]

The first stable release. It publishes the v1 config wire contract, defined by the reference decoder in `src/lib/artifact-decoder.ts`, and generates conformance bundle `2026-12-19.1`.

### Added

- Container image `ghcr.io/benjaminbriggs/bunting-admin`, a deploy bundle (Caddy for HTTPS, daily and off-host PostgreSQL backups) on each GitHub release, and a Render blueprint.
- Boot checks for the database, auth, storage and signing-key configuration, `/api/health`, and structured JSON logs (`LOG_LEVEL`).
- Signing-key states (`ACTIVE`, `STANDBY`, `RETIRED`), a standby key for every app, private keys encrypted at rest with AWS KMS or AES-256-GCM, and encrypted key export and import.
- Sign-in through any OpenID Connect provider, Google, GitHub or Microsoft, or an authenticating reverse proxy, with `ADMIN` and `DEVELOPER` roles enforced on every API route.
- An activity log of every change.
- Android bootstrap file (`bunting_config.json`) alongside `BuntingConfig.plist`.
- `device_class` conditions and the reserved `manufacturer` custom attribute.
- Config fingerprint decoding under **Settings → Decode Fingerprint**.
- Tests and rollouts record an outcome (`COMPLETED` or `ABANDONED`).
- An **Available to web** setting on each flag, off by default. A flag with it on carries `"browser": true` in the artifact, and a server may send its evaluated value to browsers. Mobile SDKs ignore the key.
- The conformance bundle gains server sets, which only SDKs that evaluate on a server for browsers run: `absent_fields` (a condition on a context field the server can't see never matches, whatever the operator) and `browser_document` (the document a server sends a browser, with its JSON Schema).
- The conformance bundle gains an `empty_fields` set, which every SDK runs: an empty string in a context value counts as missing, so a condition on it never matches, whatever the operator. The reference evaluator now treats an empty reserved `manufacturer` value that way too.

### Changed

- **BREAKING**: publishing refuses anything an SDK would not decode losslessly, including A/B test group percentages that aren't whole numbers from 0 to 100 or that add up to more than 100, and fractional rollout percentages.
- **BREAKING**: `AUTH_TRUST_HOST=true` (or `AUTH_URL`) is required in production `oidc` mode.
- **BREAKING**: date flags are UTC instants. Date-only values from earlier builds publish as midnight UTC.
- A/B test users in the remainder, or in a group with no value for a flag, fall through to the next variant or the default.
- Completing a test or rollout writes its value into the attached flags; abandoning it removes it.
- Flag keys and types, test and rollout keys, and app identifiers can't change after creation. Updating and deleting apps is admin-only, and deleting an app no longer deletes its signing keys without explicit confirmation.

### Fixed

- Saving a test from its edit page no longer replaces every group's per-flag values with empty strings.
