// คำนวณ Project Progress (หน้า "Project Progress") — จัดกลุ่ม Epic ตาม Area Path
// แล้วแบ่งงาน (User Story + Bug ไม่รวม Retired/Archieved) เป็น 5 Stage
//   New             = State New
//   Dev             = งานที่พ้น Dev แล้ว ÷ ทั้งหมด (ไม่ใช่ New และไม่อยู่ที่ Ready/Development Doing/Edit/Reject)
//                     ไม่มีงานค้างที่ New/Dev เลย = 100%
//   Test            = BA + Tester (dev ส่งแล้ว รอ BA check / ทดสอบ)
//   Waiting confirm = Pending, Waiting confirm
//   Done            = Wait for deploy (test pass)
import type { Epic } from '../types/epic'

export interface StageCounts {
  total: number
  newCount: number
  dev: number      // งานที่ค้างอยู่ที่ Dev
  test: number     // BA + QA
  waitConfirm: number
  done: number     // Wait for deploy
}

export interface StagePercents {
  newPct: number
  devPct: number
  testPct: number
  waitConfirmPct: number
  donePct: number
}

export const EMPTY_COUNTS: StageCounts = { total: 0, newCount: 0, dev: 0, test: 0, waitConfirm: 0, done: 0 }

export function epicStageCounts(e: Epic): StageCounts | null {
  if (e.itemsTotal == null) return null
  return {
    total: e.itemsTotal,
    newCount: e.newCount ?? 0,
    dev: e.devCount ?? 0,
    test: (e.baCount ?? 0) + (e.qaCount ?? 0),
    waitConfirm: e.waitConfirmCount ?? 0,
    done: e.waitDeployCount ?? 0,
  }
}

export function addCounts(a: StageCounts, b: StageCounts): StageCounts {
  return {
    total: a.total + b.total,
    newCount: a.newCount + b.newCount,
    dev: a.dev + b.dev,
    test: a.test + b.test,
    waitConfirm: a.waitConfirm + b.waitConfirm,
    done: a.done + b.done,
  }
}

/** null เมื่อไม่มีงานเลย (แสดงเป็น "—") */
export function stagePercents(c: StageCounts): StagePercents | null {
  if (c.total <= 0) return null
  const p = (n: number) => Math.round((n / c.total) * 100)
  const pending = c.newCount + c.dev
  return {
    newPct: p(c.newCount),
    devPct: pending === 0 ? 100 : p(Math.max(0, c.total - pending)),
    testPct: p(c.test),
    waitConfirmPct: p(c.waitConfirm),
    donePct: p(c.done),
  }
}

/** มีบางงาน Archieved (Deploy ไปแล้ว) แต่ยังมีงานอื่นที่ไม่ใช่ */
export function hasPartialArchived(e: Epic): boolean {
  const a = e.archivedCount ?? 0
  const all = e.itemsTotalWithArchived ?? 0
  return a > 0 && a < all
}

// ─── Progress ไม่ขยับ ──────────────────────────────────────────────────────────

/** แถวประวัติจาก epic_progress (1 แถว / Epic / Sync) */
export interface ProgressSnapshot {
  epicNo: number
  syncedAt: string        // ISO UTC
  itemsTotal: number | null
  newCount: number | null // ประวัติเก่าก่อนมีคอลัมน์นี้ = null → ข้ามการเทียบช่องนี้
  devCount: number | null
  baCount: number | null
  qaCount: number | null
  waitConfirmCount: number | null
  waitDeployCount: number | null
}

export interface Stagnation {
  /** วันที่ (เวลาไทย) ที่ตัวเลขเป็นค่านี้ครั้งแรก */
  sinceDate: string
  /** จำนวนวันทำการหลัง sinceDate จนถึงวันนี้ (ไม่นับเสาร์-อาทิตย์และวันหยุด) */
  workingDays: number
}

export const STAGNANT_MIN_WORKING_DAYS = 2

const BKK_OFFSET_MS = 7 * 3_600_000

export function bkkDate(iso: string): string {
  return new Date(Date.parse(iso) + BKK_OFFSET_MS).toISOString().slice(0, 10)
}

