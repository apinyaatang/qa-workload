import { describe, it, expect } from 'vitest'
import {
  stagePercents, epicStagnation, targetCountdown, countsFromStates, workingDaysBetween, previousWorkingDay, hasPartialArchived, bkkDate,
  type ProgressSnapshot, type StageCounts,
} from './projectProgress'
import type { Epic } from '../types/epic'

const counts = (o: Partial<StageCounts>): StageCounts => ({ total: 10, newCount: 0, dev: 0, test: 0, waitConfirm: 0, done: 0, ...o })

describe('stagePercents', () => {
  it('แบ่ง 5 Stage ตามสัดส่วน', () => {
    expect(stagePercents(counts({ newCount: 1, dev: 2, test: 4, waitConfirm: 1, done: 2 }))).toEqual({
      newPct: 10, devPct: 70, testPct: 40, waitConfirmPct: 10, donePct: 20,
    })
  })
  it('ไม่มีงานค้าง New/Dev → Dev 100%', () => {
    expect(stagePercents(counts({ test: 5, done: 5 }))?.devPct).toBe(100)
  })
  it('มีงาน New ค้าง → Dev ไม่ถึง 100%', () => {
    expect(stagePercents(counts({ newCount: 2, test: 8 }))?.devPct).toBe(80)
  })
  it('Total Scope = 0 → ทุกกลุ่ม 0%', () => {
    expect(stagePercents(counts({ total: 0 }))).toEqual({ newPct: 0, devPct: 0, testPct: 0, waitConfirmPct: 0, donePct: 0 })
  })
})

describe('hasPartialArchived', () => {
  const e = (a: number | null, all: number | null) => ({ archivedCount: a, itemsTotalWithArchived: all }) as Epic
  it('บางงาน Archieved → true', () => expect(hasPartialArchived(e(2, 10))).toBe(true))
  it('ทั้งหมด Archieved → false', () => expect(hasPartialArchived(e(10, 10))).toBe(false))
  it('ไม่มี Archieved → false', () => expect(hasPartialArchived(e(0, 10))).toBe(false))
  it('ยังไม่ Sync → false', () => expect(hasPartialArchived(e(null, null))).toBe(false))
})

describe('workingDaysBetween', () => {
  it('ไม่นับเสาร์-อาทิตย์', () => {
    // ศุกร์ 27 พ.ย. → จันทร์ 30 พ.ย. = 1 วันทำการ
    expect(workingDaysBetween('2026-11-27', '2026-11-30', new Set())).toBe(1)
  })
  it('ไม่นับวันหยุด', () => {
    expect(workingDaysBetween('2026-11-23', '2026-11-26', new Set(['2026-11-25']))).toBe(2)
  })
})

describe('epicStagnation', () => {
  // sync เวลา 00:07 ไทย = 17:07Z ของวันก่อน
  const snap = (bkk: string, o: Partial<ProgressSnapshot> = {}): ProgressSnapshot => ({
    epicNo: 1, syncedAt: new Date(Date.parse(bkk + 'T00:07:00+07:00')).toISOString(),
    itemsTotal: 10, newCount: 0, devCount: 3, baCount: 2, qaCount: 2, waitConfirmCount: 1, waitDeployCount: 2, stateCounts: null, ...o,
  })
  const H = new Set<string>()

  it('แปลงเวลา sync เป็นวันที่ไทย', () => {
    expect(bkkDate(snap('2026-11-24').syncedAt)).toBe('2026-11-24')
  })
  it('เท่าเดิม 2 วันทำการ → ไม่ขยับ', () => {
    // เปลี่ยนล่าสุดจันทร์ 23 → อังคาร, พุธ เท่าเดิม
    const h = [snap('2026-11-20', { devCount: 4 }), snap('2026-11-23'), snap('2026-11-24'), snap('2026-11-25')]
    expect(epicStagnation(h, '2026-11-25', H)).toEqual({ sinceDate: '2026-11-23', workingDays: 2 })
  })
  it('เท่าเดิมแค่ 1 วันทำการ → ยังไม่ติด', () => {
    const h = [snap('2026-11-23', { devCount: 4 }), snap('2026-11-24'), snap('2026-11-25')]
    expect(epicStagnation(h, '2026-11-25', H)).toBeNull()
  })
  it('ข้ามเสาร์-อาทิตย์ (ศุกร์ → จันทร์ = 1 วันทำการ)', () => {
    const h = [snap('2026-11-26', { devCount: 4 }), snap('2026-11-27'), snap('2026-11-28'), snap('2026-11-29'), snap('2026-11-30')]
    expect(epicStagnation(h, '2026-11-30', H)).toBeNull()
  })
  it('Done 100% → ไม่ติด', () => {
    const d = { devCount: 0, baCount: 0, qaCount: 0, waitConfirmCount: 0, waitDeployCount: 10 }
    const h = [snap('2026-11-20', d), snap('2026-11-25', d)]
    expect(epicStagnation(h, '2026-11-25', H)).toBeNull()
  })
  it('ประวัติเก่าที่ยังไม่มี new_count ไม่ทำให้ถือว่าเปลี่ยน', () => {
    const h = [snap('2026-11-20', { devCount: 4 }), snap('2026-11-23', { newCount: null }), snap('2026-11-25', { newCount: 0 })]
    expect(epicStagnation(h, '2026-11-25', H)?.sinceDate).toBe('2026-11-23')
  })
})

