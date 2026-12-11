import { describe, it, expect } from 'vitest'
import { buildMonthRows, filterEpics, countByType, monthLabel, NO_MONTH, isReadyBeforeTarget } from './goliveSummary'
import type { Epic } from '../types/epic'

const epic = (no: number, targetDate: string | null, itemType: string): Epic => ({ epicNo: no, targetDate, itemType }) as Epic

const list = [
  epic(1, '2026-10-05', 'CR'),
  epic(2, '2026-10-20', 'Product Internal'),
  epic(3, '2026-11-01', 'CR'),
  epic(4, null, 'CR'),
  epic(5, '2026-09-30', ''),
]

describe('buildMonthRows', () => {
  const rows = buildMonthRows(list)
  it('เรียงเดือนเก่า → ใหม่ และ "ไม่ระบุ" ท้ายสุด', () => {
    expect(rows.map(r => r.month)).toEqual(['2026-09', '2026-10', '2026-11', NO_MONTH])
  })
  it('นับรวมและแยกตาม Type', () => {
    const oct = rows.find(r => r.month === '2026-10')!
    expect(oct.total).toBe(2)
    expect(oct.byType).toEqual({ CR: 1, 'Product Internal': 1 })
  })
  it('Epic ไม่มี Type → (ว่าง)', () => {
    expect(rows[0].byType).toEqual({ '(ว่าง)': 1 })
  })
})

describe('filterEpics', () => {
  it('กรอง Type', () => {
    expect(filterEpics(list, { types: ['CR'], fromMonth: '', toMonth: '' }).map(e => e.epicNo)).toEqual([1, 3, 4])
  })
  it('กรองช่วงเดือน — ไม่ระบุเดือนถูกตัดออก', () => {
    expect(filterEpics(list, { types: [], fromMonth: '2026-10', toMonth: '2026-10' }).map(e => e.epicNo)).toEqual([1, 2])
  })
})

describe('misc', () => {
  it('countByType', () => expect(countByType(list)).toEqual({ CR: 3, 'Product Internal': 1, '(ว่าง)': 1 }))
  it('monthLabel เป็น พ.ศ.', () => expect(monthLabel('2026-11')).toBe('พ.ย. 69'))
})

describe('isReadyBeforeTarget', () => {
  const T = '2026-12-11'
  const base = { state: 'Development', testerFlag: [] as string[], targetDate: '2026-12-20', stateCounts: { 'Wait for deploy': 5, 'Pending': 2, 'Archieved': 1 } }
  const mk = (o: Record<string, unknown>) => ({ ...base, ...o }) as unknown as Epic
  it('Test Done 100% และ Target ยังไม่ถึง → พร้อม', () => expect(isReadyBeforeTarget(mk({}), T)).toBe(true))
  it('Target วันนี้ยังนับว่าก่อนกำหนด', () => expect(isReadyBeforeTarget(mk({ targetDate: T }), T)).toBe(true))
  it('เลย Target แล้ว → ไม่นับ', () => expect(isReadyBeforeTarget(mk({ targetDate: '2026-12-10' }), T)).toBe(false))
  it('ยังมีงานค้าง → ไม่นับ', () => expect(isReadyBeforeTarget(mk({ stateCounts: { 'Wait for deploy': 5, 'Testing': 1 } }), T)).toBe(false))
  it('อยู่ในแท็บ Deployed แล้ว → ไม่นับ', () => expect(isReadyBeforeTarget(mk({ state: 'Go-live Commercial' }), T)).toBe(false))
  it('ไม่มีงาน → ไม่นับ', () => expect(isReadyBeforeTarget(mk({ stateCounts: { 'Pending': 3 } }), T)).toBe(false))
  it('ไม่มี Target date → ไม่นับ', () => expect(isReadyBeforeTarget(mk({ targetDate: null }), T)).toBe(false))
})
