import { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import EpicInsightModal from './EpicInsightModal'
import { BarChart2, BarChart3, Loader2, AlertCircle, Search, ChevronDown, ChevronRight, RefreshCw, X } from 'lucide-react'
import { useApp } from '../../context/AppContext'
import { epicDb } from '../../lib/epicDb'
import { MultiSelect } from '../epic/EpicView'
import { useOnEpicsSynced } from '../../lib/syncEvents'
import { isEpicTableEpic, stripBuzzebees } from '../../utils/epicMapping'
import { localIsoDate } from '../../utils/epicDateTone'
import {
  epicStageCounts, stagePercents, hasPartialArchived, epicStagnation, groupByProject, targetCountdown,
  type ProgressSnapshot, type Stagnation, type TargetCountdown, type StagePercents, type StageCounts, type ProjectGroup,
} from '../../utils/projectProgress'
import { ADO_CONFIG_KEY, type AzureDevOpsConfig, type Epic } from '../../types/epic'

// ─── Stage definitions ────────────────────────────────────────────────────────

const STAGES: { key: keyof StagePercents; label: string; bar: string }[] = [
  { key: 'newPct',         label: 'New',             bar: 'bg-slate-400' },
  { key: 'devPct',         label: 'Develop',         bar: 'bg-indigo-500' },
  { key: 'testPct',        label: 'Testing',         bar: 'bg-sky-500' },
  { key: 'waitConfirmPct', label: 'Waiting Confirm', bar: 'bg-fuchsia-500' },
  { key: 'donePct',        label: 'Test Done',            bar: 'bg-emerald-500' },
]

const PARTIAL_ARCHIVED_TIP = 'มีบางงาน Deploy ไปแล้วให้ตรวจสอบอีกครั้ง'

function fmtDate(iso: string): string {
  const [y, m, d] = iso.split('-')
  return `${d}/${m}/${y}`
}

function stagnantTip(s: Stagnation): string {
  return `Progress ไม่ขยับ ${s.workingDays} วันทำการ (ตัวเลขเท่าเดิมตั้งแต่ ${fmtDate(s.sinceDate)})`
}

function adoItemUrl(epicNo: number): string | null {
  try {
    const cfg: AzureDevOpsConfig = JSON.parse(localStorage.getItem(ADO_CONFIG_KEY) ?? 'null')
    if (!cfg?.orgUrl || !cfg?.project) return null
    return `${cfg.orgUrl.replace(/\/$/, '')}/${encodeURIComponent(cfg.project)}/_workitems/edit/${epicNo}`
  } catch { return null }
}

// ─── Small pieces ─────────────────────────────────────────────────────────────

/** เปิด Epic Insight — ส่งผ่าน context เพื่อไม่ต้องร้อย prop ผ่านทุกชั้น */
const InsightCtx = createContext<(e: Epic) => void>(() => {})
function InsightButton({ e }: { e: Epic }) {
  const open = useContext(InsightCtx)
  return (
    <button type="button" onClick={ev => { ev.stopPropagation(); open(e) }} title="Epic Insight — งานอยู่ State ไหนนานเท่าไหร่"
      className="inline-flex shrink-0 items-center gap-0.5 rounded border border-indigo-200 dark:border-indigo-500/40 px-1 py-px text-[10px] font-medium text-indigo-600 dark:text-indigo-300 hover:bg-indigo-50 dark:hover:bg-indigo-500/15">
      <BarChart3 size={11} />Insight
    </button>
  )
}

function PartialArchivedMark({ count }: { count?: number }) {
  return (
    <span title={PARTIAL_ARCHIVED_TIP}
      className="inline-flex items-center gap-0.5 text-xs font-bold text-red-600 dark:text-red-400 cursor-help">
      !{count != null && <span className="font-medium">{count}</span>}
    </span>
  )
}

function StagnantMark({ tip, count }: { tip: string; count?: number }) {
  return (
    <span title={tip}
      className="inline-flex items-center gap-0.5 text-xs font-semibold text-yellow-500 dark:text-yellow-400 cursor-help">
      ⏸{count != null && <span className="font-medium">{count}</span>}
    </span>
  )
}

function StageBars({ pct }: { pct: StagePercents | null }) {
  return (
    <div className="grid gap-1">
      {STAGES.map(s => {
        const v = pct?.[s.key] ?? null
        return (
          <div key={s.key} className="grid grid-cols-[104px_minmax(0,1fr)_38px] items-center gap-2 text-[11px]">
            <span className="text-gray-500 dark:text-slate-400 truncate">{s.label}</span>
            <div className="h-1.5 rounded-full bg-gray-100 dark:bg-slate-700 overflow-hidden">
              {v != null && <div className={`h-full rounded-full ${s.bar}`} style={{ width: `${v}%` }} />}
            </div>
            <span className="text-right tabular-nums font-medium text-gray-700 dark:text-slate-200">{v == null ? '—' : `${v}%`}</span>
          </div>
        )
      })}
    </div>
  )
}

/** แถบเดียวแสดงสัดส่วนงานของ Epic แยกตาม Stage (ค้าง Dev = งานที่ยังอยู่ที่ Dev) */
const DIST: { key: keyof Omit<StageCounts, 'total'>; label: string; bar: string }[] = [
  { key: 'newCount',    label: 'New',             bar: 'bg-slate-400' },
  { key: 'dev',         label: 'ค้าง Develop',    bar: 'bg-indigo-500' },
  { key: 'test',        label: 'Testing',            bar: 'bg-sky-500' },
  { key: 'waitConfirm', label: 'Waiting Confirm', bar: 'bg-fuchsia-500' },
  { key: 'done',        label: 'Test Done',            bar: 'bg-emerald-500' },
]

function DistBar({ c }: { c: StageCounts | null }) {
  if (!c || c.total <= 0) return <div className="h-2 rounded-full bg-gray-100 dark:bg-slate-700" title="ยังไม่มีงาน" />
  const tip = DIST.map(d => `${d.label} ${c[d.key]}`).join(' · ')
  return (
    <div className="flex h-2 rounded-full overflow-hidden bg-gray-200 dark:bg-slate-600" title={tip}>
      {DIST.map(d => c[d.key] > 0 && (
        <span key={d.key} className={d.bar} style={{ width: `${(c[d.key] / c.total) * 100}%` }} />
      ))}
    </div>
  )
}

function EpicLink({ e }: { e: Epic }) {
  const url = adoItemUrl(e.epicNo)
  return url
    ? <a href={url} target="_blank" rel="noopener noreferrer" onClick={ev => ev.stopPropagation()} className="font-mono text-blue-600 dark:text-blue-400 hover:underline">{e.epicNo}</a>
    : <span className="font-mono text-blue-700 dark:text-blue-300">{e.epicNo}</span>
}

function EpicMarks({ e, st }: { e: Epic; st?: Stagnation }) {
  return (
    <>
      {hasPartialArchived(e) && <PartialArchivedMark />}
      {st && <StagnantMark tip={stagnantTip(st)} />}
    </>
  )
}

const SOON_WORKING_DAYS = 3

function TargetBadge({ e, cd, compact = false }: { e: Epic; cd?: TargetCountdown | null; compact?: boolean }) {
  if (!e.targetDate || !cd) return <span className="text-gray-400 dark:text-slate-500">—</span>
  const label = cd.status === 'today' ? 'วันนี้'
    : cd.status === 'overdue' ? (cd.workingDays > 0 ? `เลยมา ${cd.workingDays} วันทำการ` : 'เลยมาแล้ว')
    : cd.workingDays > 0 ? `อีก ${cd.workingDays} วันทำการ` : 'ถึงในวันหยุดนี้'
  const tone = cd.status === 'overdue'
    ? 'bg-red-50 text-red-600 dark:bg-red-500/15 dark:text-red-400'
    : cd.status === 'today' || cd.workingDays <= SOON_WORKING_DAYS
      ? 'bg-orange-50 text-orange-600 dark:bg-orange-500/15 dark:text-orange-400'
      : 'bg-gray-100 text-gray-500 dark:bg-slate-700 dark:text-slate-300'
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap" title={`Target date ${fmtDate(e.targetDate)}`}>
      {!compact && <span className="tabular-nums text-gray-600 dark:text-slate-300">{fmtDate(e.targetDate)}</span>}
      <span className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${tone}`}>{label}</span>
    </span>
  )
}

// ─── Type of Epic (Custom.TypeofEpic) ─────────────────────────────────────────
const TYPE_TONE: Record<string, string> = {
  'Product Internal':    'bg-violet-50 text-violet-700 dark:bg-violet-500/15 dark:text-violet-300',
  'Product Development': 'bg-indigo-50 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300',
  'CR':                  'bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300',
  'Internal Request':    'bg-teal-50 text-teal-700 dark:bg-teal-500/15 dark:text-teal-300',
  'Tech Improvement':    'bg-cyan-50 text-cyan-700 dark:bg-cyan-500/15 dark:text-cyan-300',
  'New Project':         'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300',
}

function TypeBadge({ type, className = '' }: { type: string; className?: string }) {
  if (!type) return null
  const tone = TYPE_TONE[type] ?? 'bg-gray-100 text-gray-600 dark:bg-slate-700 dark:text-slate-300'
  return <span title={`Type of Epic: ${type}`} className={`shrink-0 truncate rounded px-1.5 py-0.5 text-[10px] font-medium ${tone} ${className}`}>{type}</span>
}

/** มุมมองย่อ: 1 บรรทัด / Epic — คอลัมน์กว้างคงที่ เพื่อให้ทุกการ์ดเรียงตรงกัน */
const SUMMARY_COLS = 'grid-cols-[64px_minmax(0,1fr)_28px_118px_minmax(80px,26%)_64px]'

function EpicSummaryRow({ e, st, cd }: { e: Epic; st?: Stagnation; cd?: TargetCountdown | null }) {
  const c = epicStageCounts(e)
  const p = c ? stagePercents(c) : null
  return (
    <div className={`grid ${SUMMARY_COLS} items-center gap-2 py-1.5 text-xs`}>
      <EpicLink e={e} />
      <span className="flex min-w-0 items-center gap-1.5">
        <TypeBadge type={e.itemType} className="max-w-[96px]" />
        <span className="truncate text-gray-700 dark:text-slate-200" title={e.feature}>{e.feature || '—'}</span>
        <InsightButton e={e} />
      </span>
      <span className="flex items-center justify-end gap-1"><EpicMarks e={e} st={st} /></span>
      <span><TargetBadge e={e} cd={cd} compact /></span>
      <DistBar c={c} />
      <span className="text-right tabular-nums font-medium text-gray-700 dark:text-slate-200" title="Test Done %">{p ? `${p.donePct}%` : '—'}</span>
    </div>
  )
}

/** มุมมองละเอียด: แถบ % ทั้ง 5 Stage ของแต่ละ Epic */
function EpicDetail({ e, st, cd, focused = false }: { e: Epic; st?: Stagnation; cd?: TargetCountdown | null; focused?: boolean }) {
  const c = epicStageCounts(e)
  const p = c ? stagePercents(c) : null
  return (
    <div id={`pp-epic-${e.epicNo}`} className={`rounded-lg border p-3 grid gap-2 scroll-mt-24 transition-shadow ${focused
      ? 'border-indigo-400 dark:border-indigo-400 ring-2 ring-indigo-400/60 bg-indigo-50/60 dark:bg-indigo-500/10'
      : 'border-gray-100 dark:border-slate-700 bg-gray-50/60 dark:bg-slate-900/40'}`}>
      <div className="flex items-center gap-1.5 min-w-0 text-xs">
        <EpicLink e={e} />
        <TypeBadge type={e.itemType} />
        <span className="truncate font-medium text-gray-800 dark:text-slate-100" title={e.feature}>{e.feature || '—'}</span>
        <EpicMarks e={e} st={st} />
        <InsightButton e={e} />
        <span className="ml-auto shrink-0 text-gray-400 dark:text-slate-500">{c ? `${c.total} งาน` : 'ยังไม่ Sync'}</span>
      </div>
      <div className="flex items-center gap-2 text-[11px]">
        <span className="text-gray-400 dark:text-slate-500">Target date</span>
        <TargetBadge e={e} cd={cd} />
      </div>
      <StageBars pct={p} />
    </div>
  )
}

const PREVIEW_LIMIT = 5

function ProjectCard({ g, open, onToggle, stagnation, countdown, overdueCount, focusEpic }: {
  g: ProjectGroup; open: boolean; onToggle: () => void; stagnation: Map<number, Stagnation>
  countdown: Map<number, TargetCountdown | null>; overdueCount: number; focusEpic: number | null
}) {
  const preview = g.epics.slice(0, PREVIEW_LIMIT)
  const more = g.epics.length - preview.length
  return (
    <div className={`flex flex-col bg-white dark:bg-slate-800 border border-gray-200/70 dark:border-slate-700 rounded-xl shadow-sm overflow-hidden ${open ? 'xl:col-span-2' : ''}`}>
      {/* Header */}
      <button onClick={onToggle}
        className="w-full text-left px-4 py-3 flex items-center gap-3 border-b border-gray-100 dark:border-slate-700 hover:bg-gray-50 dark:hover:bg-slate-700/40 transition-colors">
        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-indigo-50 dark:bg-indigo-500/15 text-indigo-600 dark:text-indigo-300">
          {open ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
        </span>
        <div className="min-w-0 flex-1">
          <div className="font-semibold text-sm text-gray-900 dark:text-white truncate" title={g.project}>{stripBuzzebees(g.project) || g.project}</div>
          <div className="text-[11px] text-gray-500 dark:text-slate-400">{g.epics.length} Epic · {g.counts.total} งาน</div>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {overdueCount > 0 && (
            <span className="rounded-full bg-red-600 px-2 py-0.5 text-[11px] font-semibold text-white" title="Epic ที่เลย Target date แล้ว">
              เลย Target {overdueCount} Epic
            </span>
          )}
          {g.partialArchivedCount > 0 && (
            <span className="rounded-full bg-red-50 dark:bg-red-500/15 px-2 py-0.5"><PartialArchivedMark count={g.partialArchivedCount} /></span>
          )}
          {g.stagnantCount > 0 && (
            <span className="rounded-full bg-yellow-50 dark:bg-yellow-500/15 px-2 py-0.5">
              <StagnantMark tip={`${g.stagnantCount} Epic progress ไม่ขยับ ≥ 2 วันทำการ`} count={g.stagnantCount} />
            </span>
          )}
        </div>
      </button>

      {/* Body */}
      {open ? (
        <div className="p-4 grid gap-3 md:grid-cols-2 2xl:grid-cols-3">
          {g.epics.map(e => <EpicDetail key={e.id} e={e} st={stagnation.get(e.epicNo)} cd={countdown.get(e.epicNo)} focused={e.epicNo === focusEpic} />)}
        </div>
      ) : (
        <div className="flex-1 flex flex-col px-4 py-2">
          <div className={`grid ${SUMMARY_COLS} gap-2 pb-1 text-[10px] uppercase tracking-wide text-gray-400 dark:text-slate-500`}>
            <span>Epic</span><span /><span /><span>Target</span><span>สัดส่วนงาน</span><span className="text-right whitespace-nowrap">Test Done</span>
          </div>
          <div className="divide-y divide-gray-100 dark:divide-slate-700/60">
            {preview.map(e => <EpicSummaryRow key={e.id} e={e} st={stagnation.get(e.epicNo)} cd={countdown.get(e.epicNo)} />)}
          </div>
          {more > 0 && (
            <button onClick={onToggle} className="mt-auto pt-2 text-left text-[11px] font-medium text-indigo-600 dark:text-indigo-300 hover:underline">
              + อีก {more} Epic — ดูรายละเอียด
            </button>
          )}
        </div>
      )}
    </div>
  )
}

function Kpi({ label, value, tone, onDetail }: { label: string; value: number | string; tone?: string; onDetail?: () => void }) {
  return (
    <div className="rounded-xl border border-gray-200/70 dark:border-slate-700 bg-white dark:bg-slate-800 px-4 py-3 shadow-sm flex items-end justify-between gap-2">
      <div className="min-w-0">
        <div className="text-[11px] text-gray-500 dark:text-slate-400">{label}</div>
        <div className={`mt-0.5 text-2xl font-semibold tabular-nums ${tone ?? 'text-gray-900 dark:text-white'}`}>{value}</div>
      </div>
      {onDetail && (
        <button onClick={onDetail} disabled={value === 0}
          className="shrink-0 rounded-lg border border-gray-200 dark:border-slate-600 px-2.5 py-1 text-[11px] font-medium text-gray-600 dark:text-slate-300 hover:bg-gray-50 dark:hover:bg-slate-700 disabled:opacity-40 disabled:cursor-not-allowed">
          ดู Detail
        </button>
      )}
    </div>
  )
}

// ─── Detail popup (❗ / ⏸) ────────────────────────────────────────────────────

type DetailKind = 'partial' | 'stagnant'

function DetailModal({ kind, epics, stagnation, onClose }: {
  kind: DetailKind; epics: Epic[]; stagnation: Map<number, Stagnation>; onClose: () => void
}) {
  useEffect(() => {
    const onKey = (ev: KeyboardEvent) => { if (ev.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const matched = epics.filter(e => kind === 'partial' ? hasPartialArchived(e) : stagnation.has(e.epicNo))
  const groups = new Map<string, Epic[]>()
  for (const e of matched) {
    const k = e.project || '(ไม่มี Area Path)'
    if (!groups.has(k)) groups.set(k, [])
    groups.get(k)!.push(e)
  }
  const sorted = [...groups.entries()].sort((a, b) => a[0].localeCompare(b[0]))
  for (const [, list] of sorted) {
    list.sort(kind === 'stagnant'
      ? (a, b) => (stagnation.get(b.epicNo)!.workingDays - stagnation.get(a.epicNo)!.workingDays) || a.epicNo - b.epicNo
      : (a, b) => a.epicNo - b.epicNo)
  }
  const title = kind === 'partial'
    ? <><b className="text-red-600 dark:text-red-400">!</b> Epic ที่มีบางงาน Deploy แล้ว</>
    : <><span className="text-yellow-500 dark:text-yellow-400">⏸</span> Epic ที่ progress ไม่ขยับ ≥ 2 วันทำการ</>

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" onClick={onClose}>
      <div onClick={ev => ev.stopPropagation()} role="dialog" aria-modal="true"
        className="w-full max-w-6xl max-h-[85vh] flex flex-col rounded-xl border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-800 shadow-2xl">
        <div className="flex items-center gap-3 px-5 py-3 border-b border-gray-100 dark:border-slate-700">
          <h2 className="text-sm font-semibold text-gray-900 dark:text-white flex items-center gap-1.5">{title}</h2>
          <span className="text-xs text-gray-500 dark:text-slate-400">{matched.length} Epic · {sorted.length} Project</span>
          <button onClick={onClose} title="ปิด" className="ml-auto p-1.5 rounded-lg text-gray-400 hover:text-gray-700 hover:bg-gray-100 dark:hover:bg-slate-700 dark:hover:text-slate-200">
            <X size={16} />
          </button>
        </div>
        <div className="overflow-auto px-5 py-4 grid gap-5">
          {sorted.map(([project, list]) => (
            <section key={project} className="grid gap-2">
              <h3 className="text-xs font-semibold text-gray-800 dark:text-slate-100">
                {stripBuzzebees(project) || project} <span className="font-normal text-gray-400 dark:text-slate-500">· {list.length} Epic</span>
              </h3>
              <div className="overflow-x-auto rounded-lg border border-gray-100 dark:border-slate-700">
                <table className="w-full min-w-[900px] table-fixed text-xs">
                  <thead className="bg-gray-50 dark:bg-slate-900/50 text-gray-500 dark:text-slate-400">
                    <tr>
                      <th className="text-left font-medium px-3 py-2 w-[80px] align-bottom">Epic No</th>
                      <th className="text-left font-medium px-3 py-2 align-bottom">Epic</th>
                      <th className="text-right font-medium px-3 py-2 w-[56px] align-bottom">งาน</th>
                      {STAGES.map(st => <th key={st.key} className="text-right font-medium px-2 py-2 w-[84px] leading-tight align-bottom">{st.label}</th>)}
                      <th className="text-left font-medium px-3 py-2 w-[170px] align-bottom">{kind === 'partial' ? 'Deploy แล้ว' : 'ไม่ขยับ'}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {list.map(e => {
                      const c = epicStageCounts(e)
                      const p = c ? stagePercents(c) : null
                      const st = stagnation.get(e.epicNo)
                      return (
                        <tr key={e.id} className="border-t border-gray-100 dark:border-slate-700/60">
                          <td className="px-3 py-2"><EpicLink e={e} /></td>
                          <td className="px-3 py-2 text-gray-700 dark:text-slate-200"><span className="block truncate" title={e.feature}>{e.feature || '—'}</span></td>
                          <td className="px-3 py-2 text-right tabular-nums text-gray-600 dark:text-slate-300">{c ? c.total : '—'}</td>
                          {STAGES.map(s2 => <td key={s2.key} className="px-2 py-2 text-right tabular-nums text-gray-700 dark:text-slate-200">{p ? `${p[s2.key]}%` : '—'}</td>)}
                          <td className="px-3 py-2 whitespace-nowrap">
                            {kind === 'partial'
                              ? <span className="text-red-600 dark:text-red-400 font-medium">{e.archivedCount} / {e.itemsTotalWithArchived} งาน</span>
                              : st && <span className="text-yellow-600 dark:text-yellow-400 font-medium">{st.workingDays} วันทำการ <span className="font-normal text-gray-500 dark:text-slate-400">(ตั้งแต่ {fmtDate(st.sinceDate)})</span></span>}
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            </section>
          ))}
        </div>
      </div>
    </div>,
    document.body,
  )
}

// ─── Main ─────────────────────────────────────────────────────────────────────

export default function ProjectProgressBoard() {
  const { publicHolidays, progressFocusEpic, setProgressFocusEpic } = useApp()
  // มาจากการกด Epic ในหน้า Team Dashboard → กางการ์ด Project + ไฮไลต์ Epic
  const [focusEpic, setFocusEpic] = useState<number | null>(() => progressFocusEpic)
  const initialFocus = useRef(progressFocusEpic)
  useEffect(() => { if (progressFocusEpic != null) setProgressFocusEpic(null) }, [progressFocusEpic, setProgressFocusEpic])
  const holidaySet = useMemo(() => new Set<string>(publicHolidays.map(h => h.date)), [publicHolidays])
  const [allEpics, setEpics] = useState<Epic[]>([])
  const [history, setHistory] = useState<ProgressSnapshot[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [search, setSearch] = useState('')
  const [filterPms, setFilterPms] = useState<string[]>([])
  const [filterTypes, setFilterTypes] = useState<string[]>([])
  const [targetFrom, setTargetFrom] = useState('')
  const [targetTo, setTargetTo] = useState('')
  const [open, setOpen] = useState<Set<string>>(new Set())
  const [detail, setDetail] = useState<DetailKind | null>(null)
  const [insightEpic, setInsightEpic] = useState<Epic | null>(null)
  const [historyLoading, setHistoryLoading] = useState(false)

  // reloadKey เพิ่มเมื่อกดปุ่มโหลดใหม่ → effect โหลดข้อมูลรอบใหม่
  const [reloadKey, setReloadKey] = useState(0)
  useEffect(() => {
    let cancelled = false
    // แสดงการ์ดทันทีที่ได้ Epic แล้วค่อยโหลดประวัติ (ใช้แค่เครื่องหมาย ⏸ ไม่ขยับ) ตามมาทีหลัง
    epicDb.getAll()
      .then(all => {
        if (cancelled) return
        const list = all.filter(isEpicTableEpic)
        setEpics(list); setError(null)
        setHistoryLoading(true)
        epicDb.getProgressHistory(list.map(e => e.epicNo))
          .catch(() => [] as ProgressSnapshot[])
          .then(hist => { if (!cancelled) { setHistory(hist); setHistoryLoading(false) } })
        if (initialFocus.current != null) {
          const fe = list.find(x => x.epicNo === initialFocus.current)
          initialFocus.current = null
          if (fe) setOpen(prev => new Set(prev).add(fe.project || '(ไม่มี Area Path)'))
        }
      })
      .catch((err: unknown) => { if (!cancelled) setError(err instanceof Error ? err.message : 'ไม่สามารถโหลดข้อมูลได้') })
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [reloadKey])
  const load = () => { setLoading(true); setReloadKey(k => k + 1) }

  // เลื่อนไปที่ Epic ที่เลือกจาก Team Dashboard แล้วเลิกไฮไลต์หลัง 4 วินาที
  useEffect(() => {
    if (focusEpic == null || loading) return
    if (!document.getElementById(`pp-epic-${focusEpic}`)) return
    // รอ layout ของการ์ดที่เพิ่งกางให้นิ่งก่อนค่อยเลื่อน
    const s = setTimeout(() => document.getElementById(`pp-epic-${focusEpic}`)?.scrollIntoView({ block: 'center' }), 300)
    const t = setTimeout(() => setFocusEpic(null), 5000)
    return () => { clearTimeout(s); clearTimeout(t) }
  }, [focusEpic, loading, open])
  useOnEpicsSynced(load)

  const stagnationAll = useMemo(() => {
    const byEpic = new Map<number, ProgressSnapshot[]>()
    for (const h of history) {
      if (!byEpic.has(h.epicNo)) byEpic.set(h.epicNo, [])
      byEpic.get(h.epicNo)!.push(h)
    }
    const todayIso = localIsoDate(new Date())
    const out = new Map<number, Stagnation>()
    for (const e of allEpics) {
      const s = epicStagnation(byEpic.get(e.epicNo) ?? [], todayIso, holidaySet)
      if (s) out.set(e.epicNo, s)
    }
    return out
  }, [allEpics, history, holidaySet])

  // PM filter ('' = Epic ที่ยังไม่มี PM) — KPI / การ์ด / Popup คำนวณจากชุดที่กรองแล้ว
  const pmOptions = useMemo(
    () => [...new Set(allEpics.map(e => e.pmName).filter(Boolean))].sort((a, b) => a.localeCompare(b)),
    [allEpics],
  )
  const typeOptions = useMemo(
    () => [...new Set(allEpics.map(e => e.itemType).filter(Boolean))].sort((a, b) => a.localeCompare(b)),
    [allEpics],
  )
  // กรองระดับ Epic: PM / Type of Epic / Target date จาก–ถึง ('' = ไม่มีค่า)
  // ใส่ช่วง Target date แล้ว Epic ที่ไม่มี Target date จะไม่แสดง
  const epics = useMemo(() => allEpics.filter(e => {
    if (filterPms.length && !filterPms.includes(e.pmName ?? '')) return false
    if (filterTypes.length && !filterTypes.includes(e.itemType ?? '')) return false
    if (targetFrom || targetTo) {
      const t = e.targetDate?.slice(0, 10)
      if (!t) return false
      if (targetFrom && t < targetFrom) return false
      if (targetTo && t > targetTo) return false
    }
    return true
  }), [allEpics, filterPms, filterTypes, targetFrom, targetTo])
  const hasFilter = filterPms.length > 0 || filterTypes.length > 0 || !!targetFrom || !!targetTo
  const stagnation = useMemo(
    () => new Map([...stagnationAll].filter(([no]) => epics.some(e => e.epicNo === no))),
    [stagnationAll, epics],
  )

  // Target date countdown (วันทำการ) ต่อ Epic
  const [todayIso] = useState(() => localIsoDate(new Date()))
  const countdown = useMemo(
    () => new Map(allEpics.map(e => [e.epicNo, targetCountdown(e.targetDate, todayIso, holidaySet)])),
    [allEpics, todayIso, holidaySet],
  )

  // Project ที่มี Epic เลย Target ขึ้นก่อน (เลยนานสุดก่อน) / ในการ์ด Epic ที่เลย Target ขึ้นก่อน
  const groups = useMemo(() => {
    const isOverdue = (e: Epic) => countdown.get(e.epicNo)?.status === 'overdue'
    const od = (e: Epic) => (isOverdue(e) ? countdown.get(e.epicNo)!.workingDays : -1)
    return groupByProject(epics, new Set(stagnation.keys()))
      .map(g => ({
        ...g,
        epics: [...g.epics].sort((a, b) => (Number(isOverdue(b)) - Number(isOverdue(a))) || (od(b) - od(a)) || a.epicNo - b.epicNo),
        overdueCount: g.epics.filter(isOverdue).length,
        maxOverdue: Math.max(-1, ...g.epics.map(od)),
      }))
      .sort((a, b) => (Number(b.overdueCount > 0) - Number(a.overdueCount > 0)) || (b.maxOverdue - a.maxOverdue) || a.project.localeCompare(b.project))
  }, [epics, stagnation, countdown])
  const filtered = useMemo(() => {
    const q = search.toLowerCase().trim()
    return q ? groups.filter(g => g.project.toLowerCase().includes(q)) : groups
  }, [groups, search])

  const toggle = (k: string) => setOpen(s => { const n = new Set(s); if (n.has(k)) n.delete(k); else n.add(k); return n })

  return (
    <InsightCtx.Provider value={setInsightEpic}>
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-gray-500 dark:text-slate-400">
          {DIST.map(d => <span key={d.key} className="inline-flex items-center gap-1.5"><i className={`inline-block w-2.5 h-2.5 rounded-sm ${d.bar}`} />{d.label}</span>)}
          <span className="inline-flex items-center gap-1"><b className="text-red-600 dark:text-red-400">!</b> {PARTIAL_ARCHIVED_TIP}</span>
          <span className="inline-flex items-center gap-1"><b className="text-yellow-500 dark:text-yellow-400">⏸</b> ไม่ขยับ ≥ 2 วันทำการ{historyLoading && <Loader2 size={11} className="animate-spin text-slate-400" aria-label="กำลังโหลดประวัติ" />}</span>
        </div>
        <div className="flex items-center gap-2">
          <div className="relative w-60">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 dark:text-slate-500" />
            <input
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="ค้นหา Project..."
              className="w-full pl-8 pr-3 py-2 border border-gray-200 dark:border-slate-600 rounded-lg text-sm outline-none focus:border-indigo-400 bg-white dark:bg-slate-800 text-gray-700 dark:text-slate-200 dark:placeholder-slate-500"
            />
          </div>
          <button onClick={load} disabled={loading} title="โหลดข้อมูลใหม่"
            className="p-2 rounded-lg border border-gray-200 dark:border-slate-600 bg-white dark:bg-slate-800 text-gray-500 dark:text-slate-400 hover:bg-gray-50 dark:hover:bg-slate-700 disabled:opacity-50">
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-2">
        <MultiSelect value={filterPms} options={['', ...pmOptions]} placeholder="ทุก PM" onChange={setFilterPms} minWidth={180} />
        <MultiSelect value={filterTypes} options={['', ...typeOptions]} placeholder="ทุก Type of Epic" onChange={setFilterTypes} minWidth={180} />
        <div className="flex items-center gap-1.5 text-sm">
          <span className="text-xs text-gray-500 dark:text-slate-400">Target date</span>
          <input type="date" value={targetFrom} max={targetTo || undefined} onChange={e => setTargetFrom(e.target.value)} aria-label="Target date จาก"
            className="px-2 py-1.5 rounded-lg border border-gray-200 dark:border-slate-600 bg-white dark:bg-slate-800 text-gray-700 dark:text-slate-200 text-sm [color-scheme:light] dark:[color-scheme:dark]" />
          <span className="text-gray-400">–</span>
          <input type="date" value={targetTo} min={targetFrom || undefined} onChange={e => setTargetTo(e.target.value)} aria-label="Target date ถึง"
            className="px-2 py-1.5 rounded-lg border border-gray-200 dark:border-slate-600 bg-white dark:bg-slate-800 text-gray-700 dark:text-slate-200 text-sm [color-scheme:light] dark:[color-scheme:dark]" />
        </div>
        {hasFilter && (
          <button onClick={() => { setFilterPms([]); setFilterTypes([]); setTargetFrom(''); setTargetTo('') }}
            className="flex items-center gap-1 text-xs text-gray-500 hover:text-gray-700 dark:text-slate-400 dark:hover:text-slate-200">
            <X size={12} /> ล้าง Filter
          </button>
        )}
      </div>

      {/* KPI */}
      {!loading && !error && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <Kpi label="Project" value={groups.length} />
          <Kpi label="Epic" value={epics.length} />
          <Kpi label="Epic ที่มีบางงาน Deploy แล้ว (!)" value={groups.reduce((n, g) => n + g.partialArchivedCount, 0)} tone="text-red-600 dark:text-red-400" onDetail={() => setDetail('partial')} />
          <Kpi label="Epic ที่ progress ไม่ขยับ (⏸)" value={stagnation.size} tone="text-yellow-500 dark:text-yellow-400" onDetail={() => setDetail('stagnant')} />
        </div>
      )}

      {loading && (
        <div className="flex items-center justify-center py-24 gap-3 text-gray-400 dark:text-slate-500">
          <Loader2 size={22} className="animate-spin text-indigo-500" />
          <span className="text-sm">กำลังโหลด...</span>
        </div>
      )}

      {!loading && error && (
        <div className="flex items-start gap-2 p-4 bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-lg text-red-700 dark:text-red-300 text-sm">
          <AlertCircle size={16} className="shrink-0 mt-0.5" />
          {error}
        </div>
      )}

      {!loading && !error && (
        filtered.length === 0 ? (
          <div className="text-center py-20 text-gray-400 dark:text-slate-500">
            <BarChart2 size={36} className="mx-auto mb-3 opacity-30" />
            <p className="text-sm">{search ? 'ไม่พบ Project ที่ค้นหา' : 'ยังไม่มี Project'}</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-4 items-stretch">
            {filtered.map(g => (
              <ProjectCard key={g.project} g={g} open={open.has(g.project)} onToggle={() => toggle(g.project)} stagnation={stagnation} countdown={countdown} overdueCount={g.overdueCount} focusEpic={focusEpic} />
            ))}
          </div>
        )
      )}
      {detail && <DetailModal kind={detail} epics={epics} stagnation={stagnation} onClose={() => setDetail(null)} />}
      {insightEpic && <EpicInsightModal epic={insightEpic} onClose={() => setInsightEpic(null)} />}
    </div>
    </InsightCtx.Provider>
  )
}
