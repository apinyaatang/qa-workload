import { Fragment, useEffect, useMemo, useState } from 'react'
import { Loader2, AlertCircle, X, ChevronDown, ChevronRight } from 'lucide-react'
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Legend, LabelList } from 'recharts'
import { epicDb } from '../../lib/epicDb'
import { isDeployedTabEpic, stripBuzzebees } from '../../utils/epicMapping'
import { buildMonthRows, filterEpics, countByType, monthLabel, epicType, NO_MONTH, } from '../../utils/goliveSummary'
import { MultiSelect } from '../epic/EpicView'
import { ADO_CONFIG_KEY, type AzureDevOpsConfig, type Epic } from '../../types/epic'

// สีต่อ Type of Epic — คงที่ เพื่อให้กราฟ / ตาราง / ป้ายตรงกัน
const TYPE_COLORS: Record<string, string> = {
  'CR': '#f59e0b',
  'Product Internal': '#8b5cf6',
  'Product Development': '#6366f1',
  'Internal Request': '#14b8a6',
  'Tech Improvement': '#06b6d4',
  'New Project': '#10b981',
  'Epic': '#64748b',
  '(ว่าง)': '#cbd5e1',
}
const FALLBACK = ['#ec4899', '#84cc16', '#f97316', '#0ea5e9']
function typeColor(t: string, i: number) { return TYPE_COLORS[t] ?? FALLBACK[i % FALLBACK.length] }

function fmtDate(iso: string | null): string {
  if (!iso) return '—'
  const [y, m, d] = iso.slice(0, 10).split('-')
  return `${d}/${m}/${y}`
}

function adoItemUrl(epicNo: number): string | null {
  try {
    const cfg: AzureDevOpsConfig = JSON.parse(localStorage.getItem(ADO_CONFIG_KEY) ?? 'null')
    if (!cfg?.orgUrl || !cfg?.project) return null
    return `${cfg.orgUrl.replace(/\/$/, '')}/${encodeURIComponent(cfg.project)}/_workitems/edit/${epicNo}`
  } catch { return null }
}

function Card({ label, value, color }: { label: string; value: number; color?: string }) {
  return (
    <div className="rounded-xl border border-gray-200/70 dark:border-slate-700 bg-white dark:bg-slate-800 px-4 py-3 shadow-sm min-w-0">
      <div className="flex items-center gap-1.5 text-[11px] text-gray-500 dark:text-slate-400 truncate">
        {color && <i className="inline-block w-2.5 h-2.5 rounded-sm shrink-0" style={{ background: color }} />}{label}
      </div>
      <div className="mt-0.5 text-2xl font-semibold tabular-nums text-gray-900 dark:text-white">{value}</div>
    </div>
  )
}

const inputCls = 'px-2 py-1.5 rounded-lg border border-gray-200 dark:border-slate-600 bg-white dark:bg-slate-800 text-gray-700 dark:text-slate-200 text-sm [color-scheme:light] dark:[color-scheme:dark]'

