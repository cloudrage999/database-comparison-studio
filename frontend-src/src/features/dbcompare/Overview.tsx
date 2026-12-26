import { useState } from 'react'
import { Activity, ArrowRight, Boxes, Cable, Check, FolderKanban, GitCompareArrows, OctagonAlert, Rows3, Scale, Wand2, Workflow } from 'lucide-react'
import { useDbc } from './state'
import { ClassBar, Empty, ErrorBox, Kpi, Panel, Skeleton, StatusBadge, ago, fmtInt } from './ui'
import { ProjectDetail, ProjectDialog, ProjectList } from './Projects'
import { isActive, type Project, type RunStatus } from './api'

// the path of one reconciliation: each step is done, the next one, or still ahead
const STEPS = [
  { id: 'projects', label: 'Project', icon: FolderKanban },
  { id: 'connections', label: 'Connections', icon: Cable },
  { id: 'mapping', label: 'Mapping', icon: Workflow },
  { id: 'compare', label: 'Run', icon: GitCompareArrows },
  { id: 'results', label: 'Results', icon: Boxes },
] as const
const TERMINAL_OK = (s?: string | null) => !!s && (s.startsWith('completed') || s === 'partially_completed')

function Path({ project }: { project: Project | null }) {
  const { go } = useDbc()
  const done = [!!project, (project?.connections ?? 0) >= 2, (project?.mappings ?? 0) > 0, (project?.runs ?? 0) > 0, TERMINAL_OK(project?.last_run_status)]
  const next = done.indexOf(false)
  const NEXT_LABEL = ['Choose or create a project', 'Add the two connections', 'Make a mapping', 'Start a comparison', 'Open the results']
  const cur = next === -1 ? 4 : next
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-3xl border border-border bg-surface p-3 shadow-card">
      <ol className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto" aria-label="Steps">
        {STEPS.map((st, i) => (
          <li key={st.id} className="flex flex-1 items-center gap-1 last:flex-none">
            <button type="button" onClick={() => go(st.id)} aria-current={i === cur ? 'step' : undefined}
              className={`flex items-center gap-2 whitespace-nowrap rounded-xl px-2 py-1.5 text-sm font-bold ${i === cur ? 'bg-primary/10 text-primary' : done[i] ? 'text-gray-800 hover:bg-muted' : 'text-gray-400 hover:bg-muted'}`}>
              <span className={`flex h-7 w-7 items-center justify-center rounded-full text-xs ${done[i] ? 'bg-emerald-500 text-white' : i === cur ? 'bg-primary text-white' : 'border border-border bg-surface'}`}>
                {done[i] ? <Check className="h-3.5 w-3.5" /> : <st.icon className="h-3.5 w-3.5" />}</span>{st.label}
            </button>
            {i < STEPS.length - 1 && <span className={`h-0.5 min-w-3 flex-1 rounded ${done[i] ? 'bg-emerald-400' : 'bg-border'}`} aria-hidden />}
          </li>
        ))}
      </ol>
      <button type="button" onClick={() => go(STEPS[cur].id)} className="flex shrink-0 items-center gap-1.5 rounded-xl bg-gradient-primary px-4 py-2 text-sm font-bold text-white shadow-glow">
        {NEXT_LABEL[cur]}<ArrowRight className="h-4 w-4 rtl:rotate-180" /></button>
    </div>
  )
}

/** Overview: the numbers in one slim row, the path of the current project, then two columns -- the projects on the left,
 *  the chosen project (its details and its recent runs) on the right. Nothing is stacked full-width that does not need it. */
