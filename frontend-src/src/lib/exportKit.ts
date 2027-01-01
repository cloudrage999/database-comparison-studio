// One export kit for every tab: CSV, Excel (.xlsx), chart pictures (PNG) and printable reports (HTML, saved as PDF with the
// browser's own "Save as PDF"). Works offline: nothing is loaded from the network and no library is needed. The Excel writer
// builds a real Office Open XML workbook (a ZIP of XML parts, stored without compression), so Excel, LibreOffice and Google
// Sheets open it as a normal spreadsheet with one sheet per table, a bold frozen header, numbers as numbers.

export type Cell = string | number | boolean | null | undefined | Date
export interface Sheet { name: string; rows: Cell[][]; widths?: number[] }

const stamp = () => { const d = new Date(), p = (n: number) => String(n).padStart(2, '0'); return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}` }
export const fileName = (base: string, ext: string) => `${base.replace(/[^\p{L}\p{N}._-]+/gu, '-').replace(/-+/g, '-').replace(/^-|-$/g, '').slice(0, 80) || 'export'}-${stamp()}.${ext}`

export function saveBlob(blob: Blob, name: string) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob); a.download = name
  document.body.appendChild(a); a.click(); a.remove()
  setTimeout(() => URL.revokeObjectURL(a.href), 2000)
}

const text = (v: Cell) => v == null ? '' : v instanceof Date ? v.toISOString() : String(v)

// ---- CSV --------------------------------------------------------------------------------------------------------------------------
export function toCsv(rows: Cell[][]): string {
  const q = (v: Cell) => { const s = text(v); return /[",\n\r;]/.test(s) || /^\s|\s$/.test(s) ? `"${s.replace(/"/g, '""')}"` : s }
  return rows.map((r) => r.map(q).join(',')).join('\r\n') + '\r\n'
}
/** A CSV file with a byte-order mark, so Excel reads non-English text (Persian names, ...) correctly. */
export function downloadCsv(rows: Cell[][], base: string) {
  saveBlob(new Blob(['\ufeff' + toCsv(rows)], { type: 'text/csv;charset=utf-8' }), fileName(base, 'csv'))
}

// ---- ZIP (stored) -----------------------------------------------------------------------------------------------------------------
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0 } return t })()
export function crc32(b: Uint8Array): number { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0 }

export function zip(files: { name: string; data: string | Uint8Array }[]): Uint8Array {
  const enc = new TextEncoder()
  const parts: Uint8Array[] = [], central: Uint8Array[] = []
  let off = 0
  const now = new Date()
  const dosT = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1)
  const dosD = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate()
  for (const f of files) {
    const name = enc.encode(f.name), data = typeof f.data === 'string' ? enc.encode(f.data) : f.data
    const crc = crc32(data)
    const h = new DataView(new ArrayBuffer(30))
    h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint16(8, 0, true)
    h.setUint16(10, dosT, true); h.setUint16(12, dosD, true); h.setUint32(14, crc, true); h.setUint32(18, data.length, true); h.setUint32(22, data.length, true)
    h.setUint16(26, name.length, true); h.setUint16(28, 0, true)
    parts.push(new Uint8Array(h.buffer), name, data)
    const c = new DataView(new ArrayBuffer(46))
    c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true); c.setUint16(10, 0, true)
    c.setUint16(12, dosT, true); c.setUint16(14, dosD, true); c.setUint32(16, crc, true); c.setUint32(20, data.length, true); c.setUint32(24, data.length, true)
    c.setUint16(28, name.length, true); c.setUint32(42, off, true)
    central.push(new Uint8Array(c.buffer), name)
    off += 30 + name.length + data.length
  }
  const cdSize = central.reduce((n, p) => n + p.length, 0)
  const e = new DataView(new ArrayBuffer(22))
  e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true); e.setUint32(12, cdSize, true); e.setUint32(16, off, true)
  const all = [...parts, ...central, new Uint8Array(e.buffer)]
  const out = new Uint8Array(all.reduce((n, p) => n + p.length, 0))
  let p = 0
  for (const a of all) { out.set(a, p); p += a.length }
  return out
}

