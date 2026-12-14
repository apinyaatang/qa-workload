// คำนวณ Project Progress / Team Dashboard (Work Progress Calculation)
//   Total Scope     = User Story + Bug ยกเว้น Pending, Closed, Retired, Archieved
//   New             = New
//   Waiting Confirm = Waiting confirm, Development Reject
//   Testing         = Development Done, BA Check Doing, BA Check Done, Testing, Wait for test STG
//   Test Done       = Wait for deploy
//   Develop         = งานที่ Dev เสร็จแล้ว ÷ Total Scope
//                     (ไม่ใช่ New และไม่อยู่ที่ Ready / Development Doing / Edit / Reject = Development Incomplete)
//                     ไม่มีงานค้าง New / Dev เลย = 100%
//   Total Scope = 0 → ทุกกลุ่ม 0%
import type { Epic } from '../types/epic'

export const SCOPE_EXCLUDED = new Set(['Pending', 'Closed', 'Close', 'Retired', 'Archieved'])
const NEW_STATES = new Set(['New'])
const DEV_INCOMPLETE = new Set(['Ready', 'Development Doing', 'Edit', 'Reject'])
const WAIT_CONFIRM = new Set(['Waiting confirm', 'Development Reject'])
const TESTING = new Set(['Development Done', 'BA Check Doing', 'BA Check Done', 'Testing', 'Wait for test STG'])
const TEST_DONE = new Set(['Wait for deploy'])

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

/** จัดกลุ่มจากจำนวนงานแยกราย State (state_counts) ตามสูตรใหม่ */
export function countsFromStates(states: Record<string, number>): StageCounts {
  const c: StageCounts = { ...EMPTY_COUNTS }
  for (const [state, nRaw] of Object.entries(states)) {
    const n = Number(nRaw) || 0
    if (SCOPE_EXCLUDED.has(state)) continue
    c.total += n
    if (NEW_STATES.has(state)) c.newCount += n
    else if (DEV_INCOMPLETE.has(state)) c.dev += n
    else if (WAIT_CONFIRM.has(state)) c.waitConfirm += n
    else if (TESTING.has(state)) c.test += n
    else if (TEST_DONE.has(state)) c.done += n
  }
  return c
}

export function epicStageCounts(e: Epic): StageCounts | null {
  if (e.stateCounts) return countsFromStates(e.stateCounts)
  // ยังไม่มี state_counts (ก่อน Sync รอบแรกหลังเปลี่ยนสูตร) → ใช้ตัวเลขกลุ่มเดิมไปก่อน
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

/** Total Scope = 0 → ทุกกลุ่ม 0% */
export function stagePercents(c: StageCounts): StagePercents | null {
  if (c.total <= 0) return { newPct: 0, devPct: 0, testPct: 0, waitConfirmPct: 0, donePct: 0 }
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
  stateCounts: Record<string, number> | null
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

function snapshotCounts(s: ProgressSnapshot): StageCounts {
  if (s.stateCounts) return countsFromStates(s.stateCounts)
  return {
    total: s.itemsTotal ?? 0, newCount: s.newCount ?? 0, dev: s.devCount ?? 0,
    test: (s.baCount ?? 0) + (s.qaCount ?? 0), waitConfirm: s.waitConfirmCount ?? 0, done: s.waitDeployCount ?? 0,
  }
}

function sameStateCounts(a: Record<string, number>, b: Record<string, number>): boolean {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)])
  for (const k of keys) if (!SCOPE_EXCLUDED.has(k) && (a[k] ?? 0) !== (b[k] ?? 0)) return false
  return true
}

function sameCounts(a: ProgressSnapshot, b: ProgressSnapshot): boolean {
  // มีจำนวนราย State ทั้งคู่ → เทียบราย State (ละเอียดกว่า) / ไม่งั้นเทียบตัวเลขกลุ่มเดิม
  if (a.stateCounts && b.stateCounts) return sameStateCounts(a.stateCounts, b.stateCounts)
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

/** วันทำการก่อนหน้า todayIso — ข้ามเสาร์-อาทิตย์และวันหยุด (จันทร์ → ศุกร์) */
export function previousWorkingDay(todayIso: string, holidays: Set<string>): string {
  const d = new Date(todayIso + 'T00:00:00Z')
  for (let guard = 0; guard < 60; guard++) {
    d.setUTCDate(d.getUTCDate() - 1)
    const dow = d.getUTCDay()
    if (dow === 0 || dow === 6) continue
    const iso = d.toISOString().slice(0, 10)
    if (holidays.has(iso)) continue
    return iso
  }
  return d.toISOString().slice(0, 10)
}

/**
 * Progress ของ Epic ไม่ขยับมากี่วันทำการ — คืน null ถ้ายังไม่ถึงเกณฑ์ / ไม่มีงาน / Done 100% แล้ว
 * @param history แถวประวัติของ Epic นี้ (ลำดับใดก็ได้)
 */
export function epicStagnation(history: ProgressSnapshot[], todayIso: string, holidays: Set<string>): Stagnation | null {
  if (history.length === 0) return null
  const rows = [...history].sort((a, b) => Date.parse(b.syncedAt) - Date.parse(a.syncedAt))
  const latest = rows[0]
  const lc = snapshotCounts(latest)
  if (lc.total <= 0) return null
  if (lc.done >= lc.total) return null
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
