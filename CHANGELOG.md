# Changelog

All notable changes to DB Compare. Dates are release dates on `develop`. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## Unreleased (2027-01-01)

### Fixed
- **"Failed to fetch dynamically imported module" after an update**: a page opened before the server was updated asked for code files that no longer exist. Every part loaded on first use now goes through `lib/lazyLoad.ts`, which reloads the page once when that happens (never in a loop) and otherwise shows a "needs a page reload" box. The page is sent with `Cache-Control: no-cache` (backend and nginx, also as `/static/index.html`), the content-hashed code files as immutable. From Market Simulator.

### Added
- **File compare** (a section of its own, no project needed): two text files side by side with the lines aligned (Myers diff), the cursor's line, column and byte (counted from 1) and the selected bytes in hex, Alt + drag for a column block, only-differences view, previous / next difference, and the differences as CSV. Everything stays in the browser. From Market Simulator's Compare tab.

## Unreleased

### Added
- GitHub Actions (`.github/`): CI on every push to `main` / `develop` and on pull requests (backend ruff and pytest with Redis; front end typecheck, lint, contrast checks and build; `bash -n` and shellcheck errors on every shell script; a vulnerability report of the Python and npm dependencies), a release workflow for `v*` tags (the same checks, then the source with the built front end and its SHA-256 on a GitHub release), Dependabot, issue templates and a pull request template.

### Fixed
- `ci/test-frontend.sh` typechecked nothing: `tsc --noEmit` on the root `tsconfig.json`, which only holds project references. It now checks `tsconfig.app.json`.
- `testkit/env.sh` (and `testkit/e2e/product_suites.sh`) declare their shell, so shellcheck reads them.

### Added (DB Compare)
- The Database Compare tab: projects, connections, schema discovery and differences, versioned mappings with normalization, read-only runs by worker processes, difference classes, review, HTML report, CSV and JSON exports. PostgreSQL supported; Oracle experimental.
- Every PostgreSQL session of a comparison starts with `default_transaction_read_only = on`.
- `docs/PRODUCT.md`, screenshots, `testkit/e2e/dbcompare_*` suites.

### Removed
- Monitoring › Infrastructure (watching servers over SSH) and Remote Access (terminals, files and desktops of other machines), with the desktop gateway container (guacd), its nginx routes, sizing and install steps, the SSH library, the Grafana dashboard and their tests. Reaching and watching other servers is what Remote Gate, built on this platform, is for; the base keeps only what every web application needs.
- `REDIS_URL` from the Configuration page: it is an install setting (`docker/.env`); a wrong value saved in the page would have stopped the next start and could not be fixed from there.

### Changed
- Admin Panel: the separate Tab access grid is replaced by a **Tabs** button in each person's row of User Management (and in its right-click menu), opening one switch per tab.
- Configuration › System is now **Settings**: every setting in plain words, in groups (Sign-in, Team Workspace storage, Backups, Audit log), with its value and unit, whether it is the default, and a dialog made for its kind (a choice, a number with its range, text, a secret) with "Use the default". Values are checked on the server by kind (`MFA_REQUIRED` now refuses anything but off, admins, all). Products add their own settings with `app_config.register()`.
- Configuration › Infrastructure secrets is now **Secrets**, listing each secret by name.

### Added
- The server refuses the API of a tab an administrator turned off for a person (403 `tab_off`, `TabGuard` in `tab_access.py`); before, the tab was only hidden. Shared parts (own profile, pictures, finding a colleague) stay available. The chat bubble is not shown to a person whose Team Workspace is off.

### Security
- Audit events are written durably (retried, then spooled to disk and replayed) and hash-chained; `GET /api/admin/audit/verify` finds changed, inserted or deleted rows. Every request has a correlation id (`X-Request-ID`) recorded with its events. A remote session opens only when its opening is recorded (`audit_policy`).

### Added
- Monitoring shows the audit trail state; `GET /api/admin/audit/health`; Prometheus `dbcompare_audit_spool_pending`, `dbcompare_audit_events`.
- Migration `0001_audit_chain`. Platform migrations use 0001-0499, products 0500 and up.

### Changed
- Documentation is now Markdown in `docs/` (installation, user guide, architecture, API, configuration, security model, threat model, backup and recovery, testing, development, troubleshooting, ADRs), shipped with every release package. The Word/PDF generator and the PDFs are removed.
- README rewritten with screenshots of the current UI.
- The WebSocket manager batches nothing by default; a product registers the message types it wants batched (`BATCHABLE_TYPES`).
- Browser storage keys and the Grafana cookie use the platform prefix (`dbcompare.*`, `dbcompare_grafana`), which `new-product.py` renames per product.
- Install and update scripts use the `APP_` prefix for their tuning variables (`APP_HEALTH_TIMEOUT`, `APP_KEEP_IMAGES`, …).
- The local test stack uses its own database role (`app`/`app` by default, `KIT_PG_USER`/`KIT_PG_PASSWORD`).

### Removed
- Leftovers from the application DB Compare was extracted from: message-type names, sample data, styles, password-list entries, wheel checksums of unused clients, a test for a chart module that is not in the platform.
- The shipped default database password and its rotation path. Development uses the placeholder `change-me`, which the backend refuses outside `ENVIRONMENT=development`.

### Fixed
- An existing database volume with no `POSTGRES_PASSWORD` in `docker/.env` now stops the install with instructions, instead of continuing with a password that cannot match.
- `ci/test-frontend.sh` called scripts that do not exist in the platform; it now runs the contrast check.

## 2026-12-19

### Changed
- Installer, updater, native installer, preflight, secrets, resource sizing, backup, DR and CI reduced to the platform's own services (backends, PostgreSQL, Redis, guacd, nginx, monitoring).
- Test kit: ports, database and Redis from the environment; database created from `schema.sql`; tabs read from the page.
- The first administrator joins the Administrators team group at sign-in.

## 2026-12-18

### Added
- `scripts/new-product.py`: turns a copy of DB Compare into a new product (identity, brand, CSP hash).

### Changed
- Identity: DB Compare everywhere (containers, volumes, metrics, units, Grafana dashboards, `dbcompare_db`).
- Terminal: full screen, font size, scrollback, block cursor; keeps drawing after a remount.
- Team Workspace: group scope at the end of the section bar.

## 2026-12-11 – 2026-12-12

### Added
- Initial platform, extracted from an earlier internal application: accounts and sign-in (password policy, lockout, captcha, TOTP), Team Workspace, Monitoring with the Infrastructure Center and Remote Access, Configuration, Admin Panel, Logs, Personalise, offline install and update, backups and disaster recovery.