export function Overview({ data, loading, error, project, projects, projectsLoading }: {
  data: any; loading: boolean; error: unknown; project: Project | null; projects: Project[]; projectsLoading: boolean
}) {
  const { go, setProject } = useDbc()
  const [edit, setEdit] = useState<Project | 'new' | null>(null)
  if (loading) return <Skeleton rows={4} />
  if (error) return <ErrorBox error={error} />
  const t = data?.totals
  const runs = (data?.recent_runs ?? []).filter((r: any) => !project || r.project_id === project.id).slice(0, project ? 6 : 8)
  return (
    <div className="space-y-4">
      {t && (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Kpi label="Projects" value={fmtInt(projects.length)} icon={FolderKanban} accent="#6366f1" />
          <Kpi label="Active runs" value={fmtInt(t.active)} icon={Activity} tone={t.active ? 'text-success' : 'text-gray-900'} accent="#10b981" />
          <Kpi label="Rows compared" value={fmtInt(t.rows)} icon={Rows3} accent="#0ea5e9" />
          <Kpi label={data?.kill_switch ? 'Kill switch' : 'Differences found'} value={data?.kill_switch ? 'ENGAGED' : fmtInt(t.differences)} icon={data?.kill_switch ? OctagonAlert : Scale}
            tone={data?.kill_switch ? 'text-danger' : t.differences ? 'text-warning' : 'text-gray-900'} accent={data?.kill_switch ? '#ef4444' : '#f59e0b'} />
        </div>
      )}
      <button type="button" onClick={() => go('quick')} data-testid="dbc-quick-cta"
        className="hover-pop group flex w-full flex-wrap items-center gap-4 rounded-3xl border border-violet-200 bg-gradient-to-r from-violet-600/10 via-fuchsia-500/10 to-sky-500/10 px-5 py-4 text-start shadow-card">
        <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-gradient-primary text-white shadow-glow"><Wand2 className="h-5 w-5" aria-hidden /></span>
        <span className="min-w-0 flex-1"><span className="block text-base font-black text-gray-900">Quick compare</span>
          <span className="block text-sm text-gray-600">Choose two databases and the tables, check how rows are matched, and get a clear result — four short steps, nothing to learn first.</span></span>
        <span className="flex items-center gap-1.5 rounded-xl bg-gradient-primary px-4 py-2 text-sm font-bold text-white shadow-glow">Start<ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5 rtl:rotate-180" /></span>
      </button>
      <Path project={project} />
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        <div id="dbc-part-projects" className="order-2 min-w-0 scroll-mt-24 lg:order-none">
          <ProjectList projects={projects} loading={projectsLoading} onEdit={setEdit} />
        </div>
        <div className="order-1 min-w-0 space-y-4 lg:order-none">
          {project && <ProjectDetail id={project.id} onEdit={(p) => setEdit(p)} onOpen={() => go('connections')} />}
          <Panel title={project ? `Recent runs of ${project.name}` : 'Recent runs'} icon={Activity} tone="from-blue-500 to-indigo-500" bodyClass="p-0"
            actions={project && (project.runs ?? 0) > runs.length ? <button type="button" onClick={() => go('history')} className="text-xs font-bold text-primary hover:underline">All runs</button> : undefined}>
            {runs.length === 0 ? <Empty title="No comparison yet" action={<button type="button" onClick={() => go('compare')} className="rounded-xl bg-gradient-primary px-4 py-2 text-sm font-bold text-white">Start a comparison</button>}>
            </Empty> : (
              <ul className="divide-y divide-border">
                {runs.map((r: any) => {
                  const total = Object.values(r.summary || {}).reduce((a: number, v: any) => a + (typeof v === 'number' ? v : 0), 0)
                  return (
                    <li key={r.id}>
                      <button type="button" className="grid w-full grid-cols-[1fr_auto] items-center gap-x-3 gap-y-1 px-4 py-2.5 text-start hover:bg-muted/60"
                        onClick={() => { setProject(r.project_id); go(isActive(r.status as RunStatus) ? 'monitor' : 'results', { projectId: r.project_id, runId: r.id }) }}>
                        <span className="min-w-0 truncate text-sm font-bold text-gray-900">{r.name || `Run ${r.id}`}{!project && <span className="font-normal text-gray-500"> · {r.project}</span>}</span>
                        <StatusBadge status={r.status} />
                        <span className="col-span-2 flex items-center gap-3">
                          <ClassBar counts={r.summary || {}} className="flex-1" height={6} />
                          <span className="num shrink-0 text-[11px] text-gray-500">{total ? `${fmtInt(r.summary?.differences)} diff.` : r.phase || '—'} · {ago(r.created_at)}</span>
                        </span>
                      </button>
                    </li>
                  )
                })}
              </ul>
            )}
          </Panel>
        </div>
      </div>
      {edit && <ProjectDialog project={edit === 'new' ? null : edit} onClose={() => setEdit(null)} onSaved={(p) => { setProject(p.id); setEdit(null) }} />}
    </div>
  )
}
