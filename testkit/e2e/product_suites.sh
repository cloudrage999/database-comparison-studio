# shellcheck shell=bash
# DB Compare's own suites (sourced by run_all.sh): a seeded pair of PostgreSQL schemas with known differences, the API end to
# end (connections, discovery, mapping, runs, differences, reports), and the quick comparison in the browser.
suite dbc-seed         "$PY" testkit/e2e/dbcompare_seed.py
suite dbc-api          "$PY" testkit/e2e/dbcompare_check.py
suite dbc-quick-ui     python3 testkit/e2e/dbcompare_quick_ui.py
suite file-compare   python3 testkit/e2e/file_compare_ui.py
