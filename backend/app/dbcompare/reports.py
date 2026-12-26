"""Report of a comparison run as one self-contained, printable HTML page (Print -> Save as PDF).

Written for the person who has to act on it, not for the engine: the verdict and what it means come first, then charts and
tables, then the rows that differ (values side by side), and the technical record (snapshots, rules, keys) at the end."""
from __future__ import annotations

import html
import math
from typing import Any, Dict, List, Optional

from .explain import MEANING, summarize

LABEL = {k: v["label"] for k, v in MEANING.items()}
COLOR = {"identical": "#16a34a", "identical_normalized": "#4ade80", "modified": "#f59e0b", "missing_in_source": "#3b82f6", "missing_in_target": "#8b5cf6",
         "duplicate_key": "#ef4444", "null_key": "#f97316", "ambiguous": "#ec4899", "read_failure": "#b91c1c", "skipped": "#94a3b8"}


def e(v: Any) -> str:
    return html.escape("" if v is None else str(v))


def n(v: Any) -> str:
    try:
        return f"{int(v):,}"
    except (TypeError, ValueError):
        return "–"


def _val(v: Any) -> str:
    if v is None:
        return '<span class="null">empty</span>'
    if isinstance(v, dict):
        v = next((v[k] for k in ("$n", "$t", "$s", "$j", "$x") if k in v), v)
    s = str(v)
    return e(s if len(s) <= 80 else s[:77] + "…")


def _donut(parts: List[Dict[str, Any]], centre: str, sub: str) -> str:
    """An SVG ring of the row classes (no script, prints as is)."""
    tot = sum(p["rows"] for p in parts) or 1
    r, w, c = 54, 16, 2 * math.pi * 54
    off, segs = 0.0, []
    for p in parts:
        frac = p["rows"] / tot
        if frac <= 0:
            continue
        ln = max(frac * c - (1.5 if len(parts) > 1 else 0), 0.8)
        segs.append(f'<circle r="{r}" cx="70" cy="70" fill="none" stroke="{COLOR.get(p["kind"], "#64748b")}" stroke-width="{w}" '
                    f'stroke-dasharray="{ln:.2f} {c:.2f}" stroke-dashoffset="{-off:.2f}" transform="rotate(-90 70 70)"><title>{e(p["label"])}: {n(p["rows"])}</title></circle>')
        off += frac * c
    return (f'<svg viewBox="0 0 140 140" width="150" height="150" role="img" aria-label="{e(centre)} {e(sub)}">'
            f'<circle r="{r}" cx="70" cy="70" fill="none" stroke="#e2e8f0" stroke-width="{w}"/>{"".join(segs)}'
            f'<text x="70" y="68" text-anchor="middle" font-size="22" font-weight="800" fill="#0f172a">{e(centre)}</text>'
            f'<text x="70" y="88" text-anchor="middle" font-size="10" fill="#64748b" letter-spacing="1">{e(sub)}</text></svg>')


def _hbar(frac: float, color: str) -> str:
    return f'<div class="hb"><i style="width:{max(0.0, min(frac, 1.0)) * 100:.2f}%;background:{color}"></i></div>'


