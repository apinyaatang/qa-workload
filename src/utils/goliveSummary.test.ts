import { describe, it, expect } from 'vitest'
import { buildMonthRows, filterEpics, countByType, monthLabel, NO_MONTH } from './goliveSummary'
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
