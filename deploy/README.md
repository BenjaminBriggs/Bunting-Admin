# Bunting Admin deploy bundle

This directory is the production deployment of Bunting Admin: the published container image with Postgres, Caddy for automatic HTTPS, and database backups copied off the host. It runs on any machine with Docker Compose v2.24 or later.

Each release attaches it as `bunting-admin-deploy-<version>.tar.gz`, with `BUNTING_VERSION` already pinned in `.env.example`. Keep your copy in your own private deployment repository rather than tracking the Bunting Admin repository, and upgrade by changing `BUNTING_VERSION` when you choose to.

## What's in it

| File                        | Purpose                                                                                                                                                                |
| --------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `compose.yaml`              | The `app`, `caddy`, `postgres`, `backup` and `backup-offsite` services.                                                                                                |
| `Caddyfile`                 | Serves `BUNTING_SITE_ADDRESS` over HTTPS and proxies to the admin.                                                                                                     |
| `.env.example`              | Every setting the stack needs. Copy it to `.env`.                                                                                                                      |
| `scripts/backup.sh`         | `pg_dump` into the `backups` volume every `BACKUP_INTERVAL_SECONDS` (default daily), kept for `BACKUP_KEEP_DAYS` (default 14).                                         |
| `scripts/backup-offsite.sh` | Copies those dumps to your backup bucket every `BACKUP_OFFSITE_INTERVAL_SECONDS` (default hourly). It never deletes remote copies; add a lifecycle rule to the bucket. |

## Quick start

```bash
cp .env.example .env   # fill in every value marked REQUIRED
docker compose up -d
```

Then open `https://<BUNTING_SITE_ADDRESS>` and sign in: on a fresh install the first account to sign in becomes the admin. Save `SIGNING_KEY_SECRET` in your password manager first; backups are useless without it.

## Documentation

- First deploy, step by step: https://benjaminbriggs.github.io/Bunting-Documentation/latest/developers/admin/production-deployment/#docker-compose-production
- Every setting in `.env`: https://benjaminbriggs.github.io/Bunting-Documentation/latest/developers/admin/configuration/
- Storage and CDN (`S3_*`, `CDN_BASE_URL`): https://benjaminbriggs.github.io/Bunting-Documentation/latest/developers/admin/production-deployment/#cdn-and-signature-delivery
- Upgrading, rolling back and restoring a backup: https://benjaminbriggs.github.io/Bunting-Documentation/latest/developers/admin/upgrading/
- When something goes wrong: https://benjaminbriggs.github.io/Bunting-Documentation/latest/reference/troubleshooting/

## Using an external Postgres

Set `DATABASE_URL` in `.env`, then delete the `postgres` and `backup` services and the `depends_on` entries that name them, and point `backup-offsite` at your provider's backups or remove it. Your provider's point-in-time recovery replaces the bundled backups.