def build(run: Dict[str, Any], project: Dict[str, Any], mapping: Dict[str, Any], version: Dict[str, Any], conns: Dict[str, Dict[str, Any]],
          datasets: List[Dict[str, Any]], operator: str, samples: List[Dict[str, Any]], insights: Optional[Dict[str, Any]] = None) -> str:
    ins = insights or summarize(run, datasets)
    tot = ins["totals"]
    sm = run.get("summary") or {}
    cons = run.get("consistency") or {}
    src, tgt = conns["source"], conns["target"]
    env_badge = lambda c: f'<span class="env env-{e(c["environment"])}">{e(c["environment"]).upper()}</span>'  # noqa: E731

    # ---- the verdict ----
    sentences = "".join(f"<p>{e(s)}</p>" for s in ins["sentences"])
    advice = "".join(f"<li>{e(a)}</li>" for a in ins["advice"])
    kpis = [("Rows compared", n(tot["rows"]), ""), ("Match rate", f'{tot["match_pct"]:g}%', ""), ("Rows that differ", n(tot["diff"]), "warn" if tot["diff"] else ""),
            ("Source rows", n(tot["rows_source"]), ""), ("Target rows", n(tot["rows_target"]), "")]
    kpi_html = "".join(f'<div class="kpi {cls}"><span>{e(k)}</span><b>{v}</b></div>' for k, v, cls in kpis)

    # ---- what the rows are ----
    parts = ins["breakdown"]
    legend = "".join(f'<tr><td><i class="sw" style="background:{COLOR.get(p["kind"], "#64748b")}"></i><b>{e(p["label"])}</b><div class="sub">{e(p["means"])}</div></td>'
                     f'<td class="r num">{n(p["rows"])}</td><td class="r sub">{(p["rows"] / (tot["rows"] or 1) * 100):.2f}%</td></tr>' for p in parts)
    donut = _donut(parts, f'{tot["match_pct"]:g}%', "MATCH")

    # ---- per table ----
    by_id = {str(d.get("dataset_id")): d for d in datasets}
    ds_rows = []
    for p in ins["datasets"]:
        d = by_id.get(str(p["dataset_id"])) or {}
        c = d.get("counts") or {}
        lv = p.get("level") or "match"
        dot = {"match": "#16a34a", "minor": "#d97706", "major": "#dc2626", "failed": "#b91c1c", "incomplete": "#9333ea"}.get(lv, "#2563eb")
        ds_rows.append(
            f'<tr><td><span class="dot" style="background:{dot}"></span><b>{e(p["name"])}</b><div class="sub">{e(p["line"].split(": ", 1)[-1])}</div>'
            f'{"<div class=sub>Filter: " + e((d.get("meta") or {}).get("filter")) + "</div>" if (d.get("meta") or {}).get("filter") else ""}</td>'
            f'<td style="min-width:150px">{_hbar(p["match_pct"] / 100, "#16a34a")}<div class="sub">{p["match_pct"]:g}% match</div></td>'
            f'<td class="r num">{n(c.get("rows_source"))}</td><td class="r num">{n(c.get("rows_target"))}</td>'
            f'<td class="r num">{n(c.get("modified"))}</td><td class="r num">{n(c.get("missing_in_target"))}</td><td class="r num">{n(c.get("missing_in_source"))}</td>'
            f'<td class="r num">{n((c.get("duplicate_key") or 0) + (c.get("null_key") or 0))}</td>'
            f'<td class="r num"><b>{n(p["diff"])}</b>{"<div class=warn>details capped</div>" if d.get("truncated") else ""}</td></tr>')

    # ---- columns that differ most ----
    cols = ins.get("columns") or []
    cmax = max([c["rows"] for c in cols] or [1])
    col_html = "".join(f'<tr><td><b>{e(c["column"])}</b><div class="sub">{e(c["dataset"])}</div></td><td style="width:55%">{_hbar(c["rows"] / cmax, "#f59e0b")}</td>'
                       f'<td class="r num">{n(c["rows"])}</td></tr>' for c in cols[:12])

    # ---- the first rows that differ ----
    names: Dict[tuple, str] = {}
    for d in datasets:
        for c in ((d.get("meta") or {}).get("columns") or []):
            names[(str(d.get("dataset_id")), c.get("id"))] = c.get("source") if c.get("source") == c.get("target") else f'{c.get("source")} → {c.get("target")}'
    ds_name = {str(d.get("dataset_id")): d.get("name") for d in datasets}
    samp = []
    for s in samples[:40]:
        did = str(s.get("dataset_id"))
        changed = [c.get("id") for c in (s.get("columns") or []) if c.get("status") == "different"]
        sv, tv = s.get("src") or {}, s.get("tgt") or {}
        detail = "".join(f'<div class="chg"><b>{e(names.get((did, cid), cid))}</b> {_val(sv.get(cid))} <span class="arr">→</span> {_val(tv.get(cid))}</div>' for cid in changed[:4])
        if len(changed) > 4:
            detail += f'<div class="sub">and {len(changed) - 4} more column(s)</div>'
        if not detail:
            detail = {"missing_in_target": "Not found in the target", "missing_in_source": "Not found in the source", "duplicate_key": "Key used by more than one row",
                      "null_key": "The key is empty"}.get(s.get("diff_type"), "")
            detail = f'<span class="sub">{e(detail)}</span>'
        samp.append(f'<tr><td><span class="t" style="background:{COLOR.get(s.get("diff_type"), "#64748b")}">{e(LABEL.get(s.get("diff_type"), s.get("diff_type")))}</span></td>'
                    f'<td>{e(ds_name.get(did, did))}</td><td><code>{e(str(s.get("key_text") or "")[:120]) or "–"}</code></td><td>{detail}</td></tr>')

    # ---- the technical record ----
    keys = "".join(f"<li><b>{e(d['name'])}</b>: {e(', '.join(c['source'] + ' ↔ ' + c['target'] for c in (d.get('meta') or {}).get('columns', []) if c.get('key')) or 'fingerprint of all compared columns')}</li>"
                   for d in datasets)
    snaps = "".join(f"<li>Source <code>{e(ep['source'].get('snapshot_id'))}</code> at {e(ep['source'].get('snapshot_at'))} — target <code>{e(ep['target'].get('snapshot_id'))}</code> "
                    f"at {e(ep['target'].get('snapshot_at'))}</li>" for ep in cons.get("epochs") or [])
    warns = "".join(f"<li>{e(w)}</li>" for w in list(run.get("warnings") or []) + list(cons.get("warnings") or []))
    cons_words = {"per_side": "each database read in its own consistent snapshot", "none": "no snapshot (each query sees its own moment)",
                  "shared": "one shared snapshot"}.get(str(cons.get("status")), str(cons.get("status") or "–").replace("_", " "))
    glossary = "".join(f"<dt>{e(v['label'])}</dt><dd>{e(v['means'])}</dd>" for k, v in MEANING.items() if k != "skipped")
    lvl_color = ins["color"]

    return f"""<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>Comparison report — {e(run.get('name') or f"run {run['id']}")}</title>
<style>
*{{box-sizing:border-box}}body{{font:13px/1.5 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;color:#0f172a;margin:0;background:#f8fafc}}
.page{{max-width:1100px;margin:0 auto;padding:32px}}h1{{font-size:24px;margin:2px 0}}h2{{font-size:13px;margin:26px 0 10px;text-transform:uppercase;letter-spacing:.08em;color:#475569}}
.hero{{background:linear-gradient(135deg,#312e81,#6d28d9 55%,#a21caf);color:#fff;border-radius:20px;padding:22px 26px}}.hero .sub{{color:#e9d5ff}}
.verdict{{display:flex;gap:16px;align-items:flex-start;background:#fff;border:1px solid #e2e8f0;border-left:8px solid {lvl_color};border-radius:16px;padding:16px 20px;margin-top:16px}}
.verdict .badge{{display:inline-block;background:{lvl_color};color:#fff;font-weight:800;border-radius:999px;padding:3px 12px;font-size:12px;letter-spacing:.04em}}
.verdict h3{{margin:6px 0 4px;font-size:20px;color:{lvl_color}}}.verdict p{{margin:2px 0}}.verdict ul{{margin:8px 0 0;padding-left:18px;color:#334155}}
.grid{{display:grid;grid-template-columns:repeat(5,1fr);gap:10px;margin-top:14px}}.kpi{{background:#fff;border:1px solid #e2e8f0;border-radius:14px;padding:10px 14px}}
.kpi span{{display:block;font-size:11px;color:#64748b;text-transform:uppercase;letter-spacing:.05em}}.kpi b{{display:block;font-size:22px;font-variant-numeric:tabular-nums}}.kpi.warn b{{color:#d97706}}
.card{{background:#fff;border:1px solid #e2e8f0;border-radius:16px;padding:14px 18px}}.two{{display:grid;grid-template-columns:200px 1fr;gap:16px;align-items:center}}
table{{width:100%;border-collapse:collapse}}th,td{{padding:7px 8px;border-bottom:1px solid #eef2f7;text-align:left;vertical-align:top}}tr:last-child td{{border-bottom:0}}
th{{font-size:10.5px;text-transform:uppercase;color:#64748b;letter-spacing:.05em;background:#f8fafc}}.r{{text-align:right}}.num{{font-variant-numeric:tabular-nums;white-space:nowrap}}
.sub{{color:#64748b;font-size:11.5px}}code{{font:12px ui-monospace,Consolas,monospace;background:#f1f5f9;padding:1px 5px;border-radius:4px}}
.sw{{display:inline-block;width:10px;height:10px;border-radius:3px;margin-right:7px;vertical-align:middle}}.dot{{display:inline-block;width:9px;height:9px;border-radius:50%;margin-right:7px}}
.hb{{height:9px;border-radius:5px;background:#eef2f7;overflow:hidden;margin-top:4px}}.hb i{{display:block;height:100%;border-radius:5px}}
.env{{font-size:10px;font-weight:800;padding:2px 7px;border-radius:999px;letter-spacing:.06em}}.env-production{{background:#dc2626;color:#fff}}.env-staging{{background:#f59e0b;color:#111}}
.env-test{{background:#0ea5e9;color:#fff}}.env-development{{background:#64748b;color:#fff}}.warn{{color:#b45309;font-size:11px}}
.t{{color:#fff;border-radius:999px;padding:1px 8px;font-size:11px;font-weight:700;white-space:nowrap}}.chg{{margin:1px 0}}.arr{{color:#94a3b8;margin:0 4px}}.null{{color:#94a3b8;font-style:italic}}
dl{{display:grid;grid-template-columns:190px 1fr;gap:4px 12px;margin:0}}dt{{color:#64748b}}dd{{margin:0}}.foot{{margin-top:22px;color:#94a3b8;font-size:11px;text-align:center}}
@media print{{body{{background:#fff}}.page{{padding:0}}.hero,.verdict,.t,.sw,.dot,.hb i,.env{{-webkit-print-color-adjust:exact;print-color-adjust:exact}}.card,.verdict,tr{{break-inside:avoid}}}}
</style></head><body><div class="page">
<div class="hero"><div class="sub">Database Compare · {e(project['name'])}</div><h1>{e(run.get('name') or f"Run {run['id']}")}</h1>
<div class="sub">{e(src['name'])} ({e(src['environment'])}) compared with {e(tgt['name'])} ({e(tgt['environment'])}) · finished {e(str(run.get('finished_at') or '–')[:19].replace('T', ' '))} · by {e(operator)}</div></div>
<div class="verdict"><div><span class="badge">{e(ins['level'].upper())}</span><h3>{e(ins['title'])}</h3>{sentences}{f'<ul>{advice}</ul>' if advice else ''}</div></div>
<div class="grid">{kpi_html}</div>
<h2>What the rows are</h2><div class="card two"><div>{donut}</div><table><tbody>{legend or '<tr><td class="sub">No rows were compared.</td></tr>'}</tbody></table></div>
<h2>Tables</h2><div class="card" style="padding:0;overflow:hidden"><table><thead><tr><th>Table</th><th>Match</th><th class="r">Source rows</th><th class="r">Target rows</th>
<th class="r">Changed</th><th class="r">Only in source</th><th class="r">Only in target</th><th class="r">Key problems</th><th class="r">Differ</th></tr></thead><tbody>{''.join(ds_rows)}</tbody></table></div>
{f'<h2>Columns that differ most</h2><div class="card"><table><tbody>{col_html}</tbody></table><div class="sub">Rows whose value in this column is different on the two sides.</div></div>' if col_html else ''}
{f'<h2>Warnings</h2><div class="card"><ul>{warns}</ul></div>' if warns else ''}
{f'<h2>First rows that differ</h2><div class="card" style="padding:0;overflow:hidden"><table><thead><tr><th>Kind</th><th>Table</th><th>Key</th><th>What differs (source → target)</th></tr></thead><tbody>{"".join(samp)}</tbody></table></div><div class="sub" style="margin-top:6px">The first {len(samp)} of {n(tot["diff"])}. The complete list can be exported as CSV or JSON from Results; masked columns show as masked.</div>' if samp else ''}
<h2>How it was compared</h2><div class="card"><dl>
<dt>Source</dt><dd>{env_badge(src)} <b>{e(src['name'])}</b> — {e(src['engine'])} {e((src.get('last_test') or {}).get('identity', {}).get('version', ''))}</dd>
<dt>Target</dt><dd>{env_badge(tgt)} <b>{e(tgt['name'])}</b> — {e(tgt['engine'])} {e((tgt.get('last_test') or {}).get('identity', {}).get('version', ''))}</dd>
<dt>Mapping</dt><dd>“{e(mapping['name'])}” version {e(version['version'])} (schema snapshots #{e(version.get('source_snapshot_id'))} / #{e(version.get('target_snapshot_id'))})</dd>
<dt>Scope</dt><dd>{'every row' if (run.get('config') or {}).get('mode', 'full') == 'full' else 'filtered rows only'}</dd>
<dt>Run</dt><dd>#{e(run['id'])} · {e(str(run['status']).replace('_', ' '))} · started {e(str(run.get('started_at') or '–')[:19].replace('T', ' '))}</dd>
<dt>Consistency</dt><dd>{e(cons_words)}<ul style="margin:4px 0">{snaps}</ul></dd>
<dt>Rows matched by</dt><dd><ul style="margin:0;padding-left:18px">{keys}</ul></dd>
<dt>Rules</dt><dd>normalization {e(run.get('canon_version'))}, fingerprint {e(run.get('hash_alg'))} · matched keys {n(sm.get('matched_keys'))}</dd></dl></div>
<h2>What the words mean</h2><div class="card"><dl>{glossary}</dl></div>
<div class="foot">DB Compare · report generated for run #{e(run['id'])}</div>
</div></body></html>"""