// ---- XLSX -------------------------------------------------------------------------------------------------------------------------
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')
const colName = (i: number) => { let s = ''; for (i++; i > 0; i = Math.floor((i - 1) / 26)) s = String.fromCharCode(65 + ((i - 1) % 26)) + s; return s }
const sheetName = (n: string, used: Set<string>) => {
  let s = n.replace(/[\\/?*[\]:]/g, ' ').trim().slice(0, 31) || 'Sheet'
  for (let k = 2; used.has(s.toLowerCase()); k++) s = `${s.slice(0, 28)} ${k}`
  used.add(s.toLowerCase()); return s
}

export function xlsx(sheets: Sheet[]): Uint8Array {
  const used = new Set<string>()
  const names = sheets.map((s) => sheetName(s.name, used))
  const sheetXml = (s: Sheet) => {
    const widths = s.widths ?? (s.rows[0] ?? []).map((_, c) => Math.min(60, Math.max(8, ...s.rows.slice(0, 500).map((r) => text(r[c]).length + 2))))
    const rows = s.rows.map((r, ri) => `<row r="${ri + 1}">${r.map((v, ci) => {
      const ref = `${colName(ci)}${ri + 1}`, st = ri === 0 ? ' s="1"' : ''
      if (typeof v === 'number' && Number.isFinite(v)) return `<c r="${ref}"${st}><v>${v}</v></c>`
      if (typeof v === 'boolean') return `<c r="${ref}" t="b"${st}><v>${v ? 1 : 0}</v></c>`
      const t = text(v); if (!t) return ''
      return `<c r="${ref}" t="inlineStr"${st}><is><t xml:space="preserve">${esc(t)}</t></is></c>`
    }).join('')}</row>`).join('')
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">`
      + `<sheetViews><sheetView workbookViewId="0">${s.rows.length > 1 ? '<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/>' : ''}</sheetView></sheetViews>`
      + `<cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols>`
      + `<sheetData>${rows}</sheetData>${s.rows.length > 1 && s.rows[0]?.length ? `<autoFilter ref="A1:${colName(s.rows[0].length - 1)}${s.rows.length}"/>` : ''}</worksheet>`
  }
  const files = [
    { name: '[Content_Types].xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${names.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}<Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/></Types>` },
    { name: '_rels/.rels', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/></Relationships>` },
    { name: 'docProps/app.xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>Market Simulator</Application></Properties>` },
    { name: 'xl/workbook.xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${names.map((n, i) => `<sheet name="${esc(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>` },
    { name: 'xl/_rels/workbook.xml.rels', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${names.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${names.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>` },
    { name: 'xl/styles.xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF6D28D9"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/></cellXfs></styleSheet>` },
    ...sheets.map((s, i) => ({ name: `xl/worksheets/sheet${i + 1}.xml`, data: sheetXml(s) })),
  ]
  return zip(files)
}
export function downloadXlsx(sheets: Sheet[], base: string) {
  saveBlob(new Blob([xlsx(sheets.filter((s) => s.rows.length))], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), fileName(base, 'xlsx'))
}

// ---- charts as pictures -----------------------------------------------------------------------------------------------------------
const PAINT = ['fill', 'stroke', 'stroke-width', 'stroke-dasharray', 'stroke-linecap', 'stroke-linejoin', 'opacity', 'fill-opacity', 'stroke-opacity', 'font-size', 'font-family', 'font-weight', 'text-anchor', 'dominant-baseline', 'visibility', 'display']
/** An SVG with every computed paint inlined (theme CSS variables resolved), so it draws the same outside the page. */
export function standaloneSvg(svg: SVGSVGElement): { markup: string; w: number; h: number } {
  const box = svg.getBoundingClientRect()
  const w = Math.max(1, Math.round(box.width)), h = Math.max(1, Math.round(box.height))
  const clone = svg.cloneNode(true) as SVGSVGElement
  const src = [svg, ...Array.from(svg.querySelectorAll('*'))], dst = [clone, ...Array.from(clone.querySelectorAll('*'))]
  src.forEach((el, i) => {
    const cs = getComputedStyle(el), d = dst[i] as SVGElement
    const style = PAINT.map((p) => { const v = cs.getPropertyValue(p); return v ? `${p}:${v}` : '' }).filter(Boolean).join(';')
    d.setAttribute('style', style)
  })
  clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg'); clone.setAttribute('width', String(w)); clone.setAttribute('height', String(h))
  if (!clone.getAttribute('viewBox')) clone.setAttribute('viewBox', `0 0 ${w} ${h}`)
  return { markup: new XMLSerializer().serializeToString(clone), w, h }
}

/** A PNG of a chart (its first <canvas> or <svg>), on the page's card colour, at twice the screen resolution. */
export async function chartPng(el: Element, background?: string): Promise<{ url: string; w: number; h: number } | null> {
  const bg = background ?? (getComputedStyle(document.documentElement).getPropertyValue('--surface-hex').trim() || (document.documentElement.classList.contains('dark') ? '#0f172a' : '#ffffff'))
  const cv = el instanceof HTMLCanvasElement ? el : el.querySelector('canvas')
  const svg = el instanceof SVGSVGElement ? el : el.querySelector('svg')
  if (cv && (!svg || cv.getBoundingClientRect().width >= svg.getBoundingClientRect().width)) {
    const out = document.createElement('canvas'); out.width = cv.width; out.height = cv.height
    const x = out.getContext('2d')!; x.fillStyle = bg; x.fillRect(0, 0, out.width, out.height); x.drawImage(cv, 0, 0)
    return { url: out.toDataURL('image/png'), w: cv.getBoundingClientRect().width, h: cv.getBoundingClientRect().height }
  }
  if (!svg) return null
  const { markup, w, h } = standaloneSvg(svg)
  const img = new Image()
  const url = URL.createObjectURL(new Blob([markup], { type: 'image/svg+xml' }))
  try {
    await new Promise<void>((res, rej) => { img.onload = () => res(); img.onerror = () => rej(new Error('The chart could not be drawn')); img.src = url })
    const k = 2, out = document.createElement('canvas'); out.width = w * k; out.height = h * k
    const x = out.getContext('2d')!; x.fillStyle = bg; x.fillRect(0, 0, out.width, out.height); x.drawImage(img, 0, 0, out.width, out.height)
    return { url: out.toDataURL('image/png'), w, h }
  } finally { URL.revokeObjectURL(url) }
}
export async function downloadChartPng(el: Element, base: string) {
  const p = await chartPng(el)
  if (!p) throw new Error('No chart to save here')
  const bin = atob(p.url.split(',')[1]); const b = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) b[i] = bin.charCodeAt(i)
  saveBlob(new Blob([b], { type: 'image/png' }), fileName(base, 'png'))
}

// ---- reports ----------------------------------------------------------------------------------------------------------------------
export interface ReportKpi { label: string; value: string; tone?: 'good' | 'warn' | 'bad' }
export interface ReportSection { heading: string; note?: string; kpis?: ReportKpi[]; table?: { rows: Cell[][]; caption?: string }; image?: string; html?: string }
export interface Report { title: string; subtitle?: string; sections: ReportSection[]; footer?: string }

const h = (s: Cell) => esc(text(s))
/** A self-contained report page (inline styles, pictures as data URLs): opens offline in any browser, prints cleanly to PDF. */
export function reportHtml(r: Report): string {
  const when = new Date().toLocaleString()
  const sec = (s: ReportSection) => `<section><h2>${h(s.heading)}</h2>${s.note ? `<p class="note">${h(s.note)}</p>` : ''}`
    + (s.kpis?.length ? `<div class="kpis">${s.kpis.map((k) => `<div class="kpi ${k.tone ?? ''}"><div class="l">${h(k.label)}</div><div class="v">${h(k.value)}</div></div>`).join('')}</div>` : '')
    + (s.image ? `<figure><img src="${s.image}" alt="${h(s.heading)}"></figure>` : '')
    + (s.table && s.table.rows.length ? `<table>${s.table.caption ? `<caption>${h(s.table.caption)}</caption>` : ''}<thead><tr>${s.table.rows[0].map((c) => `<th>${h(c)}</th>`).join('')}</tr></thead><tbody>${s.table.rows.slice(1).map((row) => `<tr>${row.map((c) => `<td${typeof c === 'number' ? ' class="n"' : ''}>${h(typeof c === 'number' ? c.toLocaleString() : c)}</td>`).join('')}</tr>`).join('')}</tbody></table>` : '')
    + (s.html ?? '') + '</section>'
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${h(r.title)}</title><style>
*{box-sizing:border-box}body{margin:0;font:14px/1.5 Inter,"Segoe UI",Roboto,Vazirmatn,Tahoma,sans-serif;color:#0f172a;background:#f1f5f9}
.page{max-width:1100px;margin:0 auto;padding:28px}header{background:linear-gradient(120deg,#6d28d9,#db2777);color:#fff;border-radius:18px;padding:22px 26px;box-shadow:0 10px 30px -12px rgba(109,40,217,.55)}
header h1{margin:0;font-size:24px}header p{margin:4px 0 0;opacity:.9}.meta{font-size:12px;opacity:.85;margin-top:8px}
section{background:#fff;border:1px solid #e2e8f0;border-radius:16px;padding:18px 20px;margin-top:16px;break-inside:avoid}h2{margin:0 0 10px;font-size:16px;color:#4c1d95}
.note{margin:-4px 0 10px;color:#475569;font-size:13px}.kpis{display:grid;grid-template-columns:repeat(auto-fill,minmax(160px,1fr));gap:10px}
.kpi{border:1px solid #e2e8f0;border-radius:12px;padding:10px 12px;background:#f8fafc;border-top:3px solid #8b5cf6}.kpi .l{font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:.04em;color:#64748b}.kpi .v{font-size:22px;font-weight:800;font-variant-numeric:tabular-nums}
.kpi.good{border-top-color:#10b981}.kpi.warn{border-top-color:#f59e0b}.kpi.bad{border-top-color:#f43f5e}.kpi.bad .v{color:#be123c}
figure{margin:6px 0 0}img{max-width:100%;max-height:440px;width:auto;border-radius:10px;border:1px solid #e2e8f0}
table{width:100%;border-collapse:collapse;margin-top:6px;font-size:12.5px}caption{text-align:start;font-weight:700;color:#334155;padding-bottom:6px}th{background:#6d28d9;color:#fff;text-align:start;padding:7px 9px;font-size:11px;text-transform:uppercase;letter-spacing:.04em}
td{padding:6px 9px;border-bottom:1px solid #eef2f7}tr:nth-child(even) td{background:#fafaff}td.n{text-align:end;font-variant-numeric:tabular-nums}
footer{color:#64748b;font-size:12px;text-align:center;margin:18px 0 6px}
@media print{body{background:#fff}.page{padding:0}header{box-shadow:none;-webkit-print-color-adjust:exact;print-color-adjust:exact}th,.kpi{-webkit-print-color-adjust:exact;print-color-adjust:exact}section{border-color:#cbd5e1}@page{size:A4;margin:14mm}}
</style></head><body><div class="page"><header><h1>${h(r.title)}</h1>${r.subtitle ? `<p>${h(r.subtitle)}</p>` : ''}<div class="meta">Market Simulator · ${h(when)}</div></header>${r.sections.map(sec).join('')}<footer>${h(r.footer ?? 'Generated by Market Simulator')}</footer></div></body></html>`
}

/** Prints an HTML document (the browser's print dialog, where "Save as PDF" makes the PDF). The document runs in a frame
 *  without scripts, so a report can never run code in the application. */
export function printHtml(html: string) {
  const f = document.createElement('iframe')
  f.setAttribute('sandbox', 'allow-modals allow-same-origin')
  f.setAttribute('aria-hidden', 'true')
  f.style.cssText = 'position:fixed;right:0;bottom:0;width:1px;height:1px;border:0;opacity:0;pointer-events:none'
  f.srcdoc = html
  f.onload = () => {
    const w = f.contentWindow
    if (!w) { f.remove(); return }
    const done = () => setTimeout(() => f.remove(), 500)
    w.addEventListener('afterprint', done, { once: true })
    setTimeout(done, 120000)
    w.focus(); w.print()
  }
  document.body.appendChild(f)
}
