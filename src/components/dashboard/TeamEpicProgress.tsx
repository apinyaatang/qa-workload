import { Fragment, useEffect, useMemo, useState } from 'react'
import { Loader2, ChevronDown, ChevronRight, CheckCircle2, CalendarRange, ListTodo } from 'lucide-react'
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts'
import { epicDb } from '../../lib/epicDb'
import { isEpicTableEpic } from '../../utils/epicMapping'
import { localIsoDate } from '../../utils/epicDateTone'
import { buildOwnerRows, weekRange, testWindow, remainingToTest, isTestingThisWeek, type PrevCounts } from '../../utils/teamProgress'
import { ADO_CONFIG_KEY, type AzureDevOpsConfig, type Epic } from '../../types/epic'
import StatCard from './StatCard'

function fmt(iso: string | null | undefined): string {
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

/** ชื่อสั้นสำหรับกราฟ — ใช้ชื่อเล่นในวงเล็บถ้ามี */
function shortName(name: string): string {
  const nick = name.match(/\(([^)]+)\)\s*$/)?.[1]
  return nick || name.split(' ')[0]
}

function Delta({ n }: { n: number }) {
  if (n > 0) return <span className="font-semibold text-emerald-600 dark:text-emerald-400">▲ +{n}</span>
  if (n < 0) return <span className="font-semibold text-red-600 dark:text-red-400">▼ {n}</span>
  return <span className="text-gray-400 dark:text-slate-500">– 0</span>
}

function PctMove({ today, prev }: { today: number | null; prev: number | null }) {
  if (today == null) return <span className="text-gray-400">—</span>
  const arrow = prev == null || today === prev ? '–' : today > prev ? '▲' : '▼'
  return (
    <span className="tabular-nums">
      <span className="text-gray-400 dark:text-slate-500">{prev ?? '—'}%</span>
      <span className="mx-1 text-gray-300 dark:text-slate-600">→</span>
      <span className="font-semibold text-gray-800 dark:text-slate-100">{today}%</span>
      <span className="ml-1 text-[10px] text-gray-400">{arrow}</span>
    </span>
  )
}

