import { useEffect, useMemo, useState } from 'react'
import { BarChart2, Loader2, AlertCircle, Search, ChevronDown, ChevronRight, RefreshCw } from 'lucide-react'
import { useApp } from '../../context/AppContext'
import { epicDb } from '../../lib/epicDb'
import { isEpicTableEpic, stripBuzzebees } from '../../utils/epicMapping'
import { localIsoDate } from '../../utils/epicDateTone'
import {
  epicStageCounts, stagePercents, hasPartialArchived, epicStagnation, groupByProject,
  type ProgressSnapshot, type Stagnation, type StagePercents, type ProjectGroup,
} from '../../utils/projectProgress'
import { ADO_CONFIG_KEY, type AzureDevOpsConfig, type Epic } from '../../types/epic'

// ─── Stage definitions ────────────────────────────────────────────────────────

const STAGES: { key: keyof StagePercents; label: string; bar: string }[] = [
  { key: 'newPct',         label: 'New',             bar: 'bg-slate-400' },
  { key: 'devPct',         label: 'Dev',             bar: 'bg-indigo-500' },
  { key: 'testPct',        label: 'Test',            bar: 'bg-sky-500' },
  { key: 'waitConfirmPct', label: 'Waiting confirm', bar: 'bg-fuchsia-500' },
  { key: 'donePct',        label: 'Done',            bar: 'bg-emerald-500' },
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
    <div className="grid gap-1.5">
      {STAGES.map(s => {
        const v = pct?.[s.key] ?? null
        return (
          <div key={s.key} className="grid grid-cols-[108px_minmax(0,1fr)_40px] items-center gap-2 text-xs">
            <span className="text-gray-500 dark:text-slate-400 truncate">{s.label}</span>
            <div className="h-2 rounded-full bg-gray-100 dark:bg-slate-700 overflow-hidden">
              {v != null && <div className={`h-full rounded-full ${s.bar}`} style={{ width: `${v}%` }} />}
            </div>
            <span className="text-right tabular-nums font-medium text-gray-700 dark:text-slate-200">{v == null ? '—' : `${v}%`}</span>
          </div>
        )
      })}
    </div>
  )
}

