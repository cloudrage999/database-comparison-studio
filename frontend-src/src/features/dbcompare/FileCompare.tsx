// Compare › File compare: two text files side by side, lines aligned by a real diff (Myers), the changed characters of a changed line
// marked. Click to place the cursor, drag to select, Alt + drag for a column (block) selection like Notepad++; the status bar shows
// the cursor's line, column and byte position (from 1), and the selection's size, byte range and bytes in hex. Ctrl+C copies the
// selection (a block selection as its lines). Nothing leaves the browser: the files are read and compared here.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type MouseEvent as RMouseEvent } from 'react'
import { ArrowDown, ArrowUp, ClipboardPaste, Columns2, Download, FileUp, ListFilter, X } from 'lucide-react'
import { toast } from 'sonner'
import { cn } from '@/lib/utils'
import { downloadCsv } from '@/lib/exportKit'
import { Panel } from './ui'

interface Side { name: string; text: string }
type Kind = 'same' | 'del' | 'add' | 'mod'
interface Row { l: number | null; r: number | null; kind: Kind }
type Pane = 'l' | 'r'
interface Pos { row: number; col: number }
interface Sel { pane: Pane; anchor: Pos; head: Pos; block: boolean }

const ROW_H = 20
const enc = new TextEncoder()
const bytesOf = (s: string) => enc.encode(s).length

/** Myers' O((N+M)D) diff of two line arrays: the edit script as aligned rows. */
function diffLines(a: string[], b: string[]): Row[] {
  const n = a.length, m = b.length, max = n + m
  const v = new Int32Array(2 * max + 2), trace: Int32Array[] = []
  outer: for (let d = 0; d <= max; d++) {
    trace.push(v.slice())
    for (let k = -d; k <= d; k += 2) {
      let x = k === -d || (k !== d && v[max + k - 1] < v[max + k + 1]) ? v[max + k + 1] : v[max + k - 1] + 1
      let y = x - k
      while (x < n && y < m && a[x] === b[y]) { x++; y++ }
      v[max + k] = x
      if (x >= n && y >= m) { trace.push(v.slice()); break outer }
    }
    if (d > 20000) break                       // pathological input: stop refining (the rest shows as changed)
  }
  const rows: Row[] = []
  let x = n, y = m
  for (let d = trace.length - 2; d >= 0 && (x > 0 || y > 0); d--) {
    const vv = trace[d], k = x - y
    const prevK = k === -d || (k !== d && vv[max + k - 1] < vv[max + k + 1]) ? k + 1 : k - 1
    const px = vv[max + prevK], py = px - prevK
    while (x > px && y > py) { rows.push({ l: --x, r: --y, kind: 'same' }) }
    if (d > 0) { if (x === px) rows.push({ l: null, r: --y, kind: 'add' }); else rows.push({ l: --x, r: null, kind: 'del' }) }
  }
  while (x > 0 && y > 0) rows.push({ l: --x, r: --y, kind: 'same' })
  while (x > 0) rows.push({ l: --x, r: null, kind: 'del' })
  while (y > 0) rows.push({ l: null, r: --y, kind: 'add' })
  rows.reverse()
  // a run of deleted lines next to a run of added lines: the same places changed, shown on one row each
  const out: Row[] = []
  for (let i = 0; i < rows.length;) {
    if (rows[i].kind !== 'del') { out.push(rows[i++]); continue }
    const dels: number[] = [], adds: number[] = []
    while (i < rows.length && rows[i].kind === 'del') dels.push(rows[i++].l!)
    while (i < rows.length && rows[i].kind === 'add') adds.push(rows[i++].r!)
    for (let j = 0; j < Math.max(dels.length, adds.length); j++) {
      out.push({ l: dels[j] ?? null, r: adds[j] ?? null, kind: dels[j] != null && adds[j] != null ? 'mod' : dels[j] != null ? 'del' : 'add' })
    }
  }
  return out
}