export default function TeamEpicProgress() {
  const [epics, setEpics] = useState<Epic[]>([])
  const [prev, setPrev] = useState<Map<number, PrevCounts & { syncedAt: string }>>(new Map())
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [open, setOpen] = useState<Set<string>>(new Set())

  useEffect(() => {
    Promise.all([epicDb.getAll(), epicDb.getPreviousProgress()])
      .then(([all, p]) => { setEpics(all.filter(isEpicTableEpic)); setPrev(p) })
      .catch(e => setError(e?.message ?? 'โหลดข้อมูล Epic ไม่สำเร็จ'))
      .finally(() => setLoading(false))
  }, [])

  const [todayIso] = useState(() => localIsoDate(new Date()))
  const { mon, fri } = weekRange(todayIso)
  const rows = useMemo(() => buildOwnerRows(epics, prev, todayIso), [epics, prev, todayIso])
  const prevSyncDate = useMemo(() => {
    let max = ''
    for (const p of prev.values()) if (p.syncedAt > max) max = p.syncedAt
    return max ? localIsoDate(new Date(max)) : null
  }, [prev])

  const teamDelta = rows.reduce((n, r) => n + r.doneDelta, 0)
  const weekEpicCount = rows.reduce((n, r) => n + r.weekEpics.length, 0)
  const weekRemaining = rows.reduce((n, r) => n + r.remainingThisWeek, 0)
  const chartData = rows.filter(r => r.weekEpics.length > 0).map(r => ({ name: shortName(r.owner), full: r.owner, remaining: r.remainingThisWeek, epics: r.weekEpics.length }))

  const toggle = (k: string) => setOpen(s => { const n = new Set(s); if (n.has(k)) n.delete(k); else n.add(k); return n })

  if (loading) return (
    <div className="flex items-center justify-center py-12 gap-3 text-gray-400 dark:text-slate-500">
      <Loader2 size={20} className="animate-spin text-indigo-500" /><span className="text-sm">กำลังโหลด Progress รายคน…</span>
    </div>
  )
  if (error) return <div className="p-4 rounded-lg bg-red-50 dark:bg-red-900/20 text-sm text-red-700 dark:text-red-300">{error}</div>

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-base font-semibold text-gray-800 dark:text-slate-100">Progress รายคน (Test Owner)</h2>
        <p className="text-xs text-gray-500 dark:text-slate-400">
          สัปดาห์นี้ {fmt(mon)} – {fmt(fri)} · เทียบกับ Sync {prevSyncDate ? fmt(prevSyncDate) : '— (ยังไม่มีประวัติ)'}
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <StatCard label="งานที่ Done เพิ่มจากเมื่อวาน (ทั้งทีม)" value={teamDelta > 0 ? `+${teamDelta}` : teamDelta}
          sub="Done = Wait for deploy" icon={<CheckCircle2 size={20} className="text-emerald-600" />} iconBg="bg-emerald-50 dark:bg-emerald-900/20" />
        <StatCard label="Epic ที่ต้องเทสสัปดาห์นี้" value={weekEpicCount}
          sub="ช่วง Test Date → UAT/Target คาบเกี่ยวสัปดาห์นี้" icon={<CalendarRange size={20} className="text-indigo-600" />} iconBg="bg-indigo-50 dark:bg-indigo-900/40" />
        <StatCard label="งานที่ยังต้องเทสสัปดาห์นี้" value={weekRemaining}
          sub="ไม่รวม Done และ Waiting confirm" icon={<ListTodo size={20} className="text-sky-600" />} iconBg="bg-sky-50 dark:bg-sky-900/20" />
      </div>

      {chartData.length > 0 && (
        <div className="bg-white dark:bg-slate-800 rounded-xl border border-gray-100 dark:border-slate-700 shadow-sm p-5">
          <h3 className="text-sm font-semibold text-gray-800 dark:text-slate-100 mb-3">งานที่ยังต้องเทสสัปดาห์นี้ รายคน</h3>
          <ResponsiveContainer width="100%" height={200}>
            <BarChart data={chartData} margin={{ top: 5, right: 10, left: 0, bottom: 5 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#94a3b833" />
              <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#94a3b8' }} />
              <YAxis tick={{ fontSize: 11, fill: '#94a3b8' }} allowDecimals={false} />
              <Tooltip
                formatter={(v, _n, item) => [`${v} งาน (${(item?.payload as { epics: number }).epics} Epic)`, 'ยังต้องเทส']}
                labelFormatter={(_l, p) => (p?.[0]?.payload as { full?: string })?.full ?? ''} />
              <Bar dataKey="remaining" fill="#0ea5e9" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}

      <div className="bg-white dark:bg-slate-800 rounded-xl border border-gray-100 dark:border-slate-700 shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[860px] text-sm">
            <thead>
              <tr className="bg-gray-50 dark:bg-slate-700/60 text-gray-500 dark:text-slate-400 text-xs">
                <th className="text-left px-5 py-3 font-medium">Test Owner</th>
                <th className="text-right px-4 py-3 font-medium">Epic ทั้งหมด</th>
                <th className="text-right px-4 py-3 font-medium">Epic เทสสัปดาห์นี้</th>
                <th className="text-right px-4 py-3 font-medium">งานที่ยังต้องเทส</th>
                <th className="text-right px-4 py-3 font-medium">Done วันนี้</th>
                <th className="text-right px-4 py-3 font-medium">เพิ่มจากเมื่อวาน</th>
                <th className="text-right px-5 py-3 font-medium">Done % (เมื่อวาน → วันนี้)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-50 dark:divide-slate-700">
              {rows.length === 0 && (
                <tr><td colSpan={7} className="px-5 py-8 text-center text-gray-400 dark:text-slate-500">ยังไม่มี Epic ที่มี Test Owner</td></tr>
              )}
              {rows.map(r => {
                const isOpen = open.has(r.owner)
                return (
                  <Fragment key={r.owner}>
                    <tr onClick={() => toggle(r.owner)} className="cursor-pointer hover:bg-gray-50/60 dark:hover:bg-slate-700/40">
                      <td className="px-5 py-3 font-medium text-gray-900 dark:text-white">
                        <span className="inline-flex items-center gap-1.5">
                          {isOpen ? <ChevronDown size={14} className="text-gray-400" /> : <ChevronRight size={14} className="text-gray-400" />}
                          {r.owner}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums text-gray-600 dark:text-slate-300">{r.epics.length}</td>
                      <td className="px-4 py-3 text-right tabular-nums text-gray-800 dark:text-slate-100">{r.weekEpics.length}</td>
                      <td className="px-4 py-3 text-right tabular-nums font-semibold text-sky-600 dark:text-sky-400">{r.remainingThisWeek}</td>
                      <td className="px-4 py-3 text-right tabular-nums text-gray-800 dark:text-slate-100">{r.doneToday} <span className="text-xs text-gray-400">/ {r.totalToday}</span></td>
                      <td className="px-4 py-3 text-right tabular-nums"><Delta n={r.doneDelta} /></td>
                      <td className="px-5 py-3 text-right text-xs"><PctMove today={r.donePctToday} prev={r.donePctYesterday} /></td>
                    </tr>
                    {isOpen && (
                      <tr className="bg-gray-50/60 dark:bg-slate-900/40">
                        <td colSpan={7} className="px-5 py-3">
                          <table className="w-full text-xs">
                            <thead className="text-gray-400 dark:text-slate-500">
                              <tr>
                                <th className="text-left font-medium py-1 w-[80px]">Epic No</th>
                                <th className="text-left font-medium py-1">Epic</th>
                                <th className="text-left font-medium py-1 w-[250px]">ช่วงเทส</th>
                                <th className="text-right font-medium py-1 w-[110px]">ยังต้องเทส</th>
                                <th className="text-right font-medium py-1 w-[90px]">Done</th>
                                <th className="text-right font-medium py-1 w-[110px]">เพิ่มจากเมื่อวาน</th>
                              </tr>
                            </thead>
                            <tbody>
                              {[...r.epics]
                                .sort((a, b) => Number(isTestingThisWeek(b, todayIso)) - Number(isTestingThisWeek(a, todayIso)) || a.epicNo - b.epicNo)
                                .map(e => {
                                  const w = testWindow(e)
                                  const thisWeek = isTestingThisWeek(e, todayIso)
                                  const p = prev.get(e.epicNo)
                                  const done = e.waitDeployCount ?? 0
                                  const url = adoItemUrl(e.epicNo)
                                  return (
                                    <tr key={e.id} className="border-t border-gray-100 dark:border-slate-700/60">
                                      <td className="py-1.5 font-mono">
                                        {url ? <a href={url} target="_blank" rel="noopener noreferrer" onClick={ev => ev.stopPropagation()} className="text-blue-600 dark:text-blue-400 hover:underline">{e.epicNo}</a> : e.epicNo}
                                      </td>
                                      <td className="py-1.5 pr-3 text-gray-700 dark:text-slate-200"><span className="block truncate max-w-[420px]" title={e.feature}>{e.feature || '—'}</span></td>
                                      <td className="py-1.5 whitespace-nowrap">
                                        {w ? `${fmt(w.start)} – ${fmt(w.end)}` : '—'}
                                        {thisWeek && <span className="ml-1.5 rounded bg-indigo-100 dark:bg-indigo-500/20 px-1.5 py-0.5 text-[10px] text-indigo-700 dark:text-indigo-300">สัปดาห์นี้</span>}
                                      </td>
                                      <td className="py-1.5 text-right tabular-nums">{e.itemsTotal == null ? '—' : remainingToTest(e)}</td>
                                      <td className="py-1.5 text-right tabular-nums">{e.itemsTotal == null ? '—' : `${done} / ${e.itemsTotal}`}</td>
                                      <td className="py-1.5 text-right tabular-nums"><Delta n={e.itemsTotal == null ? 0 : done - (p?.waitDeployCount ?? done)} /></td>
                                    </tr>
                                  )
                                })}
                            </tbody>
                          </table>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                )
              })}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  )
}
