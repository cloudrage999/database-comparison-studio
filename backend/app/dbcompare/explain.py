"""What a comparison found, in plain words: one verdict, a few sentences, one line per dataset, and the columns that differ
most. The studio's Results page and the printable report both use this, so they always say the same thing."""
from __future__ import annotations

from typing import Any, Dict, List, Optional

# every class of row, with a short name and what it means for someone who does not know the engine
MEANING: Dict[str, Dict[str, str]] = {
    "identical": {"label": "Identical", "means": "The row exists on both sides with exactly the same values."},
    "identical_normalized": {"label": "Identical after normalization",
                             "means": "Same values once formatting is ignored (for example 1.50 and 1.5, trailing spaces, or time zones)."},
    "modified": {"label": "Changed", "means": "The row exists on both sides, but at least one value is different."},
    "missing_in_target": {"label": "Only in source", "means": "The row is in the source database but not in the target."},
    "missing_in_source": {"label": "Only in target", "means": "The row is in the target database but not in the source."},
    "duplicate_key": {"label": "Duplicate key", "means": "More than one row has the same matching key, so they cannot be paired with certainty."},
    "null_key": {"label": "Empty key", "means": "The matching key is empty (NULL) on this row, so it cannot be paired."},
    "ambiguous": {"label": "Ambiguous match", "means": "The row could be paired with more than one row on the other side."},
    "read_failure": {"label": "Read failure", "means": "Part of the data could not be read, so it was not compared."},
    "skipped": {"label": "Skipped", "means": "Not compared (outside the chosen scope)."},
}
DIFF_KINDS = ("modified", "missing_in_target", "missing_in_source", "duplicate_key", "null_key", "ambiguous", "read_failure")
SAME_KINDS = ("identical", "identical_normalized")

LEVELS = {
    "match": {"title": "The databases match", "color": "#16a34a"},
    "minor": {"title": "Small differences found", "color": "#d97706"},
    "major": {"title": "Significant differences found", "color": "#dc2626"},
    "incomplete": {"title": "The comparison is incomplete", "color": "#9333ea"},
    "failed": {"title": "The comparison failed", "color": "#b91c1c"},
    "running": {"title": "The comparison is still running", "color": "#2563eb"},
}
FAILED = ("failed", "cancelled", "invalidated")
FINISHED_OK = ("completed", "completed_with_warnings", "partially_completed")


def _i(v: Any) -> int:
    try:
        return int(v or 0)
    except (TypeError, ValueError):
        return 0


def _n(v: int) -> str:
    return f"{v:,}"


def _pct(a: int, b: int) -> float:
    return round(100.0 * a / b, 2) if b else 0.0


def _rows(c: Dict[str, Any]) -> Dict[str, int]:
    out = {k: _i(c.get(k)) for k in (*SAME_KINDS, *DIFF_KINDS, "rows_source", "rows_target", "matched_keys")}
    out["same"] = out["identical"] + out["identical_normalized"]
    out["diff"] = sum(out[k] for k in DIFF_KINDS)
    out["total"] = out["same"] + out["diff"]
    return out


def level_of(status: str, same: int, diff: int) -> str:
    if status in FAILED:
        return "failed"
    if status not in FINISHED_OK:
        return "running"
    total = same + diff
    if status == "partially_completed":
        return "incomplete"
    if not diff:
        return "match"
    # under 1 % of the rows (and not every row) is a small difference; anything more is significant
    return "minor" if total and diff / total < 0.01 else "major"


def _dataset_line(name: str, r: Dict[str, int]) -> str:
    if not r["total"]:
        return f"{name}: no rows were compared."
    if not r["diff"]:
        return f"{name}: all {_n(r['total'])} rows match."
    bits = []
    if r["modified"]: bits.append(f"{_n(r['modified'])} changed")
    if r["missing_in_target"]: bits.append(f"{_n(r['missing_in_target'])} only in source")
    if r["missing_in_source"]: bits.append(f"{_n(r['missing_in_source'])} only in target")
    if r["duplicate_key"]: bits.append(f"{_n(r['duplicate_key'])} with a duplicate key")
    if r["null_key"]: bits.append(f"{_n(r['null_key'])} with an empty key")
    if r["read_failure"]: bits.append(f"{_n(r['read_failure'])} not readable")
    if r["ambiguous"]: bits.append(f"{_n(r['ambiguous'])} ambiguous")
    return f"{name}: {_pct(r['same'], r['total']):g}% match — " + ", ".join(bits) + "."