function EpicRows({ epics, stagnation }: { epics: Epic[]; stagnation: Map<number, Stagnation> }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[720px] text-xs">
        <thead>
          <tr className="text-gray-400 dark:text-slate-500 border-b border-gray-100 dark:border-slate-700">
            <th className="text-left font-medium py-2 pr-2 w-[120px]">Epic No</th>
            <th className="text-left font-medium py-2 pr-2">Epic</th>
            <th className="text-right font-medium py-2 px-2 w-[60px]">งาน</th>
            {STAGES.map(s => <th key={s.key} className="text-right font-medium py-2 px-2 w-[88px] whitespace-nowrap">{s.label}</th>)}
          </tr>
        </thead>
        <tbody>
          {epics.map(e => {
            const c = epicStageCounts(e)
            const p = c ? stagePercents(c) : null
            const st = stagnation.get(e.epicNo)
            const url = adoItemUrl(e.epicNo)
            return (
              <tr key={e.id} className="border-b border-gray-50 dark:border-slate-700/60 last:border-0">
                <td className="py-2 pr-2 font-mono whitespace-nowrap">
                  {url
                    ? <a href={url} target="_blank" rel="noopener noreferrer" className="text-blue-600 dark:text-blue-400 hover:underline">{e.epicNo}</a>
                    : <span className="text-blue-700 dark:text-blue-300">{e.epicNo}</span>}
                  {hasPartialArchived(e) && <span className="ml-1.5"><PartialArchivedMark /></span>}
                  {st && <span className="ml-1.5"><StagnantMark tip={stagnantTip(st)} /></span>}
                </td>
                <td className="py-2 pr-2 text-gray-700 dark:text-slate-200">
                  <span className="block truncate max-w-[320px]" title={e.feature}>{e.feature || '—'}</span>
                </td>
                <td className="py-2 px-2 text-right tabular-nums text-gray-600 dark:text-slate-300">{c ? c.total : '—'}</td>
                {STAGES.map(s => (
                  <td key={s.key} className="py-2 px-2 text-right tabular-nums text-gray-700 dark:text-slate-200">
                    {p ? `${p[s.key]}%` : '—'}
                  </td>
                ))}
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

function ProjectCard({ g, open, onToggle, stagnation }: {
  g: ProjectGroup; open: boolean; onToggle: () => void; stagnation: Map<number, Stagnation>
}) {
  return (
    <div className="bg-white dark:bg-slate-800 border border-gray-100 dark:border-slate-700 rounded-xl shadow-sm">
      <button onClick={onToggle} className="w-full text-left p-4 grid gap-3 md:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)] md:items-center">
        <div className="flex items-start gap-2 min-w-0">
          {open
            ? <ChevronDown size={16} className="mt-0.5 shrink-0 text-gray-400" />
            : <ChevronRight size={16} className="mt-0.5 shrink-0 text-gray-400" />}
          <div className="min-w-0">
            <div className="font-semibold text-sm text-gray-900 dark:text-white truncate" title={g.project}>{stripBuzzebees(g.project) || g.project}</div>
            <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-gray-500 dark:text-slate-400">
              <span>{g.epics.length} Epic · {g.counts.total} งาน</span>
              {g.partialArchivedCount > 0 && <PartialArchivedMark count={g.partialArchivedCount} />}
              {g.stagnantCount > 0 && <StagnantMark tip={`${g.stagnantCount} Epic progress ไม่ขยับ ≥ 2 วันทำการ`} count={g.stagnantCount} />}
            </div>
          </div>
        </div>
        <StageBars pct={g.percents} />
      </button>
      {open && (
        <div className="px-4 pb-3 border-t border-gray-100 dark:border-slate-700">
          <EpicRows epics={g.epics} stagnation={stagnation} />
        </div>
      )}
    </div>
  )
}

// ─── Main ─────────────────────────────────────────────────────────────────────

export default function ProjectProgressBoard() {
  const { publicHolidays } = useApp()
  const holidaySet = useMemo(() => new Set<string>(publicHolidays.map((h: any) => h.date ?? h)), [publicHolidays])
  const [epics, setEpics] = useState<Epic[]>([])
  const [history, setHistory] = useState<ProgressSnapshot[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [search, setSearch] = useState('')
  const [open, setOpen] = useState<Set<string>>(new Set())

  async function load() {
    setLoading(true); setError(null)
    try {
      const [all, hist] = await Promise.all([epicDb.getAll(), epicDb.getProgressHistory().catch(() => [])])
      setEpics(all.filter(isEpicTableEpic))
      setHistory(hist)
    } catch (err: any) {
      setError(err.message ?? 'ไม่สามารถโหลดข้อมูลได้')
    } finally {
      setLoading(false)
    }
  }
  useEffect(() => { load() }, [])

  const stagnation = useMemo(() => {
    const byEpic = new Map<number, ProgressSnapshot[]>()
    for (const h of history) {
      if (!byEpic.has(h.epicNo)) byEpic.set(h.epicNo, [])
      byEpic.get(h.epicNo)!.push(h)
    }
    const todayIso = localIsoDate(new Date())
    const out = new Map<number, Stagnation>()
    for (const e of epics) {
      const s = epicStagnation(byEpic.get(e.epicNo) ?? [], todayIso, holidaySet)
      if (s) out.set(e.epicNo, s)
    }
    return out
  }, [epics, history, holidaySet])

  const groups = useMemo(() => groupByProject(epics, new Set(stagnation.keys())), [epics, stagnation])
  const filtered = useMemo(() => {
    const q = search.toLowerCase().trim()
    return q ? groups.filter(g => g.project.toLowerCase().includes(q)) : groups
  }, [groups, search])

  const toggle = (k: string) => setOpen(s => { const n = new Set(s); n.has(k) ? n.delete(k) : n.add(k); return n })

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-4 flex-wrap">
        <div>
          <h1 className="text-xl font-bold text-gray-900 dark:text-white flex items-center gap-2">
            <BarChart2 size={20} className="text-indigo-500" />
            Project Progress
          </h1>
          <p className="text-xs text-gray-500 dark:text-slate-400 mt-0.5">
            {loading ? '…' : `${groups.length} Project · ${epics.length} Epic`}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <div className="relative min-w-[220px]">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 dark:text-slate-500" />
            <input
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="ค้นหา Project..."
              className="w-full pl-8 pr-3 py-2 border border-gray-200 dark:border-slate-600 rounded-lg text-sm outline-none focus:border-indigo-400 bg-white dark:bg-slate-700 text-gray-700 dark:text-slate-200 dark:placeholder-slate-400"
            />
          </div>
          <button onClick={load} disabled={loading} title="โหลดข้อมูลใหม่"
            className="p-2 rounded-lg border border-gray-200 dark:border-slate-600 text-gray-500 dark:text-slate-400 hover:bg-gray-50 dark:hover:bg-slate-700 disabled:opacity-50">
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
          </button>
        </div>
      </div>

      <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-gray-500 dark:text-slate-400">
        <span><b className="text-red-600 dark:text-red-400">!</b> {PARTIAL_ARCHIVED_TIP}</span>
        <span><b className="text-yellow-500 dark:text-yellow-400">⏸</b> Progress ไม่ขยับ ≥ 2 วันทำการ (ไม่นับเสาร์-อาทิตย์และวันหยุด)</span>
      </div>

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
          <div className="grid gap-3">
            {filtered.map(g => (
              <ProjectCard key={g.project} g={g} open={open.has(g.project)} onToggle={() => toggle(g.project)} stagnation={stagnation} />
            ))}
          </div>
        )
      )}
    </div>
  )
}
