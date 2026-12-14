// Epic Insight — Aging by state + จำนวนงานในแต่ละ State รายวัน (โหลดเมื่อกดปุ่ม Insight เท่านั้น)
import { useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { X, Loader2 } from 'lucide-react'
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts'
import { epicDb } from '../../lib/epicDb'
import { useApp } from '../../context/AppContext'
import { localIsoDate } from '../../utils/epicDateTone'
import { agingByState, trendByDay, ageBucket, addDaysIso, type StateRow, type TrendDayItem, type AgingState } from '../../utils/stateHistory'
import { adoItemUrl } from '../summary/summaryShared'
import type { Epic } from '../../types/epic'

const ADO_FALLBACK = 'https://dev.azure.com/buzzebees/Buzzebees/_workitems/edit/'
const itemUrl = (id: number) => adoItemUrl(id) ?? ADO_FALLBACK + id

// สีตามกลุ่ม: เทา = Pending/Waiting confirm, แดง = Development Reject, ฟ้า = Dev, ชมพู = Test, เขียว = Wait for deploy
const PHASE: Record<string, [string, string]> = {
  'New': ['#94a3b8', '4 3'],
  'Pending': ['#9aa0a8', ''], 'Waiting confirm': ['#6b7280', '7 4'],
  'Development Reject': ['#e5534b', ''],
  'Ready': ['#338ced', ''], 'Edit': ['#338ced', '7 4'], 'Reject': ['#338ced', '2 3'], 'Development Doing': ['#1d5fa8', ''],
  'Development Done': ['#e24d8b', ''], 'BA Check Doing': ['#e24d8b', '7 4'], 'BA Check Done': ['#e24d8b', '2 3'],
  'Testing': ['#a8327a', ''], 'Wait for test STG': ['#a8327a', '7 4'],
  'Wait for deploy': ['#0aac23', ''],
}
const stStyle = (s: string) => PHASE[s] ?? ['#8a9099', '2 3']

const AGE_BG = ['bg-indigo-200 text-indigo-900', 'bg-indigo-400 text-white', 'bg-indigo-600 text-white', 'bg-indigo-900 text-white']
const AGE_LABEL = ['1–2 วัน', '3–5 วัน', '6–10 วัน', 'เกิน 10 วัน']
const RANGES: [number, string][] = [[1, '1 วัน'], [3, '3 วัน'], [7, '7 วัน'], [14, '14 วัน'], [30, '1 เดือน'], [60, '2 เดือน'], [90, '3 เดือน'], [180, '6 เดือน']]

const MONTHS = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.']
const fmtD = (iso: string) => { const [, m, d] = iso.split('-'); return `${Number(d)} ${MONTHS[Number(m) - 1]}` }
const bkkDateOf = (ts: string) => new Date(Date.parse(ts) + 7 * 3_600_000).toISOString().slice(0, 10)

function Swatch({ state }: { state: string }) {
  const [c, d] = stStyle(state)
  return <svg width="22" height="8" aria-hidden className="shrink-0"><line x1="1" x2="21" y1="4" y2="4" stroke={c} strokeWidth="2.5" strokeDasharray={d || undefined} /></svg>
}

function ItemChip({ id, title, days, sub }: { id: number; title: string | null; days: number; sub?: string }) {
  return (
    <a href={itemUrl(id)} target="_blank" rel="noopener noreferrer" title={[title, sub].filter(Boolean).join('\n')}
      className={`rounded-full border px-2 py-0.5 font-mono text-[11px] hover:bg-gray-100 dark:hover:bg-slate-700 ${days > 5
        ? 'border-orange-400 text-orange-600 dark:text-orange-400' : 'border-gray-300 dark:border-slate-600 text-gray-700 dark:text-slate-200'}`}>
      #{id} · {days}d
    </a>
  )
}

function Kpi({ label, value, unit }: { label: string; value: number | string; unit?: string }) {
  return (
    <div className="rounded-lg border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2.5">
      <div className="text-[11px] text-gray-500 dark:text-slate-400">{label}</div>
      <div className="font-mono text-xl font-semibold text-gray-900 dark:text-white tabular-nums">
        {value}{unit && <small className="ml-1 text-xs font-normal text-gray-500 dark:text-slate-400">{unit}</small>}
      </div>
    </div>
  )
}

function AgingRow({ s, max }: { s: AgingState; max: number }) {
  const [open, setOpen] = useState(false)
  const cnt = [0, 0, 0, 0]
  s.items.forEach(x => cnt[ageBucket(x.days)]++)
  return (
    <div>
      <button type="button" onClick={() => setOpen(o => !o)} title={`เฉลี่ย ${s.avg} วันทำการ · นานสุด ${s.max} วันทำการ`}
        className="grid w-full grid-cols-[150px_1fr_36px_76px] items-center gap-2.5 rounded-md px-1 py-1 text-left hover:bg-gray-50 dark:hover:bg-slate-700/40">
        <span className="truncate text-xs font-semibold text-gray-800 dark:text-slate-100">{s.state}</span>
        <span className="block">
          <span className="flex h-5 overflow-hidden rounded bg-gray-100 dark:bg-slate-700" style={{ width: `${(s.items.length / max) * 100}%` }}>
            {cnt.map((v, i) => v > 0 && (
              <span key={i} className={`flex items-center justify-center font-mono text-[10.5px] ${AGE_BG[i]}`} style={{ width: `${(v / s.items.length) * 100}%` }} title={`${AGE_LABEL[i]}: ${v} งาน`}>{v}</span>
            ))}
          </span>
        </span>
        <span className="text-right font-mono text-xs text-gray-500 dark:text-slate-400">{s.items.length}</span>
        <span className="text-right font-mono text-[11px] text-gray-500 dark:text-slate-400">avg {s.avg}d</span>
      </button>
      {open && (
        <div className="flex flex-wrap gap-1.5 px-1 pb-3 pt-1">
          {s.items.map(x => <ItemChip key={x.itemId} id={x.itemId} title={x.title} days={x.days} sub={`อยู่ ${s.state} ตั้งแต่ ${fmtD(x.since)}`} />)}
        </div>
      )}
    </div>
  )
}

export default function EpicInsightModal({ epic, onClose }: { epic: Epic; onClose: () => void }) {
  const { publicHolidays } = useApp()
  const holidays = useMemo(() => new Set(publicHolidays.map(h => h.date)), [publicHolidays])
  const [rows, setRows] = useState<StateRow[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [range, setRange] = useState(7)
  const [hidden, setHidden] = useState<Set<string>>(new Set())
  const [pick, setPick] = useState<{ s: number; k: number } | null>(null)
  const [todayIso] = useState(() => localIsoDate(new Date()))

  useEffect(() => {
    const onKey = (ev: KeyboardEvent) => { if (ev.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  useEffect(() => {
    epicDb.getItemStateHistory(epic.epicNo).then(setRows).catch(e => setError(e?.message ?? 'โหลดข้อมูลไม่สำเร็จ'))
  }, [epic.epicNo])

  const aging = useMemo(() => (rows ? agingByState(rows, todayIso, holidays) : null), [rows, todayIso, holidays])
  // วันแรกที่เริ่มเก็บข้อมูล — กราฟรายวันแสดงตั้งแต่วันนั้น
  const trackStart = useMemo(() => {
    if (!rows?.length) return null
    let min = todayIso
    for (const r of rows) if (r.recorded_at) { const d = bkkDateOf(r.recorded_at); if (d < min) min = d }
    return min
  }, [rows, todayIso])
  const trend = useMemo(() => {
    if (!rows || !trackStart) return null
    const want = addDaysIso(todayIso, -(range - 1))
    return trendByDay(rows, want > trackStart ? want : trackStart, todayIso, holidays)
  }, [rows, trackStart, range, todayIso, holidays])

  const present = trend ? trend.states.map((_s, i) => (trend.counts[i].some(n => n > 0) ? i : -1)).filter(i => i >= 0) : []
  const visible = present.filter(i => !hidden.has(trend!.states[i]))
  const chartData = trend ? trend.dates.map((d, k) => {
    const o: Record<string, number | string> = { date: fmtD(d) }
    present.forEach(i => { o[trend.states[i]] = trend.counts[i][k] })
    return o
  }) : []
  const yMax = Math.max(4, ...visible.flatMap(i => trend!.counts[i]))
  const pickList: { state: string; date: string; items: TrendDayItem[] } | null =
    pick && trend && trend.states[pick.s] && trend.dates[pick.k]
      ? { state: trend.states[pick.s], date: trend.dates[pick.k], items: [...trend.items[pick.s][pick.k]].sort((a, b) => b.days - a.days) }
      : null
  const toggle = (s: string) => setHidden(h => { const n = new Set(h); if (n.has(s)) n.delete(s); else n.add(s); return n })

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" onClick={onClose}>
      <div onClick={ev => ev.stopPropagation()} role="dialog" aria-modal="true"
        className="w-full max-w-6xl max-h-[92vh] flex flex-col rounded-xl border border-gray-200 dark:border-slate-700 bg-gray-50 dark:bg-slate-900 shadow-2xl">
        <div className="flex items-center gap-3 px-5 py-3 border-b border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-t-xl">
          <div className="min-w-0">
            <div className="text-[11px] font-mono uppercase tracking-wider text-indigo-600 dark:text-indigo-300">Epic Insight · {epic.epicNo}</div>
            <h2 className="truncate text-sm font-semibold text-gray-900 dark:text-white" title={epic.feature}>{epic.feature || '—'}</h2>
          </div>
          <button onClick={onClose} title="ปิด" className="ml-auto p-1.5 rounded-lg text-gray-400 hover:text-gray-700 hover:bg-gray-100 dark:hover:bg-slate-700 dark:hover:text-slate-200">
            <X size={16} />
          </button>
        </div>

        <div className="overflow-auto px-5 py-4 grid gap-6">
          {error ? <div className="text-sm text-red-600 dark:text-red-400">{error}</div>
            : !rows ? <div className="flex items-center gap-2 text-sm text-gray-500 dark:text-slate-400"><Loader2 size={16} className="animate-spin" /> กำลังโหลด…</div>
            : !rows.length ? <div className="rounded-lg border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-6 text-center text-sm text-gray-500 dark:text-slate-400">
                ยังไม่มีประวัติ State ของ Epic นี้ — ระบบจะเริ่มเก็บหลัง Sync รอบถัดไป
              </div>
            : (<>
              {/* ── Aging by state ───────────────────────────── */}
              <section className="grid gap-3">
                <div>
                  <h3 className="text-base font-semibold text-gray-900 dark:text-white">Aging by state</h3>
                  <p className="text-xs text-gray-500 dark:text-slate-400">งานทั้งหมด {aging!.total} ใบ (User Story / Bug ที่ยังไม่จบ) แยกตาม State ปัจจุบัน ณ {fmtD(todayIso)} · นับเป็นวันทำการ</p>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
                  <Kpi label="งานใน Flow" value={aging!.total} />
                  <Kpi label="เฉลี่ยวันใน State" value={aging!.avg} unit="วัน" />
                  <Kpi label="Median วันใน State" value={aging!.median} unit="วัน" />
                  <Kpi label="นานสุดใน State" value={aging!.oldest} unit="วัน" />
                  <Kpi label="ค้างเกิน 5 วัน" value={aging!.over5} unit="งาน" />
                </div>
                <div className="rounded-lg border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-4 grid gap-1">
                  <div className="mb-2 flex flex-wrap gap-3 text-[11px] text-gray-500 dark:text-slate-400">
                    {AGE_LABEL.map((l, i) => <span key={l} className="inline-flex items-center gap-1.5"><i className={`inline-block h-2.5 w-2.5 rounded-sm ${AGE_BG[i]}`} />{l}</span>)}
                    <span>avg = เฉลี่ยวันทำการใน State</span>
                  </div>
                  {aging!.states.length === 0
                    ? <div className="text-xs text-gray-400">ไม่มีงานที่ยังไม่จบ</div>
                    : aging!.states.map(s => <AgingRow key={s.state} s={s} max={Math.max(1, ...aging!.states.map(x => x.items.length))} />)}
                </div>
                <p className="text-[11px] text-gray-400 dark:text-slate-500">นับจากวันที่งานเข้า State นั้นใน ADO (State Change Date) วันแรก = วันที่ 1 ไม่นับเสาร์-อาทิตย์และวันหยุด · กดที่ State เพื่อดูรายการงาน</p>
              </section>

              {/* ── Trend by day ─────────────────────────────── */}
              <section className="grid gap-3">
                <div>
                  <h3 className="text-base font-semibold text-gray-900 dark:text-white">User Stories in each state, by day</h3>
                  <p className="text-xs text-gray-500 dark:text-slate-400">
                    จำนวนงานในแต่ละ State ณ สิ้นวัน {trend && `${fmtD(trend.dates[0])} – ${fmtD(trend.dates[trend.dates.length - 1])} (${trend.dates.length} วัน`}
                    {trend && trend.dates.length < range ? ' — มีข้อมูลเท่านี้ เริ่มเก็บ ' + fmtD(trackStart!) : ''}{trend && ')'}
                  </p>
                </div>
                <div className="inline-flex w-fit flex-wrap overflow-hidden rounded-lg border border-gray-200 dark:border-slate-700">
                  {RANGES.map(([d, l]) => (
                    <button key={d} type="button" onClick={() => { setRange(d); setPick(null) }}
                      className={`px-3 py-1.5 text-xs border-r last:border-r-0 border-gray-200 dark:border-slate-700 ${range === d
                        ? 'bg-indigo-50 dark:bg-indigo-500/20 font-semibold text-gray-900 dark:text-white' : 'bg-white dark:bg-slate-800 text-gray-500 dark:text-slate-400 hover:text-gray-800 dark:hover:text-slate-200'}`}>{l}</button>
                  ))}
                </div>

                {trend && (
                  <div className="rounded-lg border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-4 grid gap-3">
                    <div className="flex flex-wrap gap-1.5">
                      {present.map(i => {
                        const s = trend.states[i], on = !hidden.has(s)
                        return (
                          <button key={s} type="button" onClick={() => toggle(s)} aria-pressed={on}
                            className={`inline-flex items-center gap-1.5 rounded-full border border-gray-200 dark:border-slate-600 px-2.5 py-0.5 text-[11.5px] ${on ? 'text-gray-800 dark:text-slate-100' : 'opacity-50 text-gray-400'}`}>
                            <Swatch state={s} />{s}
                          </button>
                        )
                      })}
                      {present.length > 1 && (
                        <button type="button" onClick={() => setHidden(hidden.size ? new Set() : new Set(present.map(i => trend.states[i])))}
                          className="rounded-full border border-dashed border-gray-300 dark:border-slate-600 px-2.5 py-0.5 text-[11.5px] text-gray-500 dark:text-slate-400">
                          {hidden.size ? 'แสดงทั้งหมด' : 'ซ่อนทั้งหมด'}
                        </button>
                      )}
                    </div>
                    <div className="h-72">
                      <ResponsiveContainer width="100%" height="100%">
                        <LineChart data={chartData} margin={{ top: 8, right: 16, left: -12, bottom: 0 }}>
                          <CartesianGrid stroke="#94a3b833" vertical={false} />
                          <XAxis dataKey="date" tick={{ fontSize: 10.5, fill: '#94a3b8' }} interval="preserveStartEnd" minTickGap={24} />
                          <YAxis allowDecimals={false} domain={[0, yMax]} tick={{ fontSize: 10.5, fill: '#94a3b8' }} />
                          <Tooltip
                            content={({ active, payload, label }) => {
                              if (!active || !payload?.length) return null
                              const list = [...payload].filter(p => Number(p.value) > 0).sort((a, b) => Number(b.value) - Number(a.value))
                              return (
                                <div className="rounded-md border border-gray-200 dark:border-slate-600 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-[11.5px] shadow-lg">
                                  <div className="mb-0.5 font-semibold text-gray-800 dark:text-slate-100">{label}</div>
                                  {list.length === 0 && <div className="text-gray-400">ไม่มีงานใน State ที่แสดง</div>}
                                  {list.map(p => (
                                    <div key={String(p.dataKey)} className="grid grid-cols-[22px_1fr_auto] items-center gap-2">
                                      <Swatch state={String(p.dataKey)} /><span className="text-gray-500 dark:text-slate-400">{String(p.dataKey)}</span>
                                      <span className="font-mono text-gray-800 dark:text-slate-100">{p.value}</span>
                                    </div>
                                  ))}
                                </div>
                              )
                            }} />
                          {visible.map(i => {
                            const s = trend.states[i], [c, d] = stStyle(s)
                            return <Line key={s} type="linear" dataKey={s} stroke={c} strokeWidth={2} strokeDasharray={d || undefined} dot={trend.dates.length <= 3} isAnimationActive={false} />
                          })}
                        </LineChart>
                      </ResponsiveContainer>
                    </div>
                  </div>
                )}

                {/* กราฟเล็กแยกทีละ State — สเกลเดียวกัน */}
                {trend && (
                  <div className="grid gap-3 grid-cols-[repeat(auto-fill,minmax(220px,1fr))]">
                    {present.map(i => {
                      const s = trend.states[i], [c] = stStyle(s)
                      const data = trend.dates.map((d, k) => ({ date: fmtD(d), n: trend.counts[i][k] }))
                      const top = Math.max(4, ...present.flatMap(j => trend.counts[j]))
                      return (
                        <div key={s} className="rounded-lg border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 pt-2 pb-1">
                          <div className="flex items-baseline justify-between gap-2">
                            <b className="truncate text-xs font-semibold text-gray-800 dark:text-slate-100" title={s}>{s}</b>
                            <span className="font-mono text-[11px] text-gray-500 dark:text-slate-400">{trend.counts[i][trend.dates.length - 1]} วันนี้</span>
                          </div>
                          <div className="h-24 cursor-pointer">
                            <ResponsiveContainer width="100%" height="100%">
                              <LineChart data={data} margin={{ top: 6, right: 6, left: -26, bottom: 0 }}
                                onClick={st => { const k = Number(st?.activeTooltipIndex); if (!isNaN(k)) setPick({ s: i, k }) }}>
                                <CartesianGrid stroke="#94a3b833" vertical={false} />
                                <XAxis dataKey="date" tick={{ fontSize: 9.5, fill: '#94a3b8' }} ticks={[data[0]?.date, data[data.length - 1]?.date]} />
                                <YAxis allowDecimals={false} domain={[0, top]} tick={{ fontSize: 9.5, fill: '#94a3b8' }} />
                                <Tooltip cursor={{ stroke: '#94a3b8', strokeDasharray: '2 2' }}
                                  content={({ active, payload, label }) => active && payload?.length
                                    ? <div className="rounded border border-gray-200 dark:border-slate-600 bg-white dark:bg-slate-800 px-2 py-0.5 font-mono text-[10.5px] text-gray-700 dark:text-slate-200">{label} · {payload[0].value} งาน</div>
                                    : null} />
                                <Line type="linear" dataKey="n" stroke={c} strokeWidth={2} dot={data.length <= 3} isAnimationActive={false} />
                              </LineChart>
                            </ResponsiveContainer>
                          </div>
                        </div>
                      )
                    })}
                  </div>
                )}

                {pickList && (
                  <div className="rounded-lg border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-3 grid gap-2">
                    <b className="text-xs text-gray-800 dark:text-slate-100">{pickList.state} วันที่ {fmtD(pickList.date)} · {pickList.items.length} งาน</b>
                    <div className="flex flex-wrap gap-1.5">
                      {pickList.items.length === 0 && <span className="text-xs text-gray-400">ไม่มีงานใน State นี้วันนั้น</span>}
                      {pickList.items.map(x => <ItemChip key={x.itemId} id={x.itemId} title={x.title} days={x.days} />)}
                    </div>
                  </div>
                )}
                <p className="text-[11px] text-gray-400 dark:text-slate-500">
                  ด้านบน: ทุก State ในกราฟเดียว สีตามกลุ่ม (เทา = Pending / Waiting confirm, แดง = Development Reject, ฟ้า = Dev, ชมพู = Test, เขียว = Wait for deploy) กดชื่อ State เพื่อซ่อน/แสดง ·
                  ด้านล่าง: กราฟแยกทีละ State สเกลเดียวกัน กดที่จุดเพื่อดูรายการงานของวันนั้น · ข้อมูลจาก Sync ทุกรอบ เก็บย้อนหลัง 6 เดือน
                </p>
              </section>
            </>)}
        </div>
      </div>
    </div>,
    document.body,
  )
}
