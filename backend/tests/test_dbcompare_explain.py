"""Plain-language findings and the printable report of Database Compare."""
import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "app"))
from dbcompare import explain, reports

DS = [{"dataset_id": "customers", "name": "customers → clients", "status": "completed", "truncated": False,
       "counts": {"identical": 19930, "modified": 50, "missing_in_target": 20, "missing_in_source": 15, "rows_source": 20000, "rows_target": 19995},
       "meta": {"columns": [{"id": "c1", "source": "id", "target": "client_id", "key": True}, {"id": "c2", "source": "balance", "target": "balance", "mask": False}]}},
      {"dataset_id": "orders", "name": "orders → orders", "status": "completed", "truncated": False, "counts": {"identical": 5000, "rows_source": 5000, "rows_target": 5000}, "meta": {}}]
SUM = {"identical": 24930, "modified": 50, "missing_in_target": 20, "missing_in_source": 15, "rows_source": 25000, "rows_target": 24995}


def test_verdict_levels():
    assert explain.level_of("completed", 100, 0) == "match"
    assert explain.level_of("completed", 1000, 5) == "minor"
    assert explain.level_of("completed", 100, 50) == "major"
    assert explain.level_of("failed", 100, 0) == "failed"
    assert explain.level_of("running", 1, 0) == "running"
    assert explain.level_of("partially_completed", 1, 0) == "incomplete"


def test_summary_in_words():
    s = explain.summarize({"status": "completed", "summary": SUM}, DS, [{"dataset_id": "customers", "dataset": "customers → clients", "column": "balance", "rows": 50}])
    assert s["level"] == "minor" and s["totals"]["diff"] == 85 and s["totals"]["rows"] == 25015
    assert "25,015 rows were compared across 2 tables" in s["sentences"][0]
    assert "most of them in customers → clients (85)" in s["sentences"][1]
    lines = {d["dataset_id"]: d["line"] for d in s["datasets"]}
    assert lines["orders"] == "orders → orders: all 5,000 rows match."
    assert "50 changed, 20 only in source, 15 only in target" in lines["customers"]
    assert any("side by side" in a for a in s["advice"])


def test_column_ids_get_their_names():
    out = explain.name_columns([{"dataset_id": "customers", "col": "c1", "n": 3}, {"dataset_id": "customers", "col": "c2", "n": 50}], DS)
    assert [c["column"] for c in out] == ["id → client_id", "balance"] and out[1]["rows"] == 50


def test_report_has_verdict_charts_values_and_escapes():
    run = {"id": 7, "name": "<b>nightly</b>", "status": "completed", "summary": SUM, "consistency": {"status": "per_side", "epochs": []}, "config": {"mode": "full"},
           "warnings": [], "canon_version": "c1", "hash_alg": "blake2b-128"}
    conn = {"name": "Shop", "engine": "postgres", "environment": "test", "last_test": None}
    samples = [{"dataset_id": "customers", "diff_type": "modified", "key_text": "42", "columns": [{"id": "c2", "status": "different"}],
                "src": {"c2": "10.00"}, "tgt": {"c2": "11.00"}}]
    h = reports.build(run, {"name": "P"}, {"name": "M"}, {"version": 1}, {"source": conn, "target": conn}, DS, "admin", samples)
    assert "Small differences found" in h and "<svg" in h and "Columns that differ most" not in h  # no column stats passed
    assert "<b>balance</b> 10.00" in h and "11.00" in h and "&lt;b&gt;nightly&lt;/b&gt;" in h and "<b>nightly</b>" not in h
    assert "What the words mean" in h


def _meta(cols_src, cols_tgt):
    mk = lambda cols: {"schemas": [{"name": "s", "tables": [{"name": "t", "columns": [{"name": n, "type": ty, "family": fam, "scale": sc, "ordinal": i}
                                                                                       for i, (n, ty, fam, sc) in enumerate(cols)], "pk": []}]}]}  # noqa: E731
    return mk(cols_src), mk(cols_tgt)


def _ds(pairs):
    side = {"tables": [{"alias": "t0", "schema": "s", "table": "t"}], "joins": []}
    return {"source": side, "target": side, "columns": [{"id": f"c{i}", "source": {"alias": "t0", "column": a}, "target": {"alias": "t0", "column": b}, "status": "accepted"}
                                                         for i, (a, b) in enumerate(pairs)]}


def test_time_precision_follows_the_coarser_side():
    from dbcompare import suggest
    sm, tm = _meta([("created_at", "timestamp without time zone", "timestamp", None)], [("created", "timestamp(3) without time zone", "timestamp", None)])
    pol, notes = suggest.recommend_policy(_ds([("created_at", "created")]), sm, tm)
    assert pol == {"timestamp_precision": "ms"} and "compared to the millisecond" in notes[0]


def test_time_precision_kept_when_another_column_needs_it():
    from dbcompare import suggest
    sm, tm = _meta([("a", "timestamp", "timestamp", None), ("b", "timestamp", "timestamp", None)], [("a", "timestamp(3)", "timestamp", None), ("b", "timestamp", "timestamp", None)])
    pol, notes = suggest.recommend_policy(_ds([("a", "a"), ("b", "b")]), sm, tm)
    assert pol == {} and "need the full precision" in notes[0]


def test_numbers_are_never_rounded_automatically():
    from dbcompare import suggest
    sm, tm = _meta([("x", "numeric(12,2)", "decimal", 2)], [("x", "numeric(14,4)", "decimal", 4)])
    pol, notes = suggest.recommend_policy(_ds([("x", "x")]), sm, tm)
    assert pol == {} and "compared exactly" in notes[0]
    sm, tm = _meta([("x", "numeric(12,2)", "decimal", 2)], [("x", "numeric(12,2)", "decimal", 2)])
    assert suggest.recommend_policy(_ds([("x", "x")]), sm, tm) == ({}, [])
