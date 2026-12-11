import { useMemo, useState } from 'react'
import { X } from 'lucide-react'
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Legend, LabelList } from 'recharts'
import { useApp } from '../../context/AppContext'
import { stripBuzzebees } from '../../utils/epicMapping'
import { localIsoDate } from '../../utils/epicDateTone'
import { epicStageCounts, targetCountdown } from '../../utils/projectProgress'
import { isReadyBeforeTarget, countByType, monthLabel, epicType } from '../../utils/goliveSummary'
import { MultiSelect } from '../epic/EpicView'
import type { Epic } from '../../types/epic'
import { typeColor, fmtDate, adoItemUrl, inputCls } from './summaryShared'
import Card from './SummaryCard'

const TOOLTIP_PROPS = {
  contentStyle: { fontSize: 11, padding: '4px 8px', borderRadius: 6, lineHeight: 1.35, border: '1px solid #e2e8f0', boxShadow: '0 2px 6px rgba(0,0,0,.12)' },
  labelStyle: { color: '#334155', fontWeight: 600, marginBottom: 2 },
  itemStyle: { padding: 0 },
}

/** Epic ที่งานทุกใบอยู่ Wait for deploy (Test Done 100%) ก่อนถึง Target date */
export default function ReadyBeforeTarget({ all }: { all: Epic[] }) {
  const { publicHolidays } = useApp()
  const holidaySet = useMemo(() => new Set<string>(publicHolidays.map(h => h.date)), [publicHolidays])
  const [todayIso] = useState(() => localIsoDate(new Date()))
  const [types, setTypes] = useState<string[]>([])
  const [pms, setPms] = useState<string[]>([])
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')

  const ready = useMemo(() => all.filter(e => isReadyBeforeTarget(e, todayIso)), [all, todayIso])
  const allTypes = useMemo(() => {
    const c = countByType(ready)
    return Object.keys(c).sort((a, b) => c[b] - c[a] || a.localeCompare(b))
  }, [ready])
  const pmOptions = useMemo(() => [...new Set(ready.map(e => e.pmName).filter(Boolean))].sort((a, b) => a.localeCompare(b)), [ready])

  const epics = useMemo(() => ready
    .filter(e => {
      if (types.length && !types.includes(epicType(e))) return false
      if (pms.length && !pms.includes(e.pmName ?? '')) return false
      const t = e.targetDate!.slice(0, 10)
      if (from && t < from) return false
      if (to && t > to) return false
      return true
    })
    .sort((a, b) => (a.targetDate ?? '').localeCompare(b.targetDate ?? '') || a.epicNo - b.epicNo),
  [ready, types, pms, from, to])

  const typeCounts = useMemo(() => countByType(epics), [epics])
  const shownTypes = allTypes.filter(t => typeCounts[t])
  const colorOf = (t: string) => typeColor(t, allTypes.indexOf(t))

  // กราฟตามเดือนของ Target date
  const chartData = useMemo(() => {
    const m = new Map<string, Record<string, number | string>>()
    for (const e of epics) {
      const k = e.targetDate!.slice(0, 7)
      if (!m.has(k)) m.set(k, { month: k, label: monthLabel(k), total: 0 })
      const row = m.get(k)!
      row.total = (row.total as number) + 1
      row[epicType(e)] = ((row[epicType(e)] as number) ?? 0) + 1
    }
    return [...m.values()].sort((a, b) => String(a.month).localeCompare(String(b.month)))
  }, [epics])
  const topTypeOf = new Map(chartData.map(d => [d.month as string, [...shownTypes].reverse().find(t => (d[t] as number) > 0)]))

  const hasFilter = types.length > 0 || pms.length > 0 || !!from || !!to

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-gray-500 dark:text-slate-400">
          Epic ที่ยังไม่ Go-live และงานทุกใบอยู่ Wait for deploy (Test Done 100%) ก่อนถึง Target date
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <MultiSelect value={types} options={allTypes} placeholder="ทุก Type of Epic" onChange={setTypes} minWidth={180} />
          <MultiSelect value={pms} options={['', ...pmOptions]} placeholder="ทุก PM" onChange={setPms} minWidth={160} />
          <span className="text-xs text-gray-500 dark:text-slate-400">Target date</span>
          <input type="date" value={from} min={todayIso} max={to || undefined} onChange={e => setFrom(e.target.value)} aria-label="Target date จาก" className={inputCls} />
          <span className="text-gray-400">–</span>
          <input type="date" value={to} min={from || todayIso} onChange={e => setTo(e.target.value)} aria-label="Target date ถึง" className={inputCls} />
          {hasFilter && (
            <button onClick={() => { setTypes([]); setPms([]); setFrom(''); setTo('') }}
              className="flex items-center gap-1 text-xs text-gray-500 hover:text-gray-700 dark:text-slate-400 dark:hover:text-slate-200">
              <X size={12} /> ล้าง Filter
            </button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-8 gap-3">
        <Card label="พร้อม Deploy ก่อนกำหนด" value={epics.length} />
        {shownTypes.map(t => <Card key={t} label={t} value={typeCounts[t] ?? 0} color={colorOf(t)} />)}
      </div>

      {epics.length === 0 ? (
        <div className="bg-white dark:bg-slate-800 rounded-xl border border-gray-100 dark:border-slate-700 shadow-sm py-16 text-center text-sm text-gray-400 dark:text-slate-500">
          ยังไม่มี Epic ที่พร้อม Deploy ก่อนกำหนด
        </div>
      ) : (
        <>
          <div className="bg-white dark:bg-slate-800 rounded-xl border border-gray-100 dark:border-slate-700 shadow-sm p-5">
            <h2 className="text-sm font-semibold text-gray-800 dark:text-slate-100 mb-3">จำนวน Epic ที่พร้อม Deploy ก่อนกำหนด ตามเดือนของ Target date</h2>
            <ResponsiveContainer width="100%" height={240}>
              <BarChart data={chartData} margin={{ top: 22, right: 8, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#94a3b833" vertical={false} />
                <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#94a3b8' }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#94a3b8' }} width={36} />
                <Tooltip cursor={{ fill: '#94a3b822' }} {...TOOLTIP_PROPS}
                  formatter={(v, n) => [`${v}`, n]}
                  labelFormatter={(l, p) => `${l} · รวม ${(p?.[0]?.payload as { total?: number })?.total ?? 0}`} />
                <Legend wrapperStyle={{ fontSize: 11 }} />
                {shownTypes.map((t, i) => (
                  <Bar key={t} dataKey={t} stackId="a" fill={colorOf(t)} maxBarSize={80}
                    radius={i === shownTypes.length - 1 ? [4, 4, 0, 0] : [0, 0, 0, 0]}>
                    <LabelList position="top" style={{ fontSize: 11, fontWeight: 600, fill: '#94a3b8' }}
                      valueAccessor={(entry: { payload?: { month?: string; total?: number } }) =>
                        entry.payload && topTypeOf.get(entry.payload.month ?? '') === t ? entry.payload.total : ''} />
                  </Bar>
                ))}
              </BarChart>
            </ResponsiveContainer>
          </div>

          <div className="bg-white dark:bg-slate-800 rounded-xl border border-gray-100 dark:border-slate-700 shadow-sm overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[1000px] text-xs">
                <thead className="bg-gray-50 dark:bg-slate-700/60 text-gray-500 dark:text-slate-400">
                  <tr>
                    <th className="text-left px-4 py-2.5 font-medium w-[80px]">Epic No</th>
                    <th className="text-left px-3 py-2.5 font-medium">Epic</th>
                    <th className="text-left px-3 py-2.5 font-medium">Project</th>
                    <th className="text-left px-3 py-2.5 font-medium">Type of Epic</th>
                    <th className="text-left px-3 py-2.5 font-medium">Target date</th>
                    <th className="text-right px-3 py-2.5 font-medium">งาน</th>
                    <th className="text-left px-3 py-2.5 font-medium">PM</th>
                    <th className="text-left px-4 py-2.5 font-medium">Test Owner</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-50 dark:divide-slate-700">
                  {epics.map(e => {
                    const url = adoItemUrl(e.epicNo)
                    const t = epicType(e)
                    const cd = targetCountdown(e.targetDate, todayIso, holidaySet)
                    const label = !cd ? '' : cd.status === 'today' ? 'วันนี้' : cd.workingDays > 0 ? `อีก ${cd.workingDays} วันทำการ` : 'ถึงในวันหยุดนี้'
                    return (
                      <tr key={e.id} className="hover:bg-gray-50/60 dark:hover:bg-slate-700/40">
                        <td className="px-4 py-2 font-mono">{url ? <a href={url} target="_blank" rel="noopener noreferrer" className="text-blue-600 dark:text-blue-400 hover:underline">{e.epicNo}</a> : e.epicNo}</td>
                        <td className="px-3 py-2 text-gray-800 dark:text-slate-100"><span className="block truncate max-w-[320px]" title={e.feature}>{e.feature || '—'}</span></td>
                        <td className="px-3 py-2 text-gray-600 dark:text-slate-300"><span className="block truncate max-w-[220px]" title={e.project}>{stripBuzzebees(e.project) || '—'}</span></td>
                        <td className="px-3 py-2 whitespace-nowrap"><span className="inline-flex items-center gap-1.5"><i className="inline-block w-2 h-2 rounded-sm" style={{ background: colorOf(t) }} />{t}</span></td>
                        <td className="px-3 py-2 whitespace-nowrap">
                          <span className="tabular-nums text-gray-700 dark:text-slate-200">{fmtDate(e.targetDate)}</span>
                          {label && <span className="ml-2 rounded px-1.5 py-0.5 text-[10px] font-medium bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300">{label}</span>}
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums text-gray-700 dark:text-slate-200">{epicStageCounts(e)?.total ?? '—'}</td>
                        <td className="px-3 py-2 whitespace-nowrap text-gray-600 dark:text-slate-300">{e.pmName || '—'}</td>
                        <td className="px-4 py-2 whitespace-nowrap text-gray-600 dark:text-slate-300">{e.testOwner || '—'}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  )
}
