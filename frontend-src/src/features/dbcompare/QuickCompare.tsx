// Quick compare: the guided way to compare two databases, for people who do not want to learn mappings and versions.
// Four steps -- databases, tables, check, compare -- each in plain words. Underneath it uses the same studio objects
// (a mapping named "Quick · source → target", an approved version, a run), so everything stays visible and editable in
// Mapping, Run and Results, and an expert can take over at any point.
import { useEffect, useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  AlertTriangle, ArrowLeft, ArrowRight, Check, CheckCircle2, Database, FileText, Info, KeyRound, ListChecks, Loader2, Play, Plus, RefreshCw, ShieldCheck, Sparkles, Table2, Wand2,
} from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'
import { get, send, TERMINAL, type ColMap, type Connection, type Dataset, type MappingRow, type Preflight, type Project, type Run, type TestResult } from './api'
import { ConnDialog } from './Connections'
import { Verdict } from './ResultsExplorer'
import { useDbc } from './state'
import { EngineMark, EnvBadge, ErrorBox, Panel, Skeleton, ago, fmtInt } from './ui'

type Pair = { source: { schema: string; table: string }; target: { schema: string; table: string }; confidence: number; reasons: string[] }
type Suggested = { columns: ColMap[]; key: string[]; key_reason: string; policy?: Record<string, any>; policy_notes?: string[] }
type Plan = { id: string; pair: Pair; cols: ColMap[]; key: string[]; keyReason: string; fingerprint: boolean; policy: Record<string, any>; notes: string[]; exact: boolean }

const STEPS = [
  { label: 'Databases', icon: Database, hint: 'Which two databases?' },
  { label: 'Tables', icon: Table2, hint: 'Which tables to compare?' },
  { label: 'Check', icon: ListChecks, hint: 'How rows are matched' },
  { label: 'Compare', icon: Play, hint: 'Run and read the result' },
] as const
const SURE = 0.85, LIKELY = 0.6
const msg = (e: unknown) => (e as Error)?.message || String(e)
const dsIdOf = (p: Pair, taken: Set<string>) => {
  let base = `${p.source.table}`.toLowerCase().replace(/[^a-z0-9_-]/g, '_').slice(0, 34) || 'table'
  if (/^[^a-z]/.test(base)) base = `t_${base}`.slice(0, 34)
  let id = base, i = 2
  while (taken.has(id)) id = `${base}_${i++}`
  taken.add(id)
  return id
}
function Confidence({ c }: { c: number }) {
  const [t, cls] = c >= SURE ? ['Same table', 'bg-emerald-100 text-emerald-800'] : c >= LIKELY ? ['Probably the same', 'bg-sky-100 text-sky-800'] : ['Please check', 'bg-amber-100 text-amber-900']
  return <span className={cn('rounded-full px-2 py-0.5 text-[11px] font-bold', cls)} title={`match confidence ${Math.round(c * 100)}%`}>{t}</span>
}
function ConnState({ c }: { c: Connection }) {
  const t = c.last_test
  if (!t) return <span className="text-[11px] font-bold text-gray-500">not tested yet</span>
  return t.ok ? <span className="text-[11px] font-bold text-emerald-700"><CheckCircle2 className="me-0.5 inline h-3 w-3" />reachable · tested {ago(c.last_ok_at)}</span>
    : <span className="text-[11px] font-bold text-red-700"><AlertTriangle className="me-0.5 inline h-3 w-3" />last test failed: {t.error?.message}</span>
}