export default function SummaryReport() {
  const [all, setAll] = useState<Epic[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [types, setTypes] = useState<string[]>([])
  const [fromMonth, setFromMonth] = useState('')
  const [toMonth, setToMonth] = useState('')
  const [openMonths, setOpenMonths] = useState<Set<string>>(new Set())
  const [openProjects, setOpenProjects] = useState<Set<string>>(new Set())   // key = month|project
  const toggleSet = (set: (f: (s: Set<string>) => Set<string>) => void, k: string) =>
    set(s => { const n = new Set(s); if (n.has(k)) n.delete(k); else n.add(k); return n })

  useEffect(() => {
    let cancelled = false
    epicDb.getAll()
      .then(list => { if (!cancelled) setAll(list.filter(isDeployedTabEpic)) })
      .catch((e: unknown) => { if (!cancelled) setError(e instanceof Error ? e.message : 'โหลดข้อมูลไม่สำเร็จ') })
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [])

  // Type ทั้งหมด (เรียงตามจำนวนมาก → น้อย) — ใช้เป็นตัวเลือก Filter และลำดับชั้นในกราฟ
  const allTypes = useMemo(() => {
    const c = countByType(all)
    return Object.keys(c).sort((a, b) => c[b] - c[a] || a.localeCompare(b))
  }, [all])
  const epics = useMemo(() => filterEpics(all, { types, fromMonth, toMonth }), [all, types, fromMonth, toMonth])
  const rows = useMemo(() => buildMonthRows(epics), [epics])
  const shownTypes = useMemo(() => allTypes.filter(t => epics.some(e => epicType(e) === t)), [allTypes, epics])
  const typeCounts = useMemo(() => countByType(epics), [epics])
  const colorOf = (t: string) => typeColor(t, allTypes.indexOf(t))

  const chartData = rows.map(r => ({ month: r.month, label: monthLabel(r.month), total: r.total, ...r.byType }))
  // ชั้นบนสุดที่มีค่าของแต่ละเดือน — วางตัวเลขยอดรวมไว้เหนือชั้นนั้น
  const topTypeOf = new Map(chartData.map(d => [d.month, [...shownTypes].reverse().find(t => ((d as Record<string, unknown>)[t] as number) > 0)]))

  // ต่อเดือน: จัดกลุ่ม Epic ตาม Project (เรียงจำนวนมาก → น้อย)
  const projectsOf = (epicsOfMonth: Epic[]) => {
    const m = new Map<string, Epic[]>()
    for (const e of epicsOfMonth) {
      const k = e.project || '(ไม่มี Area Path)'
      if (!m.has(k)) m.set(k, [])
      m.get(k)!.push(e)
    }
    return [...m.entries()].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]))
  }

  function openMonthFromChart(month: string) {
    setOpenMonths(s => new Set(s).add(month))
    setTimeout(() => document.getElementById(`month-${month}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 50)
  }
  const hasFilter = types.length > 0 || !!fromMonth || !!toMonth

  if (loading) return (
    <div className="flex items-center justify-center py-24 gap-3 text-gray-400 dark:text-slate-500">
      <Loader2 size={22} className="animate-spin text-indigo-500" /><span className="text-sm">กำลังโหลด...</span>
    </div>
  )
  if (error) return (
    <div className="flex items-start gap-2 p-4 bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-lg text-red-700 dark:text-red-300 text-sm">
      <AlertCircle size={16} className="shrink-0 mt-0.5" />{error}
    </div>
  )

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-gray-500 dark:text-slate-400">
          Epic ที่ Go-live รายเดือน · เงื่อนไขเดียวกับแท็บ Deployed · นับเดือนจาก Target date
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <MultiSelect value={types} options={allTypes} placeholder="ทุก Type of Epic" onChange={setTypes} minWidth={190} />
          <span className="text-xs text-gray-500 dark:text-slate-400">เดือน</span>
          <input type="month" value={fromMonth} max={toMonth || undefined} onChange={e => setFromMonth(e.target.value)} aria-label="เดือนเริ่ม" className={inputCls} />
          <span className="text-gray-400">–</span>
          <input type="month" value={toMonth} min={fromMonth || undefined} onChange={e => setToMonth(e.target.value)} aria-label="เดือนสิ้นสุด" className={inputCls} />
          {hasFilter && (
            <button onClick={() => { setTypes([]); setFromMonth(''); setToMonth('') }}
              className="flex items-center gap-1 text-xs text-gray-500 hover:text-gray-700 dark:text-slate-400 dark:hover:text-slate-200">
              <X size={12} /> ล้าง Filter
            </button>
          )}
        </div>
      </div>

      {/* Cards: ทั้งหมด + แยก Type */}
      <div className="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-8 gap-3">
        <Card label="Go-live ทั้งหมด" value={epics.length} />
        {shownTypes.map(t => <Card key={t} label={t} value={typeCounts[t] ?? 0} color={colorOf(t)} />)}
      </div>

      {/* Chart */}
      <div className="bg-white dark:bg-slate-800 rounded-xl border border-gray-100 dark:border-slate-700 shadow-sm p-5">
        <div className="flex items-baseline justify-between mb-3">
          <h2 className="text-sm font-semibold text-gray-800 dark:text-slate-100">จำนวน Epic ที่ Go-live รายเดือน (แยก Type of Epic)</h2>
          <span className="text-[11px] text-gray-400 dark:text-slate-500">กดแท่งเพื่อเปิดเดือนนั้นในตาราง</span>
        </div>
        {rows.length === 0 ? (
          <p className="py-16 text-center text-sm text-gray-400 dark:text-slate-500">ไม่มี Epic ตามเงื่อนไข</p>
        ) : (
          <ResponsiveContainer width="100%" height={320}>
            <BarChart data={chartData} margin={{ top: 22, right: 8, left: 0, bottom: 0 }}
              onClick={st => {
                const i = Number(st?.activeTooltipIndex)
                const m = Number.isInteger(i) ? chartData[i]?.month : undefined
                if (m) openMonthFromChart(m)
              }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#94a3b833" vertical={false} />
              <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#94a3b8' }} />
              <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#94a3b8' }} width={36} />
              <Tooltip cursor={{ fill: '#94a3b822' }}
                contentStyle={{ fontSize: 11, padding: '4px 8px', borderRadius: 6, lineHeight: 1.35, border: '1px solid #e2e8f0', boxShadow: '0 2px 6px rgba(0,0,0,.12)' }}
                labelStyle={{ color: '#334155', fontWeight: 600, marginBottom: 2 }}
                itemStyle={{ padding: 0 }}
                formatter={(v, n) => [`${v}`, n]}
                labelFormatter={(l, p) => `${l} · รวม ${(p?.[0]?.payload as { total?: number })?.total ?? 0}`} />
              <Legend wrapperStyle={{ fontSize: 11 }} />
              {shownTypes.map((t, i) => (
                <Bar key={t} dataKey={t} stackId="a" fill={colorOf(t)} cursor="pointer"
                  radius={i === shownTypes.length - 1 ? [4, 4, 0, 0] : [0, 0, 0, 0]}>
                  {/* ยอดรวมของเดือน: วาดเฉพาะเหนือชั้นบนสุดที่มีค่า */}
                  <LabelList position="top" style={{ fontSize: 11, fontWeight: 600, fill: '#94a3b8' }}
                    valueAccessor={(entry: { payload?: { month?: string; total?: number } }) =>
                      entry.payload && topTypeOf.get(entry.payload.month ?? '') === t ? entry.payload.total : ''} />
                </Bar>
              ))}
            </BarChart>
          </ResponsiveContainer>
        )}
      </div>

      {/* Month × Type table */}
      {rows.length > 0 && (
        <div className="bg-white dark:bg-slate-800 rounded-xl border border-gray-100 dark:border-slate-700 shadow-sm overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-gray-50 dark:bg-slate-700/60 text-gray-500 dark:text-slate-400 text-xs">
                  <th className="text-left px-4 py-2.5 font-medium">เดือน (Target date) / Project</th>
                  {shownTypes.map(t => (
                    <th key={t} className="text-right px-3 py-2.5 font-medium whitespace-nowrap">
                      <span className="inline-flex items-center gap-1.5"><i className="inline-block w-2 h-2 rounded-sm" style={{ background: colorOf(t) }} />{t}</span>
                    </th>
                  ))}
                  <th className="text-right px-4 py-2.5 font-semibold">รวม</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-50 dark:divide-slate-700">
                {rows.map(r => {
                  const mOpen = openMonths.has(r.month)
                  return (
                    <Fragment key={r.month}>
                      <tr id={`month-${r.month}`} onClick={() => toggleSet(setOpenMonths, r.month)}
                        className={`cursor-pointer ${mOpen ? 'bg-indigo-50/70 dark:bg-indigo-500/10' : 'hover:bg-gray-50/60 dark:hover:bg-slate-700/40'}`}>
                        <td className="px-4 py-2 text-gray-800 dark:text-slate-100 font-medium">
                          <span className="inline-flex items-center gap-1.5">
                            {mOpen ? <ChevronDown size={14} className="text-gray-400" /> : <ChevronRight size={14} className="text-gray-400" />}
                            {r.month === NO_MONTH ? 'ไม่ระบุเดือน' : monthLabel(r.month)}
                          </span>
                        </td>
                        {shownTypes.map(t => <td key={t} className="px-3 py-2 text-right tabular-nums text-gray-600 dark:text-slate-300">{r.byType[t] ?? <span className="text-gray-300 dark:text-slate-600">–</span>}</td>)}
                        <td className="px-4 py-2 text-right tabular-nums font-semibold text-gray-900 dark:text-white">{r.total}</td>
                      </tr>
                      {mOpen && projectsOf(r.epics).map(([project, list]) => {
                        const pk = `${r.month}|${project}`
                        const pOpen = openProjects.has(pk)
                        const byType = countByType(list)
                        return (
                          <Fragment key={pk}>
                            <tr onClick={() => toggleSet(setOpenProjects, pk)}
                              className="cursor-pointer bg-gray-50/70 dark:bg-slate-900/30 hover:bg-gray-100/70 dark:hover:bg-slate-700/40 text-xs">
                              <td className="py-1.5 pl-10 pr-4 text-gray-700 dark:text-slate-200">
                                <span className="inline-flex items-center gap-1.5">
                                  {pOpen ? <ChevronDown size={12} className="text-gray-400" /> : <ChevronRight size={12} className="text-gray-400" />}
                                  <span title={project}>{stripBuzzebees(project) || project}</span>
                                </span>
                              </td>
                              {shownTypes.map(t => <td key={t} className="px-3 py-1.5 text-right tabular-nums text-gray-500 dark:text-slate-400">{byType[t] ?? ''}</td>)}
                              <td className="px-4 py-1.5 text-right tabular-nums font-medium text-gray-700 dark:text-slate-200">{list.length}</td>
                            </tr>
                            {pOpen && [...list].sort((x, y) => (x.targetDate ?? '').localeCompare(y.targetDate ?? '') || x.epicNo - y.epicNo).map(e => {
                              const url = adoItemUrl(e.epicNo)
                              const t = epicType(e)
                              return (
                                <tr key={e.id} className="bg-white dark:bg-slate-800 text-xs">
                                  <td colSpan={shownTypes.length + 2} className="py-1.5 pl-16 pr-4">
                                    <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-gray-600 dark:text-slate-300">
                                      {url ? <a href={url} target="_blank" rel="noopener noreferrer" className="font-mono text-blue-600 dark:text-blue-400 hover:underline">{e.epicNo}</a> : <span className="font-mono">{e.epicNo}</span>}
                                      <span className="text-gray-800 dark:text-slate-100 truncate max-w-[420px]" title={e.feature}>{e.feature || '—'}</span>
                                      <span className="inline-flex items-center gap-1"><i className="inline-block w-2 h-2 rounded-sm" style={{ background: colorOf(t) }} />{t}</span>
                                      <span className="tabular-nums">Target {fmtDate(e.targetDate)}</span>
                                      <span>{e.state}</span>
                                      {e.pmName && <span className="text-gray-400 dark:text-slate-500">PM {e.pmName}</span>}
                                    </div>
                                  </td>
                                </tr>
                              )
                            })}
                          </Fragment>
                        )
                      })}
                    </Fragment>
                  )
                })}
                <tr className="bg-gray-50 dark:bg-slate-700/40 font-semibold">
                  <td className="px-4 py-2 text-gray-800 dark:text-slate-100">รวม</td>
                  {shownTypes.map(t => <td key={t} className="px-3 py-2 text-right tabular-nums text-gray-800 dark:text-slate-100">{typeCounts[t] ?? 0}</td>)}
                  <td className="px-4 py-2 text-right tabular-nums text-gray-900 dark:text-white">{epics.length}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      )}

    </div>
  )
}
