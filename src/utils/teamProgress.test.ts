import { describe, it, expect } from 'vitest'
import { weekRange, isTestingThisWeek, remainingToTest, buildOwnerRows, teamCounts } from './teamProgress'
import type { Epic } from '../types/epic'

const epic = (o: Partial<Epic>): Epic => ({
  epicNo: 1, testOwner: 'A', itemsTotal: 10, waitDeployCount: 0, waitConfirmCount: 0,
  testDate: null, uatDate: null, targetDate: null, ...o,
}) as Epic

describe('weekRange', () => {
  it('พุธ → จันทร์–ศุกร์สัปดาห์เดียวกัน', () => expect(weekRange('2026-11-25')).toEqual({ mon: '2026-11-23', fri: '2026-11-27' }))
  it('ศุกร์ → สัปดาห์เดียวกัน', () => expect(weekRange('2026-11-27')).toEqual({ mon: '2026-11-23', fri: '2026-11-27' }))
  it('เสาร์ → สัปดาห์ถัดไป', () => expect(weekRange('2026-11-28')).toEqual({ mon: '2026-11-30', fri: '2026-12-04' }))
  it('อาทิตย์ → สัปดาห์ถัดไป', () => expect(weekRange('2026-11-29')).toEqual({ mon: '2026-11-30', fri: '2026-12-04' }))
})

describe('isTestingThisWeek', () => {
  const T = '2026-11-25'
  it('ช่วงเทสคร่อมสัปดาห์', () => expect(isTestingThisWeek(epic({ testDate: '2026-11-20', uatDate: '2026-12-01' }), T)).toBe(true))
  it('จบก่อนสัปดาห์นี้', () => expect(isTestingThisWeek(epic({ testDate: '2026-11-10', uatDate: '2026-11-20' }), T)).toBe(false))
  it('เริ่มหลังสัปดาห์นี้', () => expect(isTestingThisWeek(epic({ testDate: '2026-11-30', uatDate: '2026-12-02' }), T)).toBe(false))
  it('ไม่มี UAT ใช้ Target', () => expect(isTestingThisWeek(epic({ testDate: '2026-11-24', targetDate: '2026-11-25' }), T)).toBe(true))
  it('ไม่มีวันที่เลย', () => expect(isTestingThisWeek(epic({}), T)).toBe(false))
})

describe('remainingToTest', () => {
  it('ทั้งหมด − Done − Waiting confirm', () => expect(remainingToTest(epic({ waitDeployCount: 3, waitConfirmCount: 2 }))).toBe(5))
})

describe('buildOwnerRows', () => {
  const T = '2026-11-25'
  it('รวมต่อ Test Owner และคิด Done เพิ่มจากเมื่อวาน', () => {
    const rows = buildOwnerRows(
      [
        epic({ epicNo: 1, waitDeployCount: 5, testDate: '2026-11-24', uatDate: '2026-11-26' }),
        epic({ epicNo: 2, waitDeployCount: 2 }),
        epic({ epicNo: 3, testOwner: 'Unassigned' }),
      ],
      new Map([[1, { itemsTotal: 10, waitDeployCount: 3 }]]),
      T,
    )
    expect(rows).toHaveLength(1)
    const r = rows[0]
    expect(r.doneToday).toBe(7)
    expect(r.doneYesterday).toBe(5) // Epic 2 ไม่มีประวัติ → ถือว่าเท่าเดิม
    expect(r.doneDelta).toBe(2)
    expect(r.donePctToday).toBe(35)
    expect(r.donePctYesterday).toBe(25)
    expect(r.weekEpics.map(e => e.epicNo)).toEqual([1])
    expect(r.remainingThisWeek).toBe(5)
  })
})

describe('Archieved นับเป็น Test Done (Team Dashboard)', () => {
  const today = epic({ stateCounts: { 'Wait for deploy': 2, 'Archieved': 4, Testing: 4 } })
  it('teamCounts รวม Archieved ใน done และ total', () => {
    const c = teamCounts(today)!
    expect(c.done).toBe(6); expect(c.total).toBe(10)
  })
  it('Wait for deploy → Archieved ไม่ทำให้ติดลบ', () => {
    const prev = new Map([[1, { itemsTotal: 10, waitDeployCount: 6, stateCounts: { 'Wait for deploy': 6, Testing: 4 } }]])
    const [r] = buildOwnerRows([today], prev, '2026-12-14')
    expect(r.doneDelta).toBe(0)
    expect(r.donePctToday).toBe(60); expect(r.donePctYesterday).toBe(60)
  })
})