export function QuickCompare({ project, projects, onPickProject }: { project: Project | null; projects: Project[]; onPickProject: (id: number) => void }) {
  const qc = useQueryClient()
  const { go } = useDbc()
  const [step, setStep] = useState(0)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [srcId, setSrcId] = useState<number | null>(null)
  const [tgtId, setTgtId] = useState<number | null>(null)
  const [addFor, setAddFor] = useState<'source' | 'target' | null>(null)
  const [mappingId, setMappingId] = useState<number | null>(null)
  const [pairs, setPairs] = useState<Pair[]>([])
  const [picked, setPicked] = useState<Set<number>>(new Set())
  const [plans, setPlans] = useState<Plan[]>([])
  const [problems, setProblems] = useState<string[]>([])
  const [versionId, setVersionId] = useState<number | null>(null)
  const [pf, setPf] = useState<Preflight | null>(null)
  const [ack, setAck] = useState(false)
  const [runId, setRunId] = useState<number | null>(null)
  const [newName, setNewName] = useState('')

  const conns = useQuery({ queryKey: ['dbc', 'connections', project?.id], enabled: !!project, queryFn: () => get<{ connections: Connection[] }>(`/projects/${project!.id}/connections`) })
  const list = (conns.data?.connections ?? []).filter((c) => c.enabled && !c.archived)
  const src = list.find((c) => c.id === srcId), tgt = list.find((c) => c.id === tgtId)
  const canEdit = !!project && project.my_role !== 'viewer'
  // the project's default pair (or the only two connections) is preselected
  useEffect(() => {
    if (!conns.data || srcId || tgtId) return
    const d = project?.default_source_id && project?.default_target_id ? [project.default_source_id, project.default_target_id] : list.length === 2 ? [list[0].id, list[1].id] : null
    if (d) { setSrcId(d[0]); setTgtId(d[1]) }
  }, [conns.data]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setStep(0); setSrcId(null); setTgtId(null); setRunId(null) }, [project?.id])

  const run = useQuery({ queryKey: ['dbc', 'run', runId], enabled: !!runId, queryFn: () => get<Run>(`/runs/${runId}`),
    refetchInterval: (q) => (q.state.data && TERMINAL.includes(q.state.data.status) ? false : 2000) })

  const guard = async (label: string, fn: () => Promise<void>) => {
    setBusy(label); setError(null)
    try { await fn() } catch (e) { setError(msg(e)) } finally { setBusy(null) }
  }

  // ---- step 1 -> 2: test, read the table lists (reusing a recent one), pair the tables ----
  const toTables = (rediscover = false) => guard('Reading the list of tables in both databases…', async () => {
    if (!src || !tgt) throw new Error('Choose both databases')
    if (src.id === tgt.id) throw new Error('Choose two different databases: the source and the target are the same connection')
    for (const c of [src, tgt]) {
      const t = await send<TestResult>('POST', `/connections/${c.id}/test`)
      if (!t.ok) throw new Error(`${c.name} cannot be reached: ${t.error?.message ?? 'connection failed'}${t.error?.hint ? ` — ${t.error.hint}` : ''}`)
    }
    const fresh = (c: Connection) => !rediscover && c.discovered_at && Date.now() - new Date(c.discovered_at).getTime() < 6 * 3600_000
    await Promise.all([src, tgt].filter((c) => !fresh(c)).map((c) => send('POST', `/connections/${c.id}/discover`, {})))
    // one quick mapping per pair of databases, reused on every pass so the studio does not fill up with copies
    const maps = await get<{ mappings: MappingRow[] }>(`/projects/${project!.id}/mappings`)
    let m = maps.mappings.find((x) => x.name.startsWith('Quick · ') && x.source_connection_id === src.id && x.target_connection_id === tgt.id)
    if (!m) m = await send<MappingRow>('POST', `/projects/${project!.id}/mappings`, { name: `Quick · ${src.name} → ${tgt.name}`.slice(0, 120), source_connection_id: src.id, target_connection_id: tgt.id })
    setMappingId(m.id)
    const r = await send<{ pairs: Pair[] }>('POST', `/mappings/${m.id}/suggest-tables`, {})
    setPairs(r.pairs)
    setPicked(new Set(r.pairs.map((p, i) => (p.confidence >= LIKELY ? i : -1)).filter((i) => i >= 0)))
    void qc.invalidateQueries({ queryKey: ['dbc'] })
    setStep(1)
  })

  // ---- step 2 -> 3: columns and keys of every chosen pair ----
  const toCheck = () => guard('Matching the columns of each table…', async () => {
    const chosen = pairs.filter((_, i) => picked.has(i))
    if (!chosen.length) throw new Error('Choose at least one table')
    const taken = new Set<string>()
    const out = await Promise.all(chosen.map(async (p): Promise<Plan> => {
      const side = (s: 'source' | 'target') => ({ tables: [{ alias: 't0', schema: p[s].schema, table: p[s].table }], joins: [] })
      const sg = await send<Suggested>('POST', `/mappings/${mappingId}/suggest-columns`, { source: side('source'), target: side('target') })
      const cols = sg.columns.map((c) => ({ ...c, status: ((c.confidence ?? 1) >= 0.5 && !(c.warnings ?? []).some((w) => /incompatible/i.test(w)) ? 'accepted' : 'rejected') as ColMap['status'] }))
      return { id: dsIdOf(p, taken), pair: p, cols, key: sg.key.filter((k) => cols.some((c) => c.id === k && c.status === 'accepted')), keyReason: sg.key_reason, fingerprint: false, policy: sg.policy ?? {}, notes: sg.policy_notes ?? [], exact: false }
    }))
    setPlans(out); setProblems([]); setStep(2)
  })

  const datasets = (): Dataset[] => plans.map((p) => {
    const side = (s: 'source' | 'target') => ({ tables: [{ alias: 't0', schema: p.pair[s].schema, table: p.pair[s].table }], joins: [] })
    return { id: p.id, name: `${p.pair.source.table} → ${p.pair.target.table}`, relation: '1:1', source: side('source'), target: side('target'),
      columns: p.cols, key: p.key, ...(p.fingerprint && !p.key.length ? { fallback_fingerprint: true } : {}),
      ...(!p.exact && Object.keys(p.policy).length ? { policy: p.policy } : {}) }
  })

  // ---- step 3 -> 4: save, validate, freeze (approved version), preflight ----
  const toCompare = () => guard('Checking everything is ready…', async () => {
    const m = await get<{ draft_version: number }>(`/mappings/${mappingId}`)
    await send('PUT', `/mappings/${mappingId}/draft`, { draft: { datasets: datasets() }, draft_version: m.draft_version })
    const v = await send<{ ok: boolean; errors: string[] }>('POST', `/mappings/${mappingId}/validate`)
    if (!v.ok) { setProblems(v.errors); throw new Error('Some tables need a decision before they can be compared (see below)') }
    const ver = await send<{ id: number }>('POST', `/mappings/${mappingId}/versions`, { note: 'Quick compare', approve: true })
    setVersionId(ver.id)
    const p = await send<Preflight>('POST', '/runs/preflight', runBody(ver.id))
    setPf(p); setAck(false); setStep(3)
  })
  const runBody = (vid: number) => ({ mapping_version_id: vid, name: `Quick compare · ${new Date().toLocaleString()}`.slice(0, 160),
    config: { mode: 'full', filters: {}, policy: {}, snapshot: 'consistent', datasets: null }, ack_production: ack })
  const start = () => guard('Starting the comparison…', async () => {
    const r = await send<{ id: number }>('POST', '/runs', { ...runBody(versionId!), idempotency_key: `quick-${versionId}-${Date.now()}` })
    setRunId(r.id); toast.success('Comparison started')
    void qc.invalidateQueries({ queryKey: ['dbc', 'overview'] })
  })

  // ---- no project yet: choose or create one, right here ----
  if (!project) {
    return (
      <Panel title="Quick compare" icon={Wand2} tone="from-violet-500 to-fuchsia-500">
        <div className="mx-auto max-w-xl space-y-3 py-4 text-center">
          <p className="text-sm text-gray-600">Comparisons are kept in a <b>project</b> (for example “Billing migration”), so the databases and results stay together.</p>
          {projects.length > 0 && (
            <select aria-label="Choose a project" className="h-10 w-full rounded-xl border border-border bg-surface px-3 text-sm font-bold" defaultValue="" onChange={(e) => e.target.value && onPickProject(Number(e.target.value))}>
              <option value="">Choose a project…</option>{projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          )}
          <div className="flex gap-2">
            <Input value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="Or name a new project" aria-label="New project name" />
            <Button disabled={!newName.trim() || !!busy} onClick={() => guard('Creating the project…', async () => {
              const p = await send<Project>('POST', '/projects', { name: newName.trim(), description: 'Created from Quick compare', tags: [] })
              await qc.invalidateQueries({ queryKey: ['dbc', 'projects'] }); onPickProject(p.id); setNewName('')
            })}><Plus className="h-4 w-4" /> Create</Button>
          </div>
          {error && <div className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-800">{error}</div>}
        </div>
      </Panel>
    )
  }

  return (
    <div className="space-y-4" data-testid="dbc-quick">
      <section className="overflow-hidden rounded-3xl border border-border bg-surface shadow-card">
        <div className="flex flex-wrap items-center gap-4 bg-gradient-to-r from-violet-600/10 via-fuchsia-500/10 to-sky-500/10 px-5 py-4">
          <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-gradient-primary text-white shadow-glow"><Sparkles className="h-5 w-5" aria-hidden /></span>
          <div className="min-w-0 flex-1">
            <h2 className="text-lg font-black text-gray-900">Compare two databases</h2>
            <p className="text-sm text-gray-600">Four short steps. The databases are only read, never changed.</p>
          </div>
        </div>
        <ol className="grid grid-cols-2 gap-2 p-3 md:grid-cols-4" aria-label="Steps">
          {STEPS.map((s, i) => (
            <li key={s.label} aria-current={i === step ? 'step' : undefined}
              className={cn('flex items-center gap-3 rounded-2xl border px-3 py-2', i === step ? 'border-primary bg-primary/5' : i < step ? 'border-emerald-300 bg-emerald-50/60' : 'border-border')}>
              <span className={cn('flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm font-black', i < step ? 'bg-emerald-500 text-white' : i === step ? 'bg-primary text-white' : 'bg-muted text-gray-500')}>
                {i < step ? <Check className="h-4 w-4" /> : i + 1}</span>
              <span className="min-w-0"><span className="block text-sm font-bold text-gray-900">{s.label}</span><span className="block truncate text-[11px] text-gray-500">{s.hint}</span></span>
            </li>
          ))}
        </ol>
      </section>

      {!canEdit && <div className="rounded-2xl border border-amber-300 bg-amber-50 px-4 py-2 text-sm text-amber-900">You can view this project but not run comparisons in it: ask its owner for the editor role.</div>}
      {error && <div role="alert" className="flex items-start gap-2 rounded-2xl border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-900"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />{error}</div>}
      {busy && <div className="flex items-center gap-2 rounded-2xl border border-indigo-200 bg-indigo-50 px-4 py-3 text-sm font-bold text-indigo-900"><Loader2 className="h-4 w-4 animate-spin" />{busy}</div>}

      {step === 0 && (
        <Panel title="1 · Choose the two databases" icon={Database} tone="from-teal-500 to-sky-500">
          {conns.isLoading ? <Skeleton rows={2} /> : conns.error ? <ErrorBox error={conns.error} /> : (
            <div className="grid items-stretch gap-3 md:grid-cols-[1fr_auto_1fr]">
              {(['source', 'target'] as const).map((side, i) => {
                const val = side === 'source' ? srcId : tgtId, set = side === 'source' ? setSrcId : setTgtId, c = side === 'source' ? src : tgt
                const card = (
                  <div key={side} className={cn('rounded-2xl border-2 p-4', side === 'source' ? 'border-teal-300 bg-teal-50/40' : 'border-violet-300 bg-violet-50/40')}>
                    <div className="mb-1 text-[11px] font-black uppercase tracking-wider text-gray-500">{side === 'source' ? 'Source — the reference' : 'Target — the copy to check'}</div>
                    <select aria-label={`${side} database`} value={val ?? ''} onChange={(e) => set(e.target.value ? Number(e.target.value) : null)}
                      className="h-10 w-full rounded-xl border border-border bg-surface px-3 text-sm font-bold">
                      <option value="">{list.length ? 'Choose a database…' : 'No database added yet'}</option>
                      {list.map((x) => <option key={x.id} value={x.id}>{x.name} ({x.engine === 'postgres' ? 'PostgreSQL' : 'Oracle'}, {x.environment})</option>)}
                    </select>
                    {c ? <div className="mt-2 flex flex-wrap items-center gap-2"><EngineMark engine={c.engine} /><EnvBadge env={c.environment} /><ConnState c={c} /></div>
                      : <div className="mt-2 text-[12px] text-gray-500">{side === 'source' ? 'Usually production or the old system.' : 'Usually the new system, a replica or a test copy.'}</div>}
                    {canEdit && <button type="button" onClick={() => setAddFor(side)} className="mt-2 text-xs font-bold text-primary hover:underline"><Plus className="me-0.5 inline h-3 w-3" />Add a database</button>}
                  </div>
                )
                return i === 0 ? card : [<div key="arrow" className="hidden items-center justify-center md:flex"><ArrowRight className="h-6 w-6 text-gray-400 rtl:rotate-180" aria-hidden /></div>, card]
              })}
            </div>
          )}
          <div className="mt-4 flex flex-wrap items-center justify-end gap-2">
            {src?.discovered_at && tgt?.discovered_at && <Button variant="ghost" size="sm" disabled={!!busy || !canEdit} onClick={() => toTables(true)}><RefreshCw className="h-3.5 w-3.5" /> Read the tables again</Button>}
            <Button disabled={!src || !tgt || !!busy || !canEdit} onClick={() => toTables()}>Next: choose the tables <ArrowRight className="h-4 w-4 rtl:rotate-180" /></Button>
          </div>
        </Panel>
      )}

      {step === 1 && (
        <Panel title="2 · Choose the tables to compare" icon={Table2} tone="from-sky-500 to-indigo-500"
          sub={`${picked.size} of ${pairs.length} pair(s) chosen`}
          actions={pairs.length > 0 && <span className="flex gap-1"><Button size="sm" variant="ghost" onClick={() => setPicked(new Set(pairs.map((_, i) => i)))}>All</Button><Button size="sm" variant="ghost" onClick={() => setPicked(new Set())}>None</Button></span>}>
          {!pairs.length ? (
            <div className="rounded-2xl bg-amber-50 p-4 text-sm text-amber-900">No table in <b>{src?.name}</b> looks like a table in <b>{tgt?.name}</b>. Check the schemas of the two connections (Connections tab), or pair the tables by hand in Mapping.</div>
          ) : (
            <ul className="divide-y divide-border rounded-2xl border border-border">
              {pairs.map((p, i) => (
                <li key={i}>
                  <label className="flex cursor-pointer items-center gap-3 px-3 py-2.5 hover:bg-muted/50">
                    <input type="checkbox" className="h-4 w-4 accent-[rgb(var(--primary))]" checked={picked.has(i)}
                      onChange={(e) => setPicked((s) => { const n = new Set(s); if (e.target.checked) n.add(i); else n.delete(i); return n })} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-bold text-gray-900"><span className="text-teal-700">{p.source.table}</span><span className="mx-2 text-gray-400">→</span><span className="text-violet-700">{p.target.table}</span></span>
                      <span className="block truncate text-[11px] text-gray-500">{p.source.schema} → {p.target.schema}{p.reasons.length ? ` · ${p.reasons.join(', ')}` : ''}</span>
                    </span>
                    <Confidence c={p.confidence} />
                  </label>
                </li>
              ))}
            </ul>
          )}
          <div className="mt-4 flex justify-between gap-2">
            <Button variant="outline" onClick={() => setStep(0)} disabled={!!busy}><ArrowLeft className="h-4 w-4 rtl:rotate-180" /> Back</Button>
            <Button onClick={toCheck} disabled={!picked.size || !!busy}>Next: check the matching <ArrowRight className="h-4 w-4 rtl:rotate-180" /></Button>
          </div>
        </Panel>
      )}

      {step === 2 && (
        <Panel title="3 · Check how the rows are matched" icon={ListChecks} tone="from-indigo-500 to-violet-500"
          info="Each row of the source is paired with the row of the target that has the same key (usually the ID). Then every chosen column is compared.">
          <div className="space-y-3">
            {plans.map((p, pi) => <PlanCard key={p.id} p={p} problems={problems.filter((x) => x.startsWith(`${p.pair.source.table} → ${p.pair.target.table}:`))}
              onChange={(np) => setPlans((all) => all.map((x, i) => (i === pi ? np : x)))} />)}
          </div>
          {problems.length > 0 && problems.some((x) => !plans.some((p) => x.startsWith(`${p.pair.source.table} → ${p.pair.target.table}:`))) &&
            <ul className="mt-3 list-disc rounded-2xl bg-red-50 px-8 py-2 text-sm text-red-800">{problems.map((x) => <li key={x}>{x}</li>)}</ul>}
          <div className="mt-4 flex justify-between gap-2">
            <Button variant="outline" onClick={() => setStep(1)} disabled={!!busy}><ArrowLeft className="h-4 w-4 rtl:rotate-180" /> Back</Button>
            <Button onClick={toCompare} disabled={!!busy || plans.some((p) => !p.key.length && !p.fingerprint)}>Next: ready to compare <ArrowRight className="h-4 w-4 rtl:rotate-180" /></Button>
          </div>
        </Panel>
      )}

      {step === 3 && pf && !runId && (
        <Panel title="4 · Compare" icon={Play} tone="from-emerald-500 to-teal-500">
          <div className="grid gap-3 md:grid-cols-3">
            <Fact label="Tables" value={fmtInt(pf.datasets.length)} />
            <Fact label="Rows to read (estimate)" value={fmtInt(pf.estimated_rows)} />
            <Fact label="Compared" value={`${src?.name} → ${tgt?.name}`} />
          </div>
          {pf.warnings.length > 0 && <ul className="mt-3 space-y-1 rounded-2xl bg-amber-50 px-4 py-2 text-[13px] text-amber-900">{pf.warnings.map((w) => <li key={w} className="flex gap-1.5"><AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />{w}</li>)}</ul>}
          {pf.blockers.length > 0 && <ul className="mt-3 space-y-1 rounded-2xl bg-red-50 px-4 py-2 text-[13px] text-red-800">{pf.blockers.map((w) => <li key={w}>{w}</li>)}</ul>}
          {pf.requires_ack && <label className="mt-3 flex items-start gap-2 rounded-2xl border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-900">
            <input type="checkbox" className="mt-0.5 h-4 w-4" checked={ack} onChange={(e) => setAck(e.target.checked)} />
            <span>A <b>production</b> database is read. The comparison only reads (no change), but it adds load: I confirm it may run now.</span></label>}
          <div className="mt-4 flex justify-between gap-2">
            <Button variant="outline" onClick={() => setStep(2)} disabled={!!busy}><ArrowLeft className="h-4 w-4 rtl:rotate-180" /> Back</Button>
            <Button onClick={start} disabled={!!busy || !pf.can_run || (pf.requires_ack && !ack)} className="px-6"><Play className="h-4 w-4" /> Start the comparison</Button>
          </div>
        </Panel>
      )}

      {runId && (
        <Panel title="Result" icon={ShieldCheck} tone="from-emerald-500 to-teal-500">
          {!run.data ? <Skeleton rows={2} /> : !TERMINAL.includes(run.data.status) ? <Progress r={run.data} /> : <Verdict r={run.data} />}
          {run.data && TERMINAL.includes(run.data.status) && (
            <div className="mt-4 flex flex-wrap justify-end gap-2">
              <Button variant="outline" onClick={() => { setRunId(null); setStep(0) }}><RefreshCw className="h-4 w-4" /> Compare again</Button>
              <Button variant="outline" onClick={() => go('reports', { runId: runId })}><FileText className="h-4 w-4" /> Open the report</Button>
              <Button onClick={() => go('results', { runId: runId })}>See the differences <ArrowRight className="h-4 w-4 rtl:rotate-180" /></Button>
            </div>
          )}
        </Panel>
      )}
      {addFor && <ConnDialog project={project} conn={null} onClose={() => { setAddFor(null); void conns.refetch() }} />}
    </div>
  )
}

function Fact({ label, value }: { label: string; value: string }) {
  return <div className="rounded-2xl border border-border bg-muted/40 px-4 py-3"><div className="text-[11px] font-bold uppercase tracking-wider text-gray-500">{label}</div><div className="truncate text-lg font-black text-gray-900" title={value}>{value}</div></div>
}

function Progress({ r }: { r: Run }) {
  const pr = r.progress ?? {}
  const PH = ['queued', 'snapshot', 'extract', 'compare']
  const words: Record<string, string> = { queued: 'Waiting for a worker', snapshot: 'Opening a consistent read of both databases', extract: 'Reading the rows', compare: 'Comparing the rows' }
  const ph = String(pr.phase || r.phase || r.status)
  const idx = Math.max(0, PH.findIndex((p) => ph.startsWith(p)))
  const pct = pr.partitions_total ? Math.round(((pr.partitions_done ?? 0) / pr.partitions_total) * 100) : Math.round((idx / PH.length) * 100)
  return (
    <div className="space-y-2" aria-live="polite">
      <div className="flex items-center gap-2 text-sm font-bold text-gray-900"><Loader2 className="h-4 w-4 animate-spin text-primary" />{words[PH[idx]] ?? ph.replace(/_/g, ' ')}…</div>
      <div className="h-3 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-gradient-primary transition-all" style={{ width: `${Math.max(4, pct)}%` }} /></div>
      <div className="text-[12px] text-gray-500">{fmtInt((pr.rows_source ?? 0) + (pr.rows_target ?? 0))} rows read so far{pr.dataset ? ` · ${pr.dataset}` : ''}</div>
    </div>
  )
}

/** One table of the plan: the key in words (with a way to choose one), and the columns that will be compared. */
function PlanCard({ p, problems, onChange }: { p: Plan; problems: string[]; onChange: (p: Plan) => void }) {
  const active = p.cols.filter((c) => c.status !== 'rejected')
  const name = (id: string) => { const c = p.cols.find((x) => x.id === id); return c ? (c.source.column === c.target.column ? c.source.column : `${c.source.column} ↔ ${c.target.column}`) : id }
  const keyWords = useMemo(() => p.key.map(name).join(' + '), [p.key, p.cols]) // eslint-disable-line react-hooks/exhaustive-deps
  const toggle = (c: ColMap) => {
    const on = c.status === 'rejected'
    const cols = p.cols.map((x) => (x.id === c.id ? { ...x, status: (on ? 'accepted' : 'rejected') as ColMap['status'] } : x))
    onChange({ ...p, cols, key: on ? p.key : p.key.filter((k) => k !== c.id) })
  }
  return (
    <div className={cn('rounded-2xl border p-4', problems.length ? 'border-red-300 bg-red-50/40' : 'border-border')}>
      <div className="flex flex-wrap items-center gap-2">
        <Table2 className="h-4 w-4 text-indigo-500" aria-hidden />
        <b className="text-gray-900">{p.pair.source.table}</b><span className="text-gray-400">→</span><b className="text-gray-900">{p.pair.target.table}</b>
        <span className="ms-auto text-[12px] text-gray-500">{active.length} of {p.cols.length} column(s) compared</span>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-2 rounded-xl bg-muted/50 px-3 py-2 text-sm">
        <KeyRound className="h-4 w-4 text-amber-500" aria-hidden />
        {p.key.length ? <span>Rows are matched by <b>{keyWords}</b>{p.keyReason && <span className="text-[12px] text-gray-500"> ({p.keyReason})</span>}</span>
          : p.fingerprint ? <span className="text-amber-800">No key: rows are matched on all compared columns (a changed row then shows as one removed and one added).</span>
            : <span className="font-bold text-red-700">No unique column was found to match the rows. Choose one:</span>}
        <select aria-label={`Matching key of ${p.pair.source.table}`} className="ms-auto h-8 rounded-lg border border-border bg-surface px-2 text-[12px] font-bold"
          value={p.key.length === 1 ? p.key[0] : p.key.length ? '__multi' : p.fingerprint ? '__fp' : ''}
          onChange={(e) => { const v = e.target.value; onChange(v === '__fp' ? { ...p, key: [], fingerprint: true } : v === '__multi' ? p : { ...p, key: v ? [v] : [], fingerprint: false }) }}>
          <option value="">Choose the key…</option>
          {p.key.length > 1 && <option value="__multi">{keyWords}</option>}
          {active.map((c) => <option key={c.id} value={c.id}>{name(c.id)}</option>)}
          <option value="__fp">No key — match on all columns</option>
        </select>
      </div>
      <div className="mt-2 flex flex-wrap gap-1.5">
        {p.cols.map((c) => {
          const off = c.status === 'rejected', doubt = (c.confidence ?? 1) < 0.75 || (c.warnings ?? []).length > 0
          return (
            <button key={c.id} type="button" onClick={() => toggle(c)} aria-pressed={!off}
              title={[...(c.reasons ?? []), ...(c.warnings ?? [])].join(' · ') || undefined}
              className={cn('rounded-full border px-2.5 py-0.5 font-mono text-[11.5px] font-bold transition-colors', off ? 'border-dashed border-gray-300 text-gray-400 line-through' : doubt ? 'border-amber-300 bg-amber-50 text-amber-900' : 'border-emerald-300 bg-emerald-50 text-emerald-900')}>
              {p.key.includes(c.id) && <KeyRound className="me-1 inline h-3 w-3" />}{name(c.id)}{doubt && !off && ' ?'}
            </button>
          )
        })}
      </div>
      {p.notes.length > 0 && (
        <div className="mt-2 rounded-xl border border-sky-200 bg-sky-50/70 px-3 py-2 text-[12.5px] text-sky-950">
          <ul className="space-y-0.5">{p.notes.map((n) => <li key={n} className="flex gap-1.5"><Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-sky-600" aria-hidden />{n}</li>)}</ul>
          {Object.keys(p.policy).length > 0 && <label className="mt-1.5 flex items-center gap-2 text-[12px] font-bold text-sky-900">
            <input type="checkbox" checked={p.exact} onChange={(e) => onChange({ ...p, exact: e.target.checked })} />Compare times at full precision instead (rounded times then count as changed)</label>}
        </div>
      )}
      <p className="mt-1.5 text-[11px] text-gray-500">Green: will be compared. Amber “?”: probably the same column, worth a look. Click a column to leave it out or bring it back.</p>
      {problems.length > 0 && <ul className="mt-2 list-disc ps-5 text-[13px] text-red-800">{problems.map((x) => <li key={x}>{x.split(': ').slice(1).join(': ')}</li>)}</ul>}
    </div>
  )
}