describe('targetCountdown', () => {
  const H = new Set<string>()
  it('ยังไม่ถึง — นับวันทำการ', () => expect(targetCountdown('2026-12-04', '2026-11-30', H)).toEqual({ status: 'future', workingDays: 4 }))
  it('วันนี้', () => expect(targetCountdown('2026-11-30', '2026-11-30', H)).toEqual({ status: 'today', workingDays: 0 }))
  it('เลยมา — ศุกร์ → จันทร์ = 1 วันทำการ', () => expect(targetCountdown('2026-11-27', '2026-11-30', H)).toEqual({ status: 'overdue', workingDays: 1 }))
  it('ไม่นับวันหยุด', () => expect(targetCountdown('2026-12-07', '2026-11-30', new Set(['2026-12-01']))).toEqual({ status: 'future', workingDays: 4 }))
  it('ไม่มี Target', () => expect(targetCountdown(null, '2026-11-30', H)).toBeNull())
})

describe('countsFromStates (Work Progress Calculation)', () => {
  const states = {
    'New': 1, 'Ready': 1, 'Development Doing': 1, 'Edit': 0, 'Reject': 1,
    'Development Done': 1, 'BA Check Doing': 1, 'BA Check Done': 1, 'Testing': 1, 'Wait for test STG': 1,
    'Waiting confirm': 1, 'Development Reject': 1, 'Wait for deploy': 2, 'Done': 1,
    'Pending': 5, 'Closed': 5, 'Retired': 5, 'Archieved': 5,
  }
  const c = countsFromStates(states)
  it('ตัด Pending / Closed / Retired / Archieved ออกจาก Total Scope', () => expect(c.total).toBe(14))
  it('จัดกลุ่มตาม State', () => {
    expect(c).toEqual({ total: 14, newCount: 1, dev: 3, test: 5, waitConfirm: 2, done: 2 })
  })
  it('Develop = งานที่ Dev เสร็จแล้ว (ไม่ใช่ New / Development Incomplete)', () => {
    expect(stagePercents(c)?.devPct).toBe(Math.round((14 - 1 - 3) / 14 * 100))
  })
  it('Development Reject อยู่ Waiting Confirm ไม่ใช่ Develop ค้าง', () => {
    expect(countsFromStates({ 'Development Reject': 2 })).toMatchObject({ waitConfirm: 2, dev: 0 })
  })
})

describe('previousWorkingDay', () => {
  const none = new Set<string>()
  it('จันทร์ → ศุกร์', () => expect(previousWorkingDay('2026-12-14', none)).toBe('2026-12-11'))
  it('อังคาร → จันทร์', () => expect(previousWorkingDay('2026-12-15', none)).toBe('2026-12-14'))
  it('ข้ามวันหยุด', () => expect(previousWorkingDay('2026-12-16', new Set(['2026-12-15']))).toBe('2026-12-14'))
  it('จันทร์ที่ศุกร์เป็นวันหยุด → พฤหัส', () => expect(previousWorkingDay('2026-12-14', new Set(['2026-12-11']))).toBe('2026-12-10'))
  it('วันอาทิตย์ → ศุกร์', () => expect(previousWorkingDay('2026-12-13', none)).toBe('2026-12-11'))
})
