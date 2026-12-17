import { Fragment, useEffect, useMemo, useState } from 'react'
import { Loader2, ChevronDown, ChevronRight, CheckCircle2, CalendarRange, ListTodo } from 'lucide-react'
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Cell, ReferenceLine } from 'recharts'
import { epicDb } from '../../lib/epicDb'
import { useOnEpicsSynced } from '../../lib/syncEvents'
import { isEpicTableEpic } from '../../utils/epicMapping'
import { localIsoDate } from '../../utils/epicDateTone'
import { previousWorkingDay, targetCountdown } from '../../utils/projectProgress'
import { buildOwnerRows, weekRange, testWindow, remainingToTest, isTestingThisWeek, teamCounts, teamPrevCounts, type PrevCounts } from '../../utils/teamProgress'
import { ADO_CONFIG_KEY, type AzureDevOpsConfig, type Epic } from '../../types/epic'
import StatCard from './StatCard'
import { useApp } from '../../context/AppContext'
import type { Employee } from '../../types'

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

const TEAM_COLORS = ['#0ea5e9', '#6366f1', '#10b981', '#f59e0b', '#ec4899', '#8b5cf6', '#14b8a6', '#64748b']

function teamLabel(team: string | undefined): string {
  const t = (team ?? '').trim()
  return t ? (/^\d+$/.test(t) ? `Team ${t}` : t) : 'ไม่ระบุทีม'
}

interface ChartPoint { name: string; full: string; remaining: number; epics: number }
interface TeamChart { team: string; color: string; points: ChartPoint[] }

