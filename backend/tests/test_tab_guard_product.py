"""DB Compare's own tab is guarded like the platform's: its API belongs to the 'dbcompare' tab."""
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "app"))
os.environ.setdefault("ENVIRONMENT", "development")
import tab_access  # noqa: E402


def test_the_product_tab_owns_its_api():
    assert "dbcompare" in tab_access.TABS
    for p in ("/api/dbcompare", "/api/dbcompare/projects", "/api/dbcompare/runs/3"):
        assert tab_access.tab_of("GET", p) == "dbcompare", p
    assert tab_access.tab_of("GET", "/api/dbcomparex") is None