function sameCounts(a: ProgressSnapshot, b: ProgressSnapshot): boolean {
  const keys: (keyof ProgressSnapshot)[] = ['itemsTotal', 'devCount', 'baCount', 'qaCount', 'waitConfirmCount', 'waitDeployCount']
  if (keys.some(k => (a[k] ?? null) !== (b[k] ?? null))) return false
  if (a.newCount != null && b.newCount != null && a.newCount !== b.newCount) return false
  return true
}

/** วันทำการในช่วง (fromIso, toIso] — ไม่นับเสาร์-อาทิตย์และวันหยุด */
export function workingDaysBetween(fromIso: string, toIso: string, holidays: Set<string>): number {
  let n = 0
  const d = new Date(fromIso + 'T00:00:00Z')
  const end = new Date(toIso + 'T00:00:00Z').getTime()
  for (let guard = 0; guard < 400; guard++) {
    d.setUTCDate(d.getUTCDate() + 1)
    if (d.getTime() > end) break
    const dow = d.getUTCDay()
    if (dow === 0 || dow === 6) continue
    if (holidays.has(d.toISOString().slice(0, 10))) continue
    n++
  }
  return n
}

/**
 * Progress ของ Epic ไม่ขยับมากี่วันทำการ — คืน null ถ้ายังไม่ถึงเกณฑ์ / ไม่มีงาน / Done 100% แล้ว
 * @param history แถวประวัติของ Epic นี้ (ลำดับใดก็ได้)
 */
export function epicStagnation(history: ProgressSnapshot[], todayIso: string, holidays: Set<string>): Stagnation | null {
  if (history.length === 0) return null
  const rows = [...history].sort((a, b) => Date.parse(b.syncedAt) - Date.parse(a.syncedAt))
  const latest = rows[0]
  const total = latest.itemsTotal ?? 0
  if (total <= 0) return null
  if ((latest.waitDeployCount ?? 0) >= total) return null
  let since = latest
  for (let i = 1; i < rows.length; i++) {
    if (!sameCounts(rows[i], latest)) break
    since = rows[i]
  }
  const sinceDate = bkkDate(since.syncedAt)
  const workingDays = workingDaysBetween(sinceDate, todayIso, holidays)
  return workingDays >= STAGNANT_MIN_WORKING_DAYS ? { sinceDate, workingDays } : null
}

// ─── จัดกลุ่มตาม Project ──────────────────────────────────────────────────────

export interface ProjectGroup {
  project: string          // Area Path เต็ม
  epics: Epic[]
  counts: StageCounts
  percents: StagePercents | null
  partialArchivedCount: number
  stagnantCount: number
}

export function groupByProject(epics: Epic[], stagnantEpicNos: Set<number>): ProjectGroup[] {
  const map = new Map<string, Epic[]>()
  for (const e of epics) {
    const key = e.project || '(ไม่มี Area Path)'
    if (!map.has(key)) map.set(key, [])
    map.get(key)!.push(e)
  }
  return [...map.entries()]
    .map(([project, list]) => {
      const counts = list.reduce((acc, e) => {
        const c = epicStageCounts(e)
        return c ? addCounts(acc, c) : acc
      }, EMPTY_COUNTS)
      return {
        project,
        epics: [...list].sort((a, b) => a.epicNo - b.epicNo),
        counts,
        percents: stagePercents(counts),
        partialArchivedCount: list.filter(hasPartialArchived).length,
        stagnantCount: list.filter(e => stagnantEpicNos.has(e.epicNo)).length,
      }
    })
    .sort((a, b) => a.project.localeCompare(b.project))
}

// ─── Target date countdown ───────────────────────────────────────────────────

export interface TargetCountdown {
  status: 'future' | 'today' | 'overdue'
  /** จำนวนวันทำการถึง / เลย Target (ไม่นับเสาร์-อาทิตย์และวันหยุด) */
  workingDays: number
}

export function targetCountdown(targetIso: string | null | undefined, todayIso: string, holidays: Set<string>): TargetCountdown | null {
  if (!targetIso) return null
  const t = targetIso.slice(0, 10)
  if (t === todayIso) return { status: 'today', workingDays: 0 }
  if (t > todayIso) return { status: 'future', workingDays: workingDaysBetween(todayIso, t, holidays) }
  return { status: 'overdue', workingDays: workingDaysBetween(t, todayIso, holidays) }
}
