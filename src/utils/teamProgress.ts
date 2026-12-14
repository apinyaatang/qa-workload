// Team Dashboard — Progress รายคน (Test Owner) จาก Epic ที่ Sync มาจาก ADO
//   1) Done ที่เพิ่มขึ้นเทียบเมื่อวาน (ค่าจาก Sync ล่าสุดก่อนวันนี้)
//   2) Workload สัปดาห์นี้: Epic ที่ช่วงเทส (Test Date → UAT/Target) คาบเกี่ยวจันทร์–ศุกร์
//      และงานที่ยังต้องเทส = ทั้งหมด − Done − Waiting confirm
import type { Epic } from '../types/epic'
import { epicStageCounts, countsFromStates, type StageCounts } from './projectProgress'

/** Team Dashboard: งานที่ Archieved (Deploy แล้ว) นับเป็น Test Done และอยู่ใน Total ด้วย */
function withArchived(c: StageCounts, archived: number): StageCounts {
  return { ...c, total: c.total + archived, done: c.done + archived }
}
export function teamCounts(e: Epic): StageCounts | null {
  const c = epicStageCounts(e)
  if (!c) return null
  const archived = e.stateCounts ? Number(e.stateCounts['Archieved'] ?? 0) : (e.archivedCount ?? 0)
  return withArchived(c, archived)
}
export function teamPrevCounts(p: PrevCounts | undefined): { done: number; total: number } | null {
  if (!p) return null
  if (p.stateCounts) {
    const c = withArchived(countsFromStates(p.stateCounts), Number(p.stateCounts['Archieved'] ?? 0))
    return { done: c.done, total: c.total }
  }
  if (p.waitDeployCount == null || p.itemsTotal == null) return null
  return { done: p.waitDeployCount, total: p.itemsTotal }
}

export interface PrevCounts {
  itemsTotal: number | null
  waitDeployCount: number | null
  stateCounts?: Record<string, number> | null
}

export interface OwnerRow {
  owner: string
  epics: Epic[]            // Epic ทั้งหมดที่เป็น Test Owner
  weekEpics: Epic[]        // Epic ที่ต้องเทสสัปดาห์นี้
  remainingThisWeek: number
  doneToday: number
  doneYesterday: number
  doneDelta: number
  totalToday: number
  donePctToday: number | null
  donePctYesterday: number | null
}

/** จันทร์–ศุกร์ของสัปดาห์ทำงาน — เสาร์/อาทิตย์ นับเป็นสัปดาห์ถัดไป (สัปดาห์ที่กำลังจะเริ่ม) */
export function weekRange(todayIso: string): { mon: string; fri: string } {
  const d = new Date(todayIso + 'T00:00:00Z')
  const dow = d.getUTCDay() // 0 อาทิตย์, 6 เสาร์
  const toMon = dow === 0 ? 1 : dow === 6 ? 2 : 1 - dow
  const mon = new Date(d.getTime() + toMon * 86_400_000)
  const fri = new Date(mon.getTime() + 4 * 86_400_000)
  return { mon: mon.toISOString().slice(0, 10), fri: fri.toISOString().slice(0, 10) }
}

/** ช่วงเทสของ Epic: Test Date → UAT (ไม่มีใช้ Target) */
export function testWindow(e: Epic): { start: string; end: string } | null {
  const end = e.uatDate ?? e.targetDate ?? null
  const start = e.testDate ?? end
  if (!start || !end) return null
  return start <= end ? { start, end } : { start: end, end: start }
}

export function isTestingThisWeek(e: Epic, todayIso: string): boolean {
  const w = testWindow(e)
  if (!w) return false
  const { mon, fri } = weekRange(todayIso)
  return w.start <= fri && w.end >= mon
}

/** งานที่ยังต้องเทส = Total Scope − Test Done − Waiting Confirm */
export function remainingToTest(e: Epic): number {
  const c = epicStageCounts(e)
  if (!c) return 0
  return Math.max(0, c.total - c.done - c.waitConfirm)
}

const pct = (n: number, d: number) => (d > 0 ? Math.round((n / d) * 100) : null)

export function buildOwnerRows(epics: Epic[], prev: Map<number, PrevCounts>, todayIso: string): OwnerRow[] {
  const byOwner = new Map<string, Epic[]>()
  for (const e of epics) {
    const o = (e.testOwner ?? '').trim()
    if (!o || o === 'Unassigned') continue
    if (!byOwner.has(o)) byOwner.set(o, [])
    byOwner.get(o)!.push(e)
  }
  const rows: OwnerRow[] = []
  for (const [owner, list] of byOwner) {
    let doneToday = 0, doneYesterday = 0, totalToday = 0, totalYesterday = 0
    for (const e of list) {
      const c = teamCounts(e)
      if (!c) continue
      doneToday += c.done
      totalToday += c.total
      // Epic ที่ยังไม่มีประวัติก่อนวันนี้ (เพิ่งเข้ามา) ถือว่าไม่ขยับ — ไม่นับเป็นงานที่ Done เพิ่ม
      const pc = teamPrevCounts(prev.get(e.epicNo))
      doneYesterday += pc?.done ?? c.done
      totalYesterday += pc?.total ?? c.total
    }
    const weekEpics = list.filter(e => isTestingThisWeek(e, todayIso))
    rows.push({
      owner,
      epics: list,
      weekEpics,
      remainingThisWeek: weekEpics.reduce((n, e) => n + remainingToTest(e), 0),
      doneToday,
      doneYesterday,
      doneDelta: doneToday - doneYesterday,
      totalToday,
      donePctToday: pct(doneToday, totalToday),
      donePctYesterday: pct(doneYesterday, totalYesterday),
    })
  }
  return rows.sort((a, b) => b.remainingThisWeek - a.remainingThisWeek || a.owner.localeCompare(b.owner))
}
