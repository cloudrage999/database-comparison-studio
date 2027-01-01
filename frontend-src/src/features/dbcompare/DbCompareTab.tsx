import { lazyLoad } from '@/lib/lazyLoad'
import { Suspense, useEffect } from 'react'
import { useQuery } from '@tanstack/react-query'
import {
  Boxes, Cable, Columns2, GitCompareArrows, History, LayoutDashboard, Network, ScanSearch, ShieldCheck, Wand2, Workflow,
} from 'lucide-react'
import { SubTabs, type SubTab } from '@/components/ui/SubTabs'
import { ErrorBoundary } from '@/components/ui/ErrorBoundary'
import { useTabPoll } from '@/lib/tabActive'
import { useAuthStore } from '@/store/auth'
import { get, type Project } from './api'
import { useDbc, type Sub } from './state'
import { Empty, Skeleton, fmtInt } from './ui'
import { Overview } from './Overview'
import { Connections } from './Connections'

// Heavier workspaces are their own chunks, loaded on first use.
const FileCompare = lazyLoad(() => import('./FileCompare').then((m) => ({ default: m.FileCompare })))
const SchemaExplorer = lazyLoad(() => import('./SchemaExplorer').then((m) => ({ default: m.SchemaExplorer })))
const MappingStudio = lazyLoad(() => import('./MappingStudio').then((m) => ({ default: m.MappingStudio })))
const QuickCompare = lazyLoad(() => import('./QuickCompare').then((m) => ({ default: m.QuickCompare })))
const ComparisonStudio = lazyLoad(() => import('./ComparisonStudio').then((m) => ({ default: m.ComparisonStudio })))
const ExecutionMonitor = lazyLoad(() => import('./ExecutionMonitor').then((m) => ({ default: m.ExecutionMonitor })))
const ResultsExplorer = lazyLoad(() => import('./ResultsExplorer').then((m) => ({ default: m.ResultsExplorer })))
const RunHistory = lazyLoad(() => import('./RunHistory').then((m) => ({ default: m.RunHistory })))
const Reports = lazyLoad(() => import('./Reports').then((m) => ({ default: m.Reports })))
const Administration = lazyLoad(() => import('./Administration').then((m) => ({ default: m.Administration })))

const NEEDS_PROJECT: Sub[] = ['connections', 'schema', 'mapping', 'compare', 'monitor', 'results', 'history', 'reports']

