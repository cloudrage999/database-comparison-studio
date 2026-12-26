# DB Compare

Compare two databases, schemas and data, and keep the differences. DB Compare tells you which rows are missing on either side, which changed and in which columns, which keys are duplicated or empty, and lets your team review and accept differences, with a report anyone can read. It only reads: nothing is ever written to a compared database.

Built on [App Base](docs/ARCHITECTURE.md) (FastAPI, React and TypeScript, PostgreSQL, Redis, nginx; one Docker Compose stack, installed offline).

![Results of a comparison](docs/images/dbc_results.png)

## What it does

| | |
|---|---|
| Connections | source and target per project, marked production / staging / test / development; passwords encrypted and never sent back to a browser; a connection test that says which stage failed and warns when the account can write |
| Schema | discovery snapshots, drift between snapshots, schema difference between two databases |
| Mapping | tables and columns paired (suggested, also across renames), key columns, normalization (decimal scale, timestamp precision and time zone, trimming, case, empty equals NULL, Unicode, JSON key order), masked columns; versioned and approved before it runs |
| Runs | preflight estimate, read-only consistent reads, key-by-key comparison in partitions by separate worker processes, live progress, cancel, resume after a lost worker |
| Results | exact counts per class (identical, identical after normalization, modified, missing in source, missing in target, duplicate key, empty key …), differences page by page with the changed columns, review with a disposition and a comment, plain-language findings |
| Reports | printable HTML report, CSV and JSON exports, sharing to a Team Workspace group |
| Safety | read-only by construction and by session setting, production connections need confirmation and an administrator, masked values never shown, limits and a kill switch |

<table>
<tr>
<td><img src="docs/images/dbc_mapping.png" alt="Mapping: source and target columns paired"></td>
<td><img src="docs/images/dbc_overview.png" alt="Overview: projects and recent runs"></td>
</tr>
<tr>
<td><img src="docs/images/dbc_connections.png" alt="Connections"></td>
<td><img src="docs/images/dbc_history.png" alt="History and reports"></td>
</tr>
</table>

And everything the platform brings: sign-in with optional two-step verification, roles and audit log, Team Workspace, monitoring, configuration, backups, offline install and update.

## Supported databases

| Engine | Status |
|---|---|
| PostgreSQL | supported, tested end to end against real PostgreSQL |
| Oracle | experimental: the adapter exists and is unit-tested, but has not been run against a real Oracle database here, and its driver is not in the standard image |
| MySQL / MariaDB, SQL Server, SQLite | not supported |

## Not included yet

Migration scripts (bringing the target to the source), a general SQL query builder, recurring scheduled comparisons, and the engines listed as not supported. Details in [docs/PRODUCT.md](docs/PRODUCT.md).

## Quick start

Development: `scripts/linux/dev-setup.sh` (or the macOS / Windows script), then https://localhost. Without Docker: `bash testkit/stack.sh up`, then `python3 testkit/e2e/dbcompare_seed.py` for two sample schemas with known differences. See [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md).

Server: build one package with `./make-release.sh`, carry it to the server, run `sudo ./install.sh --dir /opt/dbcompare --host <name>`. See [docs/INSTALL.md](docs/INSTALL.md).

## Documentation

| | |
|---|---|
| [The product](docs/PRODUCT.md) | workflow, difference classes, safety, supported databases, what is not done |
| [User guide](docs/USER-GUIDE.md) | the platform tabs |
| [Installation](docs/INSTALL.md) · [Configuration](docs/CONFIGURATION.md) · [Backup and recovery](docs/BACKUP-RECOVERY.md) | operations |
| [Architecture](docs/ARCHITECTURE.md) · [API](docs/API.md) · [Development](docs/DEVELOPMENT.md) · [Testing](docs/TESTING.md) | for contributors |
| [Security model](docs/SECURITY-MODEL.md) · [Threat model](docs/THREAT-MODEL.md) · [Troubleshooting](docs/TROUBLESHOOTING.md) | |
| [Contributing](CONTRIBUTING.md) · [Security policy](SECURITY.md) · [Changelog](CHANGELOG.md) | |

## Status

Tested here: the backend suite (including the comparison engine and read-only sessions) against PostgreSQL and Redis, the API and the browser workflow of Database Compare against two seeded PostgreSQL schemas, the platform's browser suite, and the install and update scripts against a simulated Docker daemon. Not yet verified: Oracle against a real database, a full install on a real Docker host.
