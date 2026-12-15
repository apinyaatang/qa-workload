// Epic Insight — ประวัติ State ของ User Story / Bug
// ตาราง epic_item_state_history: 1 แถว = งาน 1 ใบอยู่ใน State หนึ่ง [start_date, end_date)
// ⚠ ตรรกะ diff ซ้ำอยู่ใน scripts/sync-ado.mjs (diffStateHistory) — แก้ต้องแก้ทั้งสองที่
import { workingDaysBetween } from './projectProgress'

export const STATE_HISTORY_RETENTION_DAYS = 183   // ~6 เดือน

/**
 * Epic ที่จบแล้ว — Sync ไม่ต้องดึงใบงานอีก (ยกเว้นกด ↻ รายแถว)
 * State = Deployed / Go-live Commercial หรือใบงานทุกใบเป็น Archieved (จากผล Sync ครั้งล่าสุด)
 * ⚠ ซ้ำใน scripts/sync-ado.mjs (isEpicFinished)
 */
export const FINISHED_EPIC_STATES = new Set(['Deployed', 'Go-live Commercial'])
export function isEpicFinished(state: string | null | undefined, archived: number | null | undefined, totalWithArchived: number | null | undefined): boolean {
  if (state && FINISHED_EPIC_STATES.has(state)) return true
  return (archived ?? 0) > 0 && archived === totalWithArchived
}

export interface StateRow {
  id?: number
  item_id: number
  epic_no: number
  item_type: string | null
  title: string | null
  state: string
  start_date: string
  end_date: string | null
  recorded_at?: string
}

export interface CurrentItem {
  itemId: number
  epicNo: number
  state: string
  since: string | null   // StateChangeDate (วันที่ไทย)
  type: string | null
  title: string | null
}

/**
 * เทียบงานปัจจุบันกับช่วงที่ยังเปิดอยู่ (end_date = null)
 * @param scopeEpics Epic ที่ Sync รอบนี้ — งานที่หายไปจาก Epic เหล่านี้จะถูกปิดช่วง
 */
export function diffStateHistory(
  current: CurrentItem[], open: StateRow[], scopeEpics: Set<number>, todayIso: string,
): { inserts: StateRow[]; closes: StateRow[] } {
  const openByItem = new Map<number, StateRow>()
  for (const r of open) openByItem.set(r.item_id, r)
  const inserts: StateRow[] = []
  const closes: StateRow[] = []
  const seen = new Set<number>()
  for (const c of current) {
    seen.add(c.itemId)
    const since = c.since && c.since <= todayIso ? c.since : todayIso
    const o = openByItem.get(c.itemId)
    if (o && o.state === c.state && o.epic_no === c.epicNo) continue
    if (o) {
      // State เปลี่ยน → ปิดช่วงเก่าที่วันเข้า State ใหม่ (ไม่ก่อนวันเริ่มช่วงเก่า)
      const end = o.state !== c.state && since >= o.start_date ? since : todayIso
      closes.push({ ...o, end_date: end })
    }
    inserts.push({
      item_id: c.itemId, epic_no: c.epicNo, item_type: c.type, title: c.title,
      state: c.state, start_date: since, end_date: null,
    })
  }
  for (const o of open) {
    if (seen.has(o.item_id) || !scopeEpics.has(o.epic_no)) continue
    closes.push({ ...o, end_date: todayIso })   // งานหายจาก Epic (ลบ / ย้าย / Retired)
  }
  return { inserts, closes }
}

// ─── Insight calculations ────────────────────────────────────────────────────

/** State ที่จบแล้ว — ไม่นับใน Aging / กราฟรายวัน */
export const TERMINAL_STATES = new Set(['Archieved', 'Closed', 'Close', 'Retired'])

export const STATE_ORDER = [
  'New', 'Ready', 'Development Reject', 'Development Doing', 'Development Done', 'BA Check Doing',
  'BA Check Done', 'Testing', 'Wait for test STG', 'Reject', 'Edit', 'Wait for deploy', 'Waiting confirm', 'Pending',
]
export const stateRank = (s: string) => { const i = STATE_ORDER.indexOf(s); return i < 0 ? STATE_ORDER.length : i }