export function DbCompareTab({ active = true }: { active?: boolean }) {
  const isAdmin = useAuthStore((s) => s.role) === 'admin'
  const { sub, go, projectId, setProject } = useDbc()
  const poll = useTabPoll(active ? 15000 : 600000)
  const projects = useQuery({ queryKey: ['dbc', 'projects'], queryFn: () => get<{ projects: Project[] }>('/projects'), refetchInterval: poll })
  const overview = useQuery({ queryKey: ['dbc', 'overview'], queryFn: () => get<any>('/overview'), refetchInterval: useTabPoll(active ? 5000 : 600000) })
  const list = projects.data?.projects ?? []
  const project = list.find((p) => p.id === projectId) ?? null
  // a project that disappeared (archived, access removed) is forgotten; with exactly one project it is chosen for you
  useEffect(() => {
    if (!projects.data) return
    if (projectId && !list.some((p) => p.id === projectId)) setProject(null)
    else if (!projectId && list.length === 1) setProject(list[0].id)
  }, [projects.data]) // eslint-disable-line react-hooks/exhaustive-deps

  const act = overview.data?.totals?.active ?? 0
  // ONE row of tabs: Projects live under Overview, the live monitor with the comparison set-up, Reports with Run History
  // (the old workspace ids still work, so links and hand-offs such as "start a run -> monitor" land in the right place)
  const TAB_OF: Partial<Record<Sub, Sub>> = { projects: 'overview', monitor: 'compare', reports: 'history' }
  const rail: SubTab<Sub>[] = [
    { id: 'overview', label: 'Overview', icon: LayoutDashboard },
    { id: 'quick', label: 'Quick compare', icon: Wand2 },
    { id: 'connections', label: 'Connections', icon: Cable },
    { id: 'schema', label: 'Schema', icon: ScanSearch },
    { id: 'mapping', label: 'Mapping', icon: Workflow },
    { id: 'compare', label: 'Run', icon: GitCompareArrows,
      badge: act ? <span className="rounded-full bg-blue-600 px-1.5 text-[10px] font-black text-white">{act}</span> : undefined },
    { id: 'results', label: 'Results', icon: Boxes },
    { id: 'history', label: 'History & reports', icon: History },
    { id: 'files', label: 'File compare', icon: Columns2 },
    { id: 'admin', label: isAdmin ? 'Administration' : 'Limits & activity', icon: ShieldCheck },
  ]
  const tab = TAB_OF[sub] ?? sub
  // a hand-off to a part shown lower in a merged tab scrolls to it
  useEffect(() => { if (sub === 'projects' || sub === 'reports' || sub === 'monitor') window.setTimeout(() => document.getElementById(`dbc-part-${sub}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 120) }, [sub])
  return (
    <div className="dbc space-y-4">
      {/* like every tab, it starts with its bar; the current project is chosen at the end of the bar */}
      <SubTabs id="dbc" label="Database Compare sections" tabs={rail} value={tab} onChange={(s) => go(s)}
        right={
          <label className="flex items-center gap-2 text-xs font-bold text-gray-600">
            <Network className="h-4 w-4 text-primary" aria-hidden />Project
            <select value={projectId ?? ''} onChange={(e) => setProject(e.target.value ? Number(e.target.value) : null)} aria-label="Current project"
              className="h-9 min-w-[180px] max-w-[260px] rounded-lg border border-border bg-surface px-2 text-sm font-bold text-gray-900">
              <option value="">{list.length ? 'Choose a project…' : 'No project yet'}</option>
              {list.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </label>
        } />
      {project && NEEDS_PROJECT.includes(sub) && (
        <div className="flex flex-wrap items-center gap-2 px-1 text-xs text-gray-500">
          <span className="font-bold text-gray-800">{project.name}</span>·<span>{fmtInt(project.connections)} connection(s)</span>·<span>{fmtInt(project.mappings)} mapping(s)</span>·
          <span>{fmtInt(project.runs)} run(s)</span>·<span>your role: <b className="text-gray-700">{project.my_role}</b></span>
        </div>
      )}
      <ErrorBoundary label="Database Compare">
        <Suspense fallback={<Skeleton rows={4} />}>
          {NEEDS_PROJECT.includes(sub) && !project ? (
            <div className="rounded-3xl border border-border bg-surface shadow-card">
              <Empty title={list.length ? 'Choose a project first' : 'Create your first project'}
                action={<button type="button" onClick={() => go('projects')} className="rounded-xl bg-gradient-primary px-4 py-2 text-sm font-bold text-white shadow-glow">{list.length ? 'Open Projects' : 'New project'}</button>}>
              </Empty>
            </div>
          ) : sub === 'files' ? <FileCompare />
          : sub === 'quick' ? <QuickCompare project={project} projects={list} onPickProject={(id) => setProject(id)} />
          : tab === 'overview' ? (
            <div className="space-y-4">
              <Overview data={overview.data} loading={overview.isLoading} error={overview.error} project={project} projects={list} projectsLoading={projects.isLoading} />
            </div>
          )
            : sub === 'connections' ? <Connections project={project!} />
            : sub === 'schema' ? <SchemaExplorer project={project!} />
            : sub === 'mapping' ? <MappingStudio project={project!} />
            : tab === 'compare' ? (
              <div className="space-y-4">
                {sub === 'monitor' && <div id="dbc-part-monitor" className="scroll-mt-24"><ExecutionMonitor project={project!} active={active} /></div>}
                <ComparisonStudio project={project!} />
                {sub !== 'monitor' && ((project?.runs ?? 0) > 0 || act > 0) && <div id="dbc-part-monitor" className="scroll-mt-24"><ExecutionMonitor project={project!} active={active} /></div>}
              </div>
            )
            : sub === 'results' ? <ResultsExplorer project={project!} />
            : tab === 'history' ? (
              <div className="space-y-4">
                <RunHistory project={project!} />
                {((project?.runs ?? 0) > 0 || sub === 'reports') && <div id="dbc-part-reports" className="scroll-mt-24"><Reports project={project!} /></div>}
              </div>
            )
            : <Administration />}
        </Suspense>
      </ErrorBoundary>
    </div>
  )
}