/** แกนนอน = QA ที่ Active ทุกคน (รวมคนที่ไม่มีงาน) เรียงเป็นกลุ่มตาม Team — สีแท่งตาม Team และชื่อ Team ใต้กลุ่ม */
function TeamCharts({ charts }: { charts: TeamChart[] }) {
  const data = charts.flatMap(c => c.points.map((p, i) => ({
    ...p, color: c.color,
    // ชื่อ Team แสดงที่แท่งกลางของกลุ่ม (แกน X ชั้นที่ 2)
    teamTick: i === Math.floor((c.points.length - 1) / 2) ? c.team : '',
    key: `${c.team}|${p.full}`,
  })))
  // เส้นแบ่งระหว่าง Team
  const dividers: string[] = []
  charts.forEach((c, i) => { if (i > 0 && c.points.length) dividers.push(`${c.team}|${c.points[0].full}`) })
  return (
    <div>
      <div className="flex flex-wrap gap-x-4 gap-y-1 pb-2 text-[11px] text-gray-500 dark:text-slate-400">
        {charts.map(c => (
          <span key={c.team} className="inline-flex items-center gap-1.5">
            <i className="inline-block w-2.5 h-2.5 rounded-sm" style={{ background: c.color }} />
            <b className="font-semibold text-gray-700 dark:text-slate-200">{c.team}</b>
            {c.points.length} คน · {c.points.reduce((n, p) => n + p.remaining, 0)} งาน
          </span>
        ))}
      </div>
      <ResponsiveContainer width="100%" height={260}>
        <BarChart data={data} margin={{ top: 16, right: 8, left: 0, bottom: 0 }} barCategoryGap="20%">
          <CartesianGrid strokeDasharray="3 3" stroke="#94a3b833" vertical={false} />
          <XAxis dataKey="key" interval={0} height={44} tickLine={false}
            tickFormatter={(_v, idx) => data[idx]?.name ?? ''} angle={-35} textAnchor="end"
            tick={{ fontSize: 10, fill: '#94a3b8' }} />
          <XAxis xAxisId="team" dataKey="key" interval={0} axisLine={false} tickLine={false} height={18}
            tickFormatter={(_v, idx) => data[idx]?.teamTick ?? ''}
            tick={{ fontSize: 11, fill: '#64748b', fontWeight: 600 }} />
          <YAxis allowDecimals={false} tick={{ fontSize: 10, fill: '#94a3b8' }} width={36} />
          {dividers.map(k => <ReferenceLine key={k} x={k} stroke="#94a3b8" strokeOpacity={0.35} strokeDasharray="4 4" position="start" />)}
          <Tooltip cursor={{ fill: '#94a3b822' }}
            formatter={(v, _n, item) => [`${v} งาน (${(item?.payload as ChartPoint).epics} Epic)`, 'ยังต้องเทส']}
            labelFormatter={(_l, p) => (p?.[0]?.payload as ChartPoint | undefined)?.full ?? ''} />
          <Bar dataKey="remaining" radius={[4, 4, 0, 0]} label={{ position: 'top', fontSize: 10, fill: '#94a3b8' }}>
            {data.map(d => <Cell key={d.key} fill={d.color} />)}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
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
  const { employees, publicHolidays, setActiveView, setEpicInitialOwner, setProgressFocusEpic } = useApp()
  const goOwner = (owner: string) => { setEpicInitialOwner(owner); setActiveView('epics') }
  const goEpic = (epicNo: number) => { setProgressFocusEpic(epicNo); setActiveView('my-projects') }
  const [epics, setEpics] = useState<Epic[]>([])
  const [prev, setPrev] = useState<Map<number, PrevCounts & { syncedAt: string }>>(new Map())
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [open, setOpen] = useState<Set<string>>(new Set())

  const [reloadKey, setReloadKey] = useState(0)
  useOnEpicsSynced(() => setReloadKey(k => k + 1))   // Sync ADO ที่แถบหัวเสร็จ → โหลดใหม่
  const [todayIso] = useState(() => localIsoDate(new Date()))
  // เทียบกับวันทำการก่อนหน้า (จันทร์ → ศุกร์, ข้ามวันหยุด)
  const holidaySet = useMemo(() => new Set(publicHolidays.map(h => h.date)), [publicHolidays])
  const compareIso = useMemo(() => previousWorkingDay(todayIso, holidaySet), [todayIso, holidaySet])
  useEffect(() => {
    // โหลด Epic ก่อน แล้วดึงค่าเทียบเฉพาะ Epic ที่แสดงในหน้านี้
    epicDb.getAll()
      .then(async all => {
        const list = all.filter(isEpicTableEpic)
        const p = await epicDb.getPreviousProgress(compareIso, list.map(e => e.epicNo))
        setEpics(list); setPrev(p)
      })
      .catch(e => setError(e?.message ?? 'โหลดข้อมูล Epic ไม่สำเร็จ'))
      .finally(() => setLoading(false))
  }, [reloadKey, compareIso])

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
  // แกนนอนของกราฟ = QA ที่ Active ทั้งหมด แยกตาม Team (จับคู่กับ Test Owner ด้วยชื่อ-นามสกุล)
  const teamCharts = useMemo((): TeamChart[] => {
    const byOwner = new Map(rows.map(r => [r.owner, r]))
    const groups = new Map<string, Employee[]>()
    for (const emp of employees) {
      if (!emp.isActive) continue
      const t = teamLabel(emp.team)
      if (!groups.has(t)) groups.set(t, [])
      groups.get(t)!.push(emp)
    }
    return [...groups.entries()]
      .sort((a, b) => (a[0] === 'ไม่ระบุทีม' ? 1 : b[0] === 'ไม่ระบุทีม' ? -1 : a[0].localeCompare(b[0], undefined, { numeric: true })))
      .map(([team, list], i) => ({
        team,
        color: TEAM_COLORS[i % TEAM_COLORS.length],
        points: list
          .map(emp => {
            const full = `${emp.firstName} ${emp.lastName}`.trim()
            const r = byOwner.get(full)
            return { name: emp.nickname || shortName(full), full: emp.nickname ? `${full} (${emp.nickname})` : full, remaining: r?.remainingThisWeek ?? 0, epics: r?.weekEpics.length ?? 0 }
          })
          .sort((a, b) => b.remaining - a.remaining || a.name.localeCompare(b.name)),
      }))
  }, [employees, rows])
  const activeQa = teamCharts.reduce((n, c) => n + c.points.length, 0)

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
          สัปดาห์นี้ {fmt(mon)} – {fmt(fri)} · เทียบกับวันทำการก่อนหน้า {fmt(compareIso)} (ข้อมูล Sync {prevSyncDate ? fmt(prevSyncDate) : '— ยังไม่มีประวัติ'})
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <StatCard label="งานที่ Test Done เพิ่มจากเมื่อวาน (ทั้งทีม)" value={teamDelta > 0 ? `+${teamDelta}` : teamDelta}
          sub="Test Done = Wait for deploy" icon={<CheckCircle2 size={20} className="text-emerald-600" />} iconBg="bg-emerald-50 dark:bg-emerald-900/20" />
        <StatCard label="Epic ที่ต้องเทสสัปดาห์นี้" value={weekEpicCount}
          sub="ช่วง Test Date → UAT/Target คาบเกี่ยวสัปดาห์นี้" icon={<CalendarRange size={20} className="text-indigo-600" />} iconBg="bg-indigo-50 dark:bg-indigo-900/40" />
        <StatCard label="งานที่ยังต้องเทสสัปดาห์นี้" value={weekRemaining}
          sub="ไม่รวม Test Done และ Waiting Confirm" icon={<ListTodo size={20} className="text-sky-600" />} iconBg="bg-sky-50 dark:bg-sky-900/20" />
      </div>

      {activeQa > 0 && (
        <div className="bg-white dark:bg-slate-800 rounded-xl border border-gray-100 dark:border-slate-700 shadow-sm p-5">
          <div className="flex flex-wrap items-baseline justify-between gap-2 mb-3">
            <h3 className="text-sm font-semibold text-gray-800 dark:text-slate-100">งานที่ยังต้องเทสสัปดาห์นี้ รายคน (แยกตาม Team)</h3>
            <span className="text-xs text-gray-500 dark:text-slate-400">QA Active {activeQa} คน</span>
          </div>
          <TeamCharts charts={teamCharts} />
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
                <th className="text-right px-4 py-3 font-medium">Test Done วันนี้</th>
                <th className="text-right px-4 py-3 font-medium">เพิ่มจากเมื่อวาน</th>
                <th className="text-right px-5 py-3 font-medium">Test Done % (เมื่อวาน → วันนี้)</th>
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
                          <button type="button" onClick={ev => { ev.stopPropagation(); toggle(r.owner) }}
                            className="rounded p-0.5 text-gray-400 hover:bg-gray-100 dark:hover:bg-slate-700" title={isOpen ? 'ซ่อนรายการ Epic' : 'ดูรายการ Epic'}>
                            {isOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                          </button>
                          <button type="button" onClick={ev => { ev.stopPropagation(); goOwner(r.owner) }}
                            className="hover:underline hover:text-blue-600 dark:hover:text-blue-400 text-left" title="ดูใน Epic Table (กรอง Test Owner)">
                            {r.owner}
                          </button>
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
                                <th className="text-left font-medium py-1 w-[210px]">ช่วงเทส</th>
                                <th className="text-left font-medium py-1 w-[200px]">Target date</th>
                                <th className="text-right font-medium py-1 w-[110px]">ยังต้องเทส</th>
                                <th className="text-right font-medium py-1 w-[90px]">Done</th>
                                <th className="text-right font-medium py-1 w-[110px]">เพิ่มจากเมื่อวาน</th>
                              </tr>
                            </thead>
                            <tbody>
                              {[...r.epics]
                                // Target date น้อยสุดขึ้นก่อน, ไม่มี Target อยู่ท้าย
                                .sort((a, b) => (a.targetDate ?? '9999').localeCompare(b.targetDate ?? '9999') || a.epicNo - b.epicNo)
                                .map(e => {
                                  const w = testWindow(e)
                                  const thisWeek = isTestingThisWeek(e, todayIso)
                                  const c = teamCounts(e)
                                  const pc = teamPrevCounts(prev.get(e.epicNo))
                                  const cd = targetCountdown(e.targetDate, todayIso, holidaySet)
                                  const url = adoItemUrl(e.epicNo)
                                  return (
                                    <tr key={e.id} className="border-t border-gray-100 dark:border-slate-700/60">
                                      <td className="py-1.5 font-mono">
                                        {url ? <a href={url} target="_blank" rel="noopener noreferrer" onClick={ev => ev.stopPropagation()} className="text-blue-600 dark:text-blue-400 hover:underline">{e.epicNo}</a> : e.epicNo}
                                      </td>
                                      <td className="py-1.5 pr-3 text-gray-700 dark:text-slate-200">
                                        <button type="button" onClick={() => goEpic(e.epicNo)} title="ดูใน Project Progress"
                                          className="block truncate max-w-[380px] text-left hover:underline hover:text-blue-600 dark:hover:text-blue-400">{e.feature || '—'}</button>
                                      </td>
                                      <td className="py-1.5 whitespace-nowrap">
                                        {w ? `${fmt(w.start)} – ${fmt(w.end)}` : '—'}
                                        {thisWeek && <span className="ml-1.5 rounded bg-indigo-100 dark:bg-indigo-500/20 px-1.5 py-0.5 text-[10px] text-indigo-700 dark:text-indigo-300">สัปดาห์นี้</span>}
                                      </td>
                                      <td className="py-1.5 whitespace-nowrap tabular-nums">
                                        {e.targetDate ? fmt(e.targetDate.slice(0, 10)) : '—'}
                                        {cd?.status === 'overdue' && (
                                          <span className="ml-1.5 rounded bg-red-50 dark:bg-red-500/15 px-1.5 py-0.5 text-[10px] font-medium text-red-600 dark:text-red-400">
                                            {cd.workingDays > 0 ? `เลยมา ${cd.workingDays} วันทำการ` : 'เลยมาแล้ว'}
                                          </span>
                                        )}
                                      </td>
                                      <td className="py-1.5 text-right tabular-nums">{c ? remainingToTest(e) : '—'}</td>
                                      <td className="py-1.5 text-right tabular-nums">{c ? `${c.done} / ${c.total}` : '—'}</td>
                                      <td className="py-1.5 text-right tabular-nums"><Delta n={c ? c.done - (pc?.done ?? c.done) : 0} /></td>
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