def advice(r: Dict[str, int]) -> List[str]:
    """What to look at next, most useful first."""
    out = []
    if r["read_failure"]:
        out.append("Some data could not be read: open the run's events to see which table and why (usually a missing privilege or a timeout), fix it and run again.")
    if r["modified"]:
        out.append("Open the changed rows to see the old and new value side by side; the columns that differ most are listed below.")
    if r["missing_in_target"] or r["missing_in_source"]:
        out.append("Rows on one side only usually mean a load or a replication did not finish, or a filter differs between the two databases.")
    if r["duplicate_key"] or r["null_key"]:
        out.append("Duplicate or empty keys mean the chosen key does not identify one row: pick a unique column (Mapping › Matching key) for exact results.")
    if not out:
        out.append("Nothing to fix. Keep the report as evidence, or schedule the same comparison again to watch for drift.")
    return out


def summarize(run: Dict[str, Any], datasets: List[Dict[str, Any]], columns: Optional[List[Dict[str, Any]]] = None) -> Dict[str, Any]:
    """The verdict of a run. `columns` is [{dataset_id, column, rows}] (from top_columns)."""
    tot = _rows(run.get("summary") or {})
    status = str(run.get("status") or "")
    lvl = level_of(status, tot["same"], tot["diff"])
    per = []
    for d in datasets:
        r = _rows(d.get("counts") or {})
        per.append({"dataset_id": d.get("dataset_id"), "name": d.get("name"), "status": d.get("status"), "rows": r["total"], "same": r["same"], "diff": r["diff"],
                    "match_pct": _pct(r["same"], r["total"]), "line": _dataset_line(str(d.get("name") or d.get("dataset_id")), r),
                    "level": level_of(str(d.get("status") or status), r["same"], r["diff"]) if d.get("status") else lvl})
    sentences: List[str] = []
    if lvl == "failed":
        sentences.append(f"The run stopped before it finished ({status.replace('_', ' ')}). {str(run.get('error') or '').strip()}".strip())
    elif lvl == "running":
        sentences.append("Results so far are partial; they are final when the run completes.")
    else:
        n_ds = len(per)
        sentences.append(f"{_n(tot['total'])} rows were compared across {n_ds} table{'s' if n_ds != 1 else ''}: "
                         f"{_pct(tot['same'], tot['total']):g}% are the same on both sides.")
        if tot["diff"]:
            worst = max(per, key=lambda p: p["diff"], default=None)
            sentences.append(f"{_n(tot['diff'])} row{'s' if tot['diff'] != 1 else ''} differ"
                             + (f"; most of them in {worst['name']} ({_n(worst['diff'])})." if worst and len(per) > 1 else "."))
        if tot["identical_normalized"]:
            sentences.append(f"{_n(tot['identical_normalized'])} rows differ only in formatting and count as the same.")
        if lvl == "incomplete":
            sentences.append("Some tables could not be compared completely, so the totals are a lower bound.")
    breakdown = [{"kind": k, "label": MEANING[k]["label"], "means": MEANING[k]["means"], "rows": tot[k]} for k in (*SAME_KINDS, *DIFF_KINDS) if tot[k]]
    return {"level": lvl, "title": LEVELS[lvl]["title"], "color": LEVELS[lvl]["color"], "sentences": sentences, "advice": advice(tot) if lvl not in ("running",) else [],
            "totals": {"rows": tot["total"], "same": tot["same"], "diff": tot["diff"], "match_pct": _pct(tot["same"], tot["total"]),
                       "rows_source": tot["rows_source"], "rows_target": tot["rows_target"]},
            "breakdown": breakdown, "datasets": per, "columns": columns or []}


TOP_COLUMNS_SQL = ("SELECT d.dataset_id, c->>'id' AS col, COUNT(*) AS n FROM dbc_differences d, jsonb_array_elements(d.columns) c "
                   "WHERE d.run_id = :r AND c->>'status' = 'different' GROUP BY 1, 2 ORDER BY 3 DESC LIMIT 15")


def name_columns(rows: List[Dict[str, Any]], datasets: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """Column ids of TOP_COLUMNS_SQL in the names people know (source → target)."""
    names: Dict[tuple, str] = {}
    ds_name: Dict[str, str] = {}
    for d in datasets:
        ds_name[str(d.get("dataset_id"))] = str(d.get("name") or d.get("dataset_id"))
        for c in ((d.get("meta") or {}).get("columns") or []):
            s, t = c.get("source"), c.get("target")
            names[(str(d.get("dataset_id")), c.get("id"))] = s if s == t else f"{s} → {t}"
    return [{"dataset_id": r["dataset_id"], "dataset": ds_name.get(str(r["dataset_id"]), r["dataset_id"]),
             "column": names.get((str(r["dataset_id"]), r["col"]), r["col"]), "rows": _i(r["n"])} for r in rows]
