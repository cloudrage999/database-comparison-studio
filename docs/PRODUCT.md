# DB Compare: the product

DB Compare compares two databases (schemas and data) and keeps the differences: which rows are missing on either side, which changed and in which columns, which keys are duplicated or empty, and which differences were reviewed and accepted. It reads only; nothing is ever written to a compared database.

It is built on the App Base platform. Everything in the other pages of `docs/` (sign-in, Team Workspace, monitoring, configuration, backups, install) applies unchanged; this page describes what DB Compare adds.

## Supported databases

| Engine | Status | What was tested |
|---|---|---|
| PostgreSQL | **Supported** | discovery, mapping, runs, every difference class, paging, review, reports and the browser workflow, end to end against real PostgreSQL 15 (`testkit/e2e/dbcompare_*.py`); read-only sessions (`tests/test_dbcompare_readonly.py`) |
| Oracle | **Experimental** | the adapter (Thin driver, 12.1 and later) and its error translation are unit-tested with a stand-in; no run against a real Oracle database in this repository. The driver (`python-oracledb`) is not part of the standard image |
| MySQL / MariaDB, SQL Server, SQLite | Not supported | — |

## Workflow (the Database Compare tab)

| Step | What happens |
|---|---|
| Projects | comparisons are grouped in projects with members: owner, editor, viewer |
| Connections | a source and a target per project, each marked production / staging / test / development; passwords are encrypted with the platform key and never sent back to a browser; a connection test says which stage failed (network, login, privileges) and warns when the account can write |
| Schema | discovery takes a snapshot of tables, columns, types, keys and indexes; two snapshots of one connection show the drift between them; two connections give a schema difference |
| Mapping | tables and columns of source and target are paired (names are suggested, also across renames like `customers` / `clients`), with the key columns, the normalization (decimal scale, float digits, timestamp precision and time zone, trimming, case, empty equals NULL, Unicode NFC, JSON key order) and masked columns; the dataset filter builder narrows what is compared. A mapping is versioned and approved before it runs |
| Quick compare | the short way: pick two databases and tables, check the keys, run |
| Run | preflight estimates the rows and warns; the run reads both sides in one read-only transaction each (a consistent snapshot where the database allows it), compares key by key in partitions, and can be watched live and cancelled |
| Results | counts per class and table, the differences page by page with the changed columns, review (expected / to fix, with a comment), plain-language findings |
| Reports | a printable HTML report, CSV and JSON exports, and sharing to a Team Workspace group |
| History | every run with its mapping version, so results stay explainable later |

## Difference classes

`identical`, `identical_normalized` (equal after the mapping's normalization), `modified`, `missing_in_source`, `missing_in_target`, `duplicate_key`, `null_key`, `ambiguous`, `read_failure`, `skipped`.

## Safety

- Read-only by construction: the engine generates every statement (no free SQL), reads in read-only transactions, and PostgreSQL sessions start with `default_transaction_read_only = on`, so even a bug cannot write. Still, use accounts that can only read; the connection test warns otherwise.
- Production connections are marked in red everywhere; a run that reads one needs an explicit confirmation and, by default, an administrator (`prod_requires_admin`).
- Masked columns are compared but their values are never shown or exported.
- Limits are administrator settings in the tab's Administration page: runs at once (2), stored difference rows per dataset (100,000; counts are always exact), rows per run, rows per export (1,000,000), retention of finished runs (90 days), and a kill switch that stops new runs and cancels running ones.

## Product code

| Path | What |
|---|---|
| `backend/app/dbcompare/` | adapters, discovery, canonical values and normalization, mapping and filters, the engine and its worker processes, scheduler, explanations, reports, API |
| `frontend-src/src/features/dbcompare/` | the tab and its pages |
| `frontend-src/src/app/product.tsx`, `backend/app/tab_access.py` | registration of the tab |
| `backend/tests/test_dbcompare*.py`, `testkit/e2e/dbcompare_*.py` | tests |

## Not done yet

- Migration planning (scripts to bring the target to the source) is not implemented. The schema difference shows what differs; nothing is generated or applied.
- A general visual SQL query builder is not part of this product; the dataset filter builder only narrows what is compared.
- Scheduled (recurring) comparisons are not implemented; runs are started by a person.
- MySQL / MariaDB, SQL Server and SQLite adapters.