function prevDay(iso: string): string {
  const d = new Date(iso + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() - 1)
  return d.toISOString().slice(0, 10)
}
export function addDaysIso(iso: string, n: number): string {
  const d = new Date(iso + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

/** วันทำการที่อยู่ใน State ณ วัน asOf — วันแรกที่เข้า State = วันที่ 1 (อย่างน้อย 1) */
export function daysInState(startIso: string, asOfIso: string, holidays: Set<string>): number {
  if (asOfIso < startIso) return 1
  return Math.max(1, workingDaysBetween(prevDay(startIso), asOfIso, holidays))
}

export interface AgingItem { itemId: number; title: string | null; type: string | null; since: string; days: number }
export interface AgingState { state: string; items: AgingItem[]; avg: number; max: number }
export interface AgingSummary {
  states: AgingState[]; total: number; avg: number; median: number; oldest: number; over5: number
}

export const ageBucket = (d: number) => (d <= 2 ? 0 : d <= 5 ? 1 : d <= 10 ? 2 : 3)
const avgOf = (a: number[]) => (a.length ? Math.round((a.reduce((s, x) => s + x, 0) / a.length) * 10) / 10 : 0)

export function agingByState(rows: StateRow[], todayIso: string, holidays: Set<string>): AgingSummary {
  const by = new Map<string, AgingItem[]>()
  for (const r of rows) {
    if (r.end_date != null || TERMINAL_STATES.has(r.state)) continue
    const it: AgingItem = { itemId: r.item_id, title: r.title, type: r.item_type, since: r.start_date, days: daysInState(r.start_date, todayIso, holidays) }
    if (!by.has(r.state)) by.set(r.state, [])
    by.get(r.state)!.push(it)
  }
  const states: AgingState[] = [...by.entries()]
    .sort((a, b) => stateRank(a[0]) - stateRank(b[0]) || a[0].localeCompare(b[0]))
    .map(([state, items]) => {
      items.sort((a, b) => b.days - a.days)
      const d = items.map(x => x.days)
      return { state, items, avg: avgOf(d), max: Math.max(...d) }
    })
  const all = states.flatMap(s => s.items.map(x => x.days)).sort((a, b) => a - b)
  return {
    states, total: all.length, avg: avgOf(all),
    median: all.length ? all[Math.floor(all.length / 2)] : 0,
    oldest: all.length ? all[all.length - 1] : 0,
    over5: all.filter(d => d > 5).length,
  }
}

export interface TrendDayItem { itemId: number; title: string | null; days: number }
export interface Trend { dates: string[]; states: string[]; counts: number[][]; items: TrendDayItem[][][] }

/**
 * จำนวนงานในแต่ละ State ณ สิ้นวัน ตั้งแต่ fromIso ถึง toIso
 * งานอยู่ใน State วัน d เมื่อ start_date <= d และ (end_date ว่าง หรือ end_date > d)
 */
export function trendByDay(rows: StateRow[], fromIso: string, toIso: string, holidays: Set<string>): Trend {
  const dates: string[] = []
  for (let d = fromIso, g = 0; d <= toIso && g < 400; d = addDaysIso(d, 1), g++) dates.push(d)
  const live = rows.filter(r => !TERMINAL_STATES.has(r.state))
  const states = [...new Set(live.map(r => r.state))].sort((a, b) => stateRank(a) - stateRank(b) || a.localeCompare(b))
  const si = new Map(states.map((s, i) => [s, i]))
  const counts = states.map(() => dates.map(() => 0))
  const items: TrendDayItem[][][] = states.map(() => dates.map(() => []))
  for (const r of live) {
    const s = si.get(r.state)!
    dates.forEach((d, k) => {
      if (r.start_date <= d && (r.end_date == null || r.end_date > d)) {
        counts[s][k]++
        items[s][k].push({ itemId: r.item_id, title: r.title, days: daysInState(r.start_date, d, holidays) })
      }
    })
  }
  return { dates, states, counts, items }
}
