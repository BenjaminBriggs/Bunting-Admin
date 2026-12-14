<div align="center">
  <img src="https://raw.githubusercontent.com/BenjaminBriggs/Bunting-Admin/main/public/images/Logotype-Admin.png" alt="Bunting Admin" width="400" />
</div>

# Bunting Admin

[![Tests](https://github.com/BenjaminBriggs/Bunting-Admin/workflows/Tests/badge.svg)](https://github.com/BenjaminBriggs/Bunting-Admin/actions)
[![Build](https://github.com/BenjaminBriggs/Bunting-Admin/workflows/Build/badge.svg)](https://github.com/BenjaminBriggs/Bunting-Admin/actions)
[![License](https://img.shields.io/github/license/BenjaminBriggs/Bunting-Admin)](https://github.com/BenjaminBriggs/Bunting-Admin/blob/main/LICENSE)

Bunting Admin is the self-hosted dashboard for [Bunting](https://benjaminbriggs.github.io/Bunting-Documentation/), an open-source feature flag and rollout system for Apple and Android apps. You author flags, A/B tests and gradual rollouts here; when you publish, the admin validates, versions, signs (detached JWS, RS256) and uploads a static `config.json` to your S3-compatible storage. The [Swift](https://github.com/BenjaminBriggs/Bunting-Swift) and [Android](https://github.com/BenjaminBriggs/Bunting-Android) SDKs download it, verify the signature offline, and evaluate flags on the device. Apps never call the admin.

> [!TIP]
> **Documentation lives at [benjaminbriggs.github.io/Bunting-Documentation](https://benjaminbriggs.github.io/Bunting-Documentation/)**: using the dashboard, deploying and operating the admin, every setting, the API, and the SDKs.

## Status

1.0 release candidate. It is designed to run as a **single instance** (in-memory publish rate limiting, migrations at boot), and apps need your bucket's `config.json` and `config.json.sig` served over public HTTPS, usually through a CDN you provide. See [Production Deployment](https://benjaminbriggs.github.io/Bunting-Documentation/latest/developers/admin/production-deployment/).

## Features

- **Environment-first flags:** development, beta and production values in one flag; types `bool`, `string`, `int`, `double`, `date` and `json`.
- **Targeting:** variants with conditions on app version, OS version, build number, platform, device class, device model, region, language and custom attributes. All conditions in a variant must match; the first matching variant wins.
- **A/B tests and gradual rollouts** with deterministic bucketing that matches the SDKs.
- **Signed publishing** with key rotation: an active and a standby key per app, private keys encrypted at rest (AWS KMS or AES-256-GCM), encrypted export and import.
- **Bootstrap files** for each SDK (`BuntingConfig.plist`, `bunting_config.json`) with the config URL, trusted keys and fetch policy.
- **Many apps, one instance:** each app has its own flags, keys and published config.
- **Config fingerprint decoding:** paste the code a device reports and see the flag values it was using.
- **Sign-in** through any OpenID Connect provider, Google, GitHub or Microsoft, or an authenticating reverse proxy, with `ADMIN` and `DEVELOPER` roles.
- **Operations:** `/api/health`, structured JSON logs, an activity log of every change, and a deploy bundle with HTTPS and off-host backups.

## Getting started

| I want to            | Go to                                                                                                                                                              |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Run it for my team   | [Deploy the Admin](https://benjaminbriggs.github.io/Bunting-Documentation/latest/getting-started/deploy-admin/)                                                    |
| Try it on my machine | [Local Development](https://benjaminbriggs.github.io/Bunting-Documentation/latest/developers/admin/local-development/) (`docker compose up -d` in this repository) |
| Configure it         | [Configuration Reference](https://benjaminbriggs.github.io/Bunting-Documentation/latest/developers/admin/configuration/)                                           |
| Script it            | [Admin API](https://benjaminbriggs.github.io/Bunting-Documentation/latest/reference/admin-api/)                                                                    |
| Change its code      | [CONTRIBUTING.md](CONTRIBUTING.md)                                                                                                                                 |

Releases publish the image `ghcr.io/benjaminbriggs/bunting-admin:<version>` and a deploy bundle (`bunting-admin-deploy-<version>.tar.gz`) on the [releases page](https://github.com/BenjaminBriggs/Bunting-Admin/releases). A Render blueprint is included:

[![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy?repo=https://github.com/BenjaminBriggs/Bunting-Admin)

## Tech stack

Next.js 16 (App Router), React 19 and MUI 7, TypeScript, PostgreSQL with Prisma 7, Auth.js v5, the AWS SDK for S3 and KMS, `jose` for signing, and pino for logging. Node 22 or later; the image runs Node 26.

## Repository layout

| Path              | Contents                                                |
| ----------------- | ------------------------------------------------------- |
| `src/app/`        | Dashboard pages and API routes                          |
| `src/lib/`        | Config generation, validation, signing, bucketing, auth |
| `src/components/` | React components                                        |
| `prisma/`         | Database schema and migrations                          |
| `conformance/`    | Cross-SDK conformance vectors (the authoritative copy)  |
| `deploy/`         | The production deploy bundle                            |
| `tests/`, `e2e/`  | Jest and Playwright suites                              |
| `docs/`           | Contributor documentation ([index](docs/README.md))     |

## License

[MIT](LICENSE)
