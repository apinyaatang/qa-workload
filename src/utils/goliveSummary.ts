// Summary Report — Epic ที่ Go-live รายเดือน (เงื่อนไขเดียวกับแท็บ Deployed) นับเดือนจาก Target date
import type { Epic } from '../types/epic'
import { epicStageCounts } from './projectProgress'
import { isDeployedTabEpic } from './epicMapping'

export const NO_MONTH = 'ไม่ระบุ'
export const NO_TYPE = '(ว่าง)'

export interface MonthRow {
  month: string                     // 'YYYY-MM' หรือ NO_MONTH
  total: number
  byType: Record<string, number>
  epics: Epic[]
}

export function epicMonth(e: Epic): string {
  return e.targetDate ? e.targetDate.slice(0, 7) : NO_MONTH
}

export function epicType(e: Epic): string {
  return (e.itemType ?? '').trim() || NO_TYPE
}

export interface SummaryFilter {
  types: string[]       // ว่าง = ทุก Type ('(ว่าง)' = Epic ที่ไม่มี Type)
  fromMonth: string     // 'YYYY-MM' หรือ '' (ใส่ช่วงเดือนแล้ว "ไม่ระบุเดือน" จะไม่แสดง)
  toMonth: string
}

export function filterEpics(epics: Epic[], f: SummaryFilter): Epic[] {
  return epics.filter(e => {
    if (f.types.length && !f.types.includes(epicType(e))) return false
    if (f.fromMonth || f.toMonth) {
      const m = epicMonth(e)
      if (m === NO_MONTH) return false
      if (f.fromMonth && m < f.fromMonth) return false
      if (f.toMonth && m > f.toMonth) return false
    }
    return true
  })
}

/** รวมรายเดือน เรียงเก่า → ใหม่ และ "ไม่ระบุ" อยู่ท้ายสุด */
export function buildMonthRows(epics: Epic[]): MonthRow[] {
  const map = new Map<string, MonthRow>()
  for (const e of epics) {
    const m = epicMonth(e)
    if (!map.has(m)) map.set(m, { month: m, total: 0, byType: {}, epics: [] })
    const r = map.get(m)!
    const t = epicType(e)
    r.total++
    r.byType[t] = (r.byType[t] ?? 0) + 1
    r.epics.push(e)
  }
  return [...map.values()].sort((a, b) =>
    a.month === NO_MONTH ? 1 : b.month === NO_MONTH ? -1 : a.month.localeCompare(b.month))
}

export function countByType(epics: Epic[]): Record<string, number> {
  const out: Record<string, number> = {}
  for (const e of epics) out[epicType(e)] = (out[epicType(e)] ?? 0) + 1
  return out
}

const TH_MONTHS = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.']

/** '2026-11' → 'พ.ย. 69' */
export function monthLabel(m: string): string {
  if (m === NO_MONTH) return 'ไม่ระบุ'
  const [y, mm] = m.split('-').map(Number)
  return `${TH_MONTHS[mm - 1]} ${String((y + 543) % 100).padStart(2, '0')}`
}

// ─── พร้อม Deploy ก่อนกำหนด ──────────────────────────────────────────────────

/**
 * Epic ที่ยังไม่ Go-live (ไม่อยู่ในแท็บ Deployed) + งานใน Total Scope อยู่ Wait for deploy ครบ 100%
 * + Target date ยังไม่ถึง (วันนี้นับว่ายังไม่ถึง) — ไม่นับ Epic ที่ไม่มีงาน / ไม่มี Target date
 */
export function isReadyBeforeTarget(e: Epic, todayIso: string): boolean {
  if (isDeployedTabEpic(e)) return false
  const t = e.targetDate?.slice(0, 10)
  if (!t || t < todayIso) return false
  const c = epicStageCounts(e)
  return !!c && c.total > 0 && c.done >= c.total
}
