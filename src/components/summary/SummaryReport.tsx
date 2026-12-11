import { useEffect, useMemo, useState } from 'react'
import { Loader2, AlertCircle, X, CalendarCheck } from 'lucide-react'
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Legend, LabelList } from 'recharts'
import { epicDb } from '../../lib/epicDb'
import { isDeployedTabEpic, stripBuzzebees } from '../../utils/epicMapping'
import { buildMonthRows, filterEpics, countByType, monthLabel, epicType, NO_MONTH, type MonthRow } from '../../utils/goliveSummary'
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
  const [selected, setSelected] = useState<string | null>(null)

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

  // __cap = ชั้นบนสุดที่มองไม่เห็น ไว้วางตัวเลขยอดรวมบนหัวแท่งทุกเดือน (ชั้น Type บนสุดอาจเป็น 0)
  const chartData = rows.map(r => ({ month: r.month, label: monthLabel(r.month), total: r.total, __cap: 0.0001, ...r.byType }))
  const selectedRow: MonthRow | undefined = rows.find(r => r.month === selected)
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
          <span className="text-[11px] text-gray-400 dark:text-slate-500">กดแท่งเพื่อดูรายการ Epic</span>
        </div>
        {rows.length === 0 ? (
          <p className="py-16 text-center text-sm text-gray-400 dark:text-slate-500">ไม่มี Epic ตามเงื่อนไข</p>
        ) : (
          <ResponsiveContainer width="100%" height={320}>
            <BarChart data={chartData} margin={{ top: 22, right: 8, left: 0, bottom: 0 }}
              onClick={st => {
                const i = Number(st?.activeTooltipIndex)
                const m = Number.isInteger(i) ? chartData[i]?.month : undefined
                if (m) setSelected(m)
              }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#94a3b833" vertical={false} />
              <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#94a3b8' }} />
              <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#94a3b8' }} width={36} />
              <Tooltip cursor={{ fill: '#94a3b822' }}
                formatter={(v, n) => [`${v} Epic`, n]}
                labelFormatter={(l, p) => `${l} · รวม ${(p?.[0]?.payload as { total?: number })?.total ?? 0} Epic`} />
              <Legend wrapperStyle={{ fontSize: 11 }} />
              {shownTypes.map((t, i) => (
                <Bar key={t} dataKey={t} stackId="a" fill={colorOf(t)} cursor="pointer"
                  radius={i === shownTypes.length - 1 ? [4, 4, 0, 0] : [0, 0, 0, 0]} />
              ))}
              <Bar dataKey="__cap" stackId="a" fill="transparent" legendType="none" tooltipType="none" isAnimationActive={false}>
                <LabelList dataKey="total" position="top" style={{ fontSize: 11, fontWeight: 600, fill: '#64748b' }} />
              </Bar>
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
                  <th className="text-left px-4 py-2.5 font-medium">เดือน (Target date)</th>
                  {shownTypes.map(t => (
                    <th key={t} className="text-right px-3 py-2.5 font-medium whitespace-nowrap">
                      <span className="inline-flex items-center gap-1.5"><i className="inline-block w-2 h-2 rounded-sm" style={{ background: colorOf(t) }} />{t}</span>
                    </th>
                  ))}
                  <th className="text-right px-4 py-2.5 font-semibold">รวม</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-50 dark:divide-slate-700">
                {rows.map(r => (
                  <tr key={r.month} onClick={() => setSelected(r.month === selected ? null : r.month)}
                    className={`cursor-pointer ${r.month === selected ? 'bg-indigo-50 dark:bg-indigo-500/10' : 'hover:bg-gray-50/60 dark:hover:bg-slate-700/40'}`}>
                    <td className="px-4 py-2 text-gray-800 dark:text-slate-100">{r.month === NO_MONTH ? 'ไม่ระบุเดือน' : monthLabel(r.month)}</td>
                    {shownTypes.map(t => <td key={t} className="px-3 py-2 text-right tabular-nums text-gray-600 dark:text-slate-300">{r.byType[t] ?? <span className="text-gray-300 dark:text-slate-600">–</span>}</td>)}
                    <td className="px-4 py-2 text-right tabular-nums font-semibold text-gray-900 dark:text-white">{r.total}</td>
                  </tr>
                ))}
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

      {/* Epic list of selected month */}
      {selectedRow && (
        <div className="bg-white dark:bg-slate-800 rounded-xl border border-indigo-200 dark:border-indigo-500/40 shadow-sm overflow-hidden">
          <div className="flex items-center gap-2 px-4 py-3 border-b border-gray-100 dark:border-slate-700">
            <CalendarCheck size={16} className="text-indigo-500" />
            <h3 className="text-sm font-semibold text-gray-800 dark:text-slate-100">
              Epic ที่ Go-live {selectedRow.month === NO_MONTH ? '(ไม่ระบุเดือน)' : monthLabel(selectedRow.month)} · {selectedRow.total} Epic
            </h3>
            <button onClick={() => setSelected(null)} title="ปิด" className="ml-auto p-1 rounded text-gray-400 hover:text-gray-700 dark:hover:text-slate-200"><X size={15} /></button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[860px] text-xs">
              <thead className="text-gray-500 dark:text-slate-400 bg-gray-50 dark:bg-slate-900/40">
                <tr>
                  <th className="text-left px-4 py-2 font-medium w-[80px]">Epic No</th>
                  <th className="text-left px-3 py-2 font-medium">Epic</th>
                  <th className="text-left px-3 py-2 font-medium">Project</th>
                  <th className="text-left px-3 py-2 font-medium">Type of Epic</th>
                  <th className="text-left px-3 py-2 font-medium">Target date</th>
                  <th className="text-left px-3 py-2 font-medium">State</th>
                  <th className="text-left px-4 py-2 font-medium">PM</th>
                </tr>
              </thead>
              <tbody>
                {[...selectedRow.epics].sort((a, b) => (a.targetDate ?? '').localeCompare(b.targetDate ?? '') || a.epicNo - b.epicNo).map(e => {
                  const url = adoItemUrl(e.epicNo)
                  const t = epicType(e)
                  return (
                    <tr key={e.id} className="border-t border-gray-100 dark:border-slate-700/60">
                      <td className="px-4 py-2 font-mono">{url ? <a href={url} target="_blank" rel="noopener noreferrer" className="text-blue-600 dark:text-blue-400 hover:underline">{e.epicNo}</a> : e.epicNo}</td>
                      <td className="px-3 py-2 text-gray-800 dark:text-slate-100"><span className="block truncate max-w-[340px]" title={e.feature}>{e.feature || '—'}</span></td>
                      <td className="px-3 py-2 text-gray-600 dark:text-slate-300"><span className="block truncate max-w-[220px]" title={e.project}>{stripBuzzebees(e.project) || '—'}</span></td>
                      <td className="px-3 py-2"><span className="inline-flex items-center gap-1.5 whitespace-nowrap"><i className="inline-block w-2 h-2 rounded-sm" style={{ background: colorOf(t) }} />{t}</span></td>
                      <td className="px-3 py-2 tabular-nums whitespace-nowrap">{fmtDate(e.targetDate)}</td>
                      <td className="px-3 py-2 whitespace-nowrap text-gray-600 dark:text-slate-300">{e.state}{e.testerFlag.includes('Deployed') && !['Deployed', 'Go-live Commercial'].includes(e.state) ? ' (Flag Deployed)' : ''}</td>
                      <td className="px-4 py-2 text-gray-600 dark:text-slate-300 whitespace-nowrap">{e.pmName || '—'}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  )
}