/** Where two changed lines differ: the common start and end are kept plain, the middle is marked. */
function changedSpan(a: string, b: string): [number, number, number] {
  let p = 0
  while (p < a.length && p < b.length && a[p] === b[p]) p++
  let s = 0
  while (s < a.length - p && s < b.length - p && a[a.length - 1 - s] === b[b.length - 1 - s]) s++
  return [p, a.length - s, b.length - s]
}

function useCharWidth(font: string) {
  return useMemo(() => {
    const c = document.createElement('canvas').getContext('2d')
    if (!c) return 7.8
    c.font = font
    return c.measureText('0123456789'.repeat(10)).width / 100
  }, [font])
}

const splitLines = (t: string) => t.split(/\r?\n/)
const eolBytes = (t: string) => (t.includes('\r\n') ? 2 : 1)

export function FileCompare() {
  const [L, setL] = useState<Side>({ name: '', text: '' })
  const [R, setR] = useState<Side>({ name: '', text: '' })
  const [onlyDiff, setOnlyDiff] = useState(false)
  const [sel, setSel] = useState<Sel | null>(null)
  const [paste, setPaste] = useState<Pane | null>(null)
  const box = useRef<HTMLDivElement>(null)
  const [view, setView] = useState({ top: 0, h: 600 })
  const font = '12px "JetBrains Mono Variable", ui-monospace, monospace'
  const cw = useCharWidth(font)

  const la = useMemo(() => splitLines(L.text), [L.text])
  const ra = useMemo(() => splitLines(R.text), [R.text])
  const rowsAll = useMemo(() => (L.text || R.text ? diffLines(la, ra) : []), [la, ra, L.text, R.text])
  const rows = useMemo(() => {
    if (!onlyDiff) return rowsAll
    const keep = new Set<number>()
    rowsAll.forEach((r, i) => { if (r.kind !== 'same') for (let j = Math.max(0, i - 2); j <= Math.min(rowsAll.length - 1, i + 2); j++) keep.add(j) })
    return rowsAll.filter((_, i) => keep.has(i))
  }, [rowsAll, onlyDiff])
  const stats = useMemo(() => ({
    same: rowsAll.filter((r) => r.kind === 'same').length, mod: rowsAll.filter((r) => r.kind === 'mod').length,
    del: rowsAll.filter((r) => r.kind === 'del').length, add: rowsAll.filter((r) => r.kind === 'add').length,
  }), [rowsAll])
  const diffIdx = useMemo(() => rows.map((r, i) => (r.kind !== 'same' && (i === 0 || rows[i - 1].kind === 'same') ? i : -1)).filter((i) => i >= 0), [rows])
  // byte offset (from 0) where each line starts, per side
  const starts = useMemo(() => {
    const mk = (lines: string[], t: string) => { const e = eolBytes(t), o: number[] = []; let b = 0; for (const s of lines) { o.push(b); b += bytesOf(s) + e } return o }
    return { l: mk(la, L.text), r: mk(ra, R.text) }
  }, [la, ra, L.text, R.text])

  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    const upd = () => setView({ top: el.scrollTop, h: el.clientHeight })
    upd()
    el.addEventListener('scroll', upd, { passive: true })
    const ro = new ResizeObserver(upd); ro.observe(el)
    return () => { el.removeEventListener('scroll', upd); ro.disconnect() }
  }, [rows.length])

  const read = (pane: Pane) => (f: File | undefined) => {
    if (!f) return
    if (f.size > 50 * 1024 * 1024) { toast.error('Files up to 50 MB are compared here'); return }
    f.text().then((text) => { (pane === 'l' ? setL : setR)({ name: f.name, text }); setSel(null) })
  }
  const lineOf = (pane: Pane, row: number) => { const r = rows[row]; const i = pane === 'l' ? r?.l : r?.r; return i == null ? null : i }
  const textOf = (pane: Pane, i: number | null) => (i == null ? '' : (pane === 'l' ? la : ra)[i] ?? '')

  // pointer -> position in a pane
  const posAt = (e: RMouseEvent<HTMLDivElement> | MouseEvent, pane: Pane): Pos => {
    const el = box.current!, rect = el.getBoundingClientRect()
    const y = (e as MouseEvent).clientY - rect.top + el.scrollTop
    const row = Math.max(0, Math.min(rows.length - 1, Math.floor(y / ROW_H)))
    const cell = el.querySelector<HTMLElement>(`[data-pane-text="${pane}"]`)
    const x0 = cell ? cell.getBoundingClientRect().left : rect.left
    const col = Math.max(0, Math.round(((e as MouseEvent).clientX - x0 - 6) / cw))
    return { row, col }
  }
  const drag = useRef<Sel | null>(null)
  const onDown = (pane: Pane) => (e: RMouseEvent<HTMLDivElement>) => {
    if (e.button !== 0) return
    e.preventDefault()
    const p = posAt(e, pane)
    const s: Sel = e.shiftKey && sel && sel.pane === pane ? { ...sel, head: p, block: e.altKey || sel.block } : { pane, anchor: p, head: p, block: e.altKey }
    drag.current = s; setSel(s); box.current?.focus()
    const move = (ev: MouseEvent) => { if (!drag.current) return; drag.current = { ...drag.current, head: posAt(ev, pane) }; setSel(drag.current) }
    const up = () => { drag.current = null; window.removeEventListener('mousemove', move); window.removeEventListener('mouseup', up) }
    window.addEventListener('mousemove', move); window.addEventListener('mouseup', up)
  }

  // what the selection covers: per row, a [from, to) column range
  const ranges = useCallback((s: Sel | null): Map<number, [number, number]> => {
    const m = new Map<number, [number, number]>()
    if (!s) return m
    const [a, b] = s.anchor.row < s.head.row || (s.anchor.row === s.head.row && s.anchor.col <= s.head.col) ? [s.anchor, s.head] : [s.head, s.anchor]
    for (let row = a.row; row <= b.row; row++) {
      const len = textOf(s.pane, lineOf(s.pane, row)).length
      if (s.block) { const c1 = Math.min(s.anchor.col, s.head.col), c2 = Math.max(s.anchor.col, s.head.col); m.set(row, [Math.min(c1, len), Math.min(c2, len)]) }
      else m.set(row, [row === a.row ? Math.min(a.col, len) : 0, row === b.row ? Math.min(b.col, len) : len])
    }
    return m
  }, [rows, la, ra]) // eslint-disable-line react-hooks/exhaustive-deps
  const selRanges = useMemo(() => ranges(sel), [ranges, sel])
  const selText = useMemo(() => {
    if (!sel) return ''
    const parts: string[] = []
    selRanges.forEach(([f, t], row) => { const i = lineOf(sel.pane, row); if (i != null) parts.push(textOf(sel.pane, i).slice(f, t)) })
    return parts.join('\n')
  }, [sel, selRanges]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const el = box.current
    if (!el) return
    const k = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'c' && selText) { e.preventDefault(); void navigator.clipboard?.writeText(selText).then(() => toast.success(`Copied ${bytesOf(selText)} bytes`)) }
      if (e.key === 'Escape') setSel(null)
    }
    el.addEventListener('keydown', k)
    return () => el.removeEventListener('keydown', k)
  }, [selText])

  const status = useMemo(() => {
    if (!sel) return null
    const i = lineOf(sel.pane, sel.head.row)
    if (i == null) return { where: 'a line that is missing on this side' }
    const line = textOf(sel.pane, i), col = Math.min(sel.head.col, line.length)
    const byte = (sel.pane === 'l' ? starts.l : starts.r)[i] + bytesOf(line.slice(0, col))
    let first = Infinity, last = -1
    selRanges.forEach(([f, t], row) => {
      const li = lineOf(sel.pane, row); if (li == null || t <= f) return
      const s0 = (sel.pane === 'l' ? starts.l : starts.r)[li], lt = textOf(sel.pane, li)
      first = Math.min(first, s0 + bytesOf(lt.slice(0, f))); last = Math.max(last, s0 + bytesOf(lt.slice(0, t)) - 1)
    })
    const nb = selText ? bytesOf(selText.replace(/\n/g, '')) : 0
    // the selected bytes in hex, line by line ("|" between the lines of a selection; the line ends themselves are not counted)
    const hexOf = (t: string) => Array.from(enc.encode(t)).map((x) => x.toString(16).padStart(2, '0')).join(' ')
    const flat = selText.split('\n')
    let hex = '', shown = 0
    for (const part of flat) { if (shown >= 24) { hex += ' …'; break } const cut = part.slice(0, 24 - shown); hex += (hex ? ' | ' : '') + hexOf(cut); shown += cut.length }
    return { where: `${sel.pane === 'l' ? 'Left' : 'Right'} · line ${i + 1}, column ${col + 1} · byte ${byte + 1}`, nb, range: nb ? `${first + 1}–${last + 1}` : '', hex, block: sel.block }
  }, [sel, selRanges, selText, starts]) // eslint-disable-line react-hooks/exhaustive-deps

  const first = Math.max(0, Math.floor(view.top / ROW_H) - 20), lastRow = Math.min(rows.length, Math.ceil((view.top + view.h) / ROW_H) + 20)
  const maxLen = useMemo(() => Math.max(20, ...la.slice(0, 20000).map((s) => s.length), ...ra.slice(0, 20000).map((s) => s.length)), [la, ra])
  const colW = Math.ceil(maxLen * cw + 24)
  const tone: Record<Kind, [string, string]> = { same: ['', ''], del: ['bg-red-500/12', 'bg-muted/40'], add: ['bg-muted/40', 'bg-emerald-500/12'], mod: ['bg-amber-500/10', 'bg-amber-500/10'] }

  const cellText = (pane: Pane, row: number, r: Row) => {
    const i = pane === 'l' ? r.l : r.r
    if (i == null) return null
    const s = textOf(pane, i)
    const sr = sel?.pane === pane ? selRanges.get(row) : undefined
    let mark: [number, number] | null = null
    if (r.kind === 'mod') { const [p, ea, eb] = changedSpan(la[r.l!], ra[r.r!]); mark = pane === 'l' ? [p, ea] : [p, eb] }
    const cuts = new Set([0, s.length, ...(mark ?? []), ...(sr ?? [])])
    const pts = [...cuts].filter((x) => x >= 0 && x <= s.length).sort((a, b) => a - b)
    const out = []
    for (let k = 0; k < pts.length - 1; k++) {
      const a = pts[k], b = pts[k + 1]
      const inMark = mark && a >= mark[0] && b <= mark[1], inSel = sr && a >= sr[0] && b <= sr[1]
      out.push(<span key={a} className={cn(inMark && (pane === 'l' ? 'bg-red-400/40' : 'bg-emerald-400/45'), inSel && 'bg-sky-400/50 outline outline-1 outline-sky-500/40')}>{s.slice(a, b)}</span>)
    }
    return out.length ? out : <span> </span>
  }

  const picker = (pane: Pane, side: Side) => (
    <div className="flex min-w-0 flex-1 items-center gap-2 rounded-xl border border-border bg-surface px-3 py-2"
      onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); read(pane)(e.dataTransfer.files[0]) }}>
      <span className={cn('rounded-md px-1.5 py-0.5 text-[10px] font-black text-white', pane === 'l' ? 'bg-red-500' : 'bg-emerald-600')}>{pane === 'l' ? 'LEFT' : 'RIGHT'}</span>
      <span className="min-w-0 flex-1 truncate text-sm font-semibold text-gray-800" title={side.name}>{side.name || (side.text ? 'pasted text' : 'no file — open, drop or paste one')}</span>
      {side.text && <span className="shrink-0 text-[11px] tabular-nums text-gray-500">{splitLines(side.text).length.toLocaleString()} lines · {bytesOf(side.text).toLocaleString()} bytes</span>}
      <label className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-border px-2 py-1 text-xs font-bold hover:bg-muted"><FileUp className="h-3.5 w-3.5" aria-hidden />Open
        <input type="file" className="hidden" aria-label={`Open the ${pane === 'l' ? 'left' : 'right'} file`} onChange={(e) => { read(pane)(e.target.files?.[0]); e.target.value = '' }} /></label>
      <button type="button" className="inline-flex items-center gap-1 rounded-lg border border-border px-2 py-1 text-xs font-bold hover:bg-muted" onClick={() => setPaste(pane)}><ClipboardPaste className="h-3.5 w-3.5" aria-hidden />Paste</button>
      {side.text && <button type="button" aria-label="Clear" className="rounded-lg p-1 text-gray-400 hover:bg-muted" onClick={() => { (pane === 'l' ? setL : setR)({ name: '', text: '' }); setSel(null) }}><X className="h-3.5 w-3.5" /></button>}
    </div>
  )
  const jump = (dir: 1 | -1) => {
    const cur = Math.floor((view.top + 1) / ROW_H)
    const t = dir > 0 ? diffIdx.find((i) => i > cur + 1) : [...diffIdx].reverse().find((i) => i < cur - 1)
    if (t != null) box.current?.scrollTo({ top: Math.max(0, t * ROW_H - 60), behavior: 'smooth' })
  }

  return (
    <Panel title="File compare" icon={Columns2} tone="from-sky-500 to-indigo-500"
      sub="Two files side by side. Drag to select, Alt + drag for a column selection, Ctrl+C to copy. Everything stays in your browser.">
      <div className="space-y-3">
        <div className="flex flex-col gap-2 lg:flex-row">{picker('l', L)}{picker('r', R)}</div>
        {rowsAll.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="rounded-full bg-muted px-2.5 py-1 font-bold">{stats.same.toLocaleString()} same</span>
            <span className="rounded-full bg-amber-100 px-2.5 py-1 font-bold text-amber-900">{stats.mod.toLocaleString()} changed</span>
            <span className="rounded-full bg-red-100 px-2.5 py-1 font-bold text-red-800">{stats.del.toLocaleString()} only left</span>
            <span className="rounded-full bg-emerald-100 px-2.5 py-1 font-bold text-emerald-800">{stats.add.toLocaleString()} only right</span>
            <button type="button" className="inline-flex items-center gap-1 rounded-lg border border-border px-2 py-1 font-bold hover:bg-muted" title="Every line that differs, with its line numbers on both sides"
              onClick={() => downloadCsv([['Change', 'Left line', 'Left text', 'Right line', 'Right text'], ...rowsAll.filter((r) => r.kind !== 'same').map((r) => [r.kind === 'mod' ? 'changed' : r.kind === 'del' ? 'only left' : 'only right', r.l == null ? '' : r.l + 1, r.l == null ? '' : la[r.l], r.r == null ? '' : r.r + 1, r.r == null ? '' : ra[r.r]])], `file-compare-${L.name || 'left'}-${R.name || 'right'}`)}>
              <Download className="h-3.5 w-3.5" aria-hidden />Differences (CSV)</button>
            <label className="ms-auto inline-flex cursor-pointer items-center gap-1.5 font-semibold"><input type="checkbox" checked={onlyDiff} onChange={(e) => setOnlyDiff(e.target.checked)} /><ListFilter className="h-3.5 w-3.5" aria-hidden />Only differences</label>
            <button type="button" className="inline-flex items-center gap-1 rounded-lg border border-border px-2 py-1 font-bold hover:bg-muted disabled:opacity-40" disabled={!diffIdx.length} onClick={() => jump(-1)}><ArrowUp className="h-3.5 w-3.5" aria-hidden />Previous</button>
            <button type="button" className="inline-flex items-center gap-1 rounded-lg border border-border px-2 py-1 font-bold hover:bg-muted disabled:opacity-40" disabled={!diffIdx.length} onClick={() => jump(1)}><ArrowDown className="h-3.5 w-3.5" aria-hidden />Next difference</button>
          </div>
        )}
        {rowsAll.length === 0 ? (
          <div className="grid place-items-center rounded-2xl border-2 border-dashed border-border py-14 text-center text-sm text-gray-500">Open, drop or paste a file on each side. Lines are aligned, changed characters are marked.</div>
        ) : (
          <div ref={box} tabIndex={0} className="relative h-[min(62vh,640px)] select-none overflow-auto rounded-2xl border border-border bg-surface outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
            style={{ font }} aria-label="The two files side by side" role="grid" aria-rowcount={rows.length}>
            <div style={{ height: rows.length * ROW_H, minWidth: colW * 2 + 120, position: 'relative' }}>
              {rows.slice(first, lastRow).map((r, k) => {
                const row = first + k
                return (
                  <div key={row} role="row" className="absolute inset-x-0 flex" style={{ top: row * ROW_H, height: ROW_H, lineHeight: `${ROW_H}px` }}>
                    {(['l', 'r'] as Pane[]).map((pane) => {
                      const i = pane === 'l' ? r.l : r.r
                      return (
                        <div key={pane} className={cn('flex', pane === 'l' && 'border-e border-border')} style={{ flex: '1 1 0', minWidth: colW + 56 }}>
                          <span className="w-14 shrink-0 select-none pe-2 text-end text-[11px] text-gray-400 tabular-nums">{i == null ? '' : i + 1}</span>
                          <div data-pane-text={pane} onMouseDown={onDown(pane)} className={cn('min-w-0 flex-1 cursor-text whitespace-pre ps-1.5', tone[r.kind][pane === 'l' ? 0 : 1], i == null && 'bg-[repeating-linear-gradient(135deg,transparent,transparent_6px,rgba(148,163,184,.15)_6px,rgba(148,163,184,.15)_8px)]')}>
                            {cellText(pane, row, r)}
                          </div>
                        </div>
                      )
                    })}
                  </div>
                )
              })}
            </div>
          </div>
        )}
        {rowsAll.length > 0 && (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-xl bg-muted/50 px-3 py-2 font-mono text-[11px] text-gray-700" aria-live="polite" data-tour="cmp-file-status">
            {status ? (<>
              <span className="font-bold">{status.where}</span>
              {!!status.nb && <span>selection <b>{status.nb.toLocaleString()}</b> byte{status.nb === 1 ? '' : 's'}{status.block ? ' (column block)' : ''} · bytes {status.range}</span>}
              {status.hex && <span className="text-gray-500">hex {status.hex}</span>}
            </>) : <span className="text-gray-500">Click in a file for the cursor position; drag to select; hold Alt while dragging for a column selection.</span>}
          </div>
        )}
      </div>
      {paste && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-4" role="dialog" aria-label="Paste text" onClick={() => setPaste(null)}>
          <div className="w-full max-w-3xl rounded-2xl bg-surface p-4 shadow-xl" onClick={(e) => e.stopPropagation()}>
            <div className="mb-2 text-sm font-bold">Paste the {paste === 'l' ? 'left' : 'right'} text</div>
            <textarea autoFocus className="h-72 w-full rounded-xl border border-border bg-surface p-2 font-mono text-xs" id="cmp-paste" aria-label="Text to compare" />
            <div className="mt-2 flex justify-end gap-2">
              <button type="button" className="rounded-lg border border-border px-3 py-1.5 text-sm font-bold" onClick={() => setPaste(null)}>Cancel</button>
              <button type="button" className="rounded-lg bg-gradient-primary px-3 py-1.5 text-sm font-bold text-white" onClick={() => {
                const t = (document.getElementById('cmp-paste') as HTMLTextAreaElement | null)?.value ?? ''
                ;(paste === 'l' ? setL : setR)({ name: '', text: t }); setPaste(null); setSel(null)
              }}>Use this text</button>
            </div>
          </div>
        </div>
      )}
    </Panel>
  )
}
