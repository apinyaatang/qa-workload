import { describe, it, expect } from 'vitest'
import { isEpicFinished, diffStateHistory, agingByState, trendByDay, daysInState, type StateRow } from './stateHistory'

const none = new Set<string>()
const row = (o: Partial<StateRow>): StateRow => ({
  id: 1, item_id: 10, epic_no: 1, item_type: 'User Story', title: 'T', state: 'Ready', start_date: '2026-12-01', end_date: null, ...o,
})

describe('diffStateHistory', () => {
  const T = '2026-12-15'
  it('งานใหม่ → เปิดช่วงจาก StateChangeDate', () => {
    const r = diffStateHistory([{ itemId: 10, epicNo: 1, state: 'Ready', since: '2026-12-10', type: 'Bug', title: 'x' }], [], new Set([1]), T)
    expect(r.inserts).toHaveLength(1); expect(r.inserts[0].start_date).toBe('2026-12-10'); expect(r.closes).toHaveLength(0)
  })
  it('State เดิม → ไม่ทำอะไร', () => {
    const r = diffStateHistory([{ itemId: 10, epicNo: 1, state: 'Ready', since: '2026-12-01', type: null, title: null }], [row({})], new Set([1]), T)
    expect(r.inserts).toHaveLength(0); expect(r.closes).toHaveLength(0)
  })
  it('State เปลี่ยน → ปิดช่วงเก่าที่วันเข้า State ใหม่', () => {
    const r = diffStateHistory([{ itemId: 10, epicNo: 1, state: 'Testing', since: '2026-12-12', type: null, title: null }], [row({})], new Set([1]), T)
    expect(r.closes[0].end_date).toBe('2026-12-12'); expect(r.inserts[0].state).toBe('Testing')
  })
  it('งานหายจาก Epic ที่ Sync → ปิดช่วงวันนี้', () => {
    const r = diffStateHistory([], [row({})], new Set([1]), T)
    expect(r.closes[0].end_date).toBe(T)
  })
  it('Epic ที่ไม่ได้ Sync รอบนี้ → ไม่ปิด', () => {
    const r = diffStateHistory([], [row({ epic_no: 2 })], new Set([1]), T)
    expect(r.closes).toHaveLength(0)
  })
})

describe('daysInState (วันทำการ, วันแรก = 1)', () => {
  it('วันเดียวกัน = 1', () => expect(daysInState('2026-12-15', '2026-12-15', none)).toBe(1))
  it('ศุกร์ → จันทร์ = 2', () => expect(daysInState('2026-12-11', '2026-12-14', none)).toBe(2))
  it('ข้ามวันหยุด', () => expect(daysInState('2026-12-14', '2026-12-16', new Set(['2026-12-15']))).toBe(2))
})

describe('agingByState', () => {
  it('ไม่นับงานที่จบแล้ว / ช่วงที่ปิดแล้ว', () => {
    const a = agingByState([
      row({ item_id: 1, state: 'Ready', start_date: '2026-12-14' }),
      row({ item_id: 2, state: 'Ready', start_date: '2026-12-01' }),
      row({ item_id: 3, state: 'Archieved' }),
      row({ item_id: 4, state: 'Testing', end_date: '2026-12-10' }),
    ], '2026-12-15', none)
    expect(a.total).toBe(2); expect(a.states[0].state).toBe('Ready'); expect(a.oldest).toBe(11)
  })
})

describe('trendByDay', () => {
  it('นับ ณ สิ้นวัน: end_date วันนั้นไม่นับ', () => {
    const t = trendByDay([
      row({ item_id: 1, state: 'Ready', start_date: '2026-12-10', end_date: '2026-12-12' }),
      row({ item_id: 1, state: 'Testing', start_date: '2026-12-12' }),
    ], '2026-12-11', '2026-12-12', none)
    const r = t.states.indexOf('Ready'), s = t.states.indexOf('Testing')
    expect(t.counts[r]).toEqual([1, 0]); expect(t.counts[s]).toEqual([0, 1])
  })
})

describe('isEpicFinished', () => {
  it('Deployed', () => expect(isEpicFinished('Deployed', 0, 5)).toBe(true))
  it('Go-live Commercial', () => expect(isEpicFinished('Go-live Commercial', null, null)).toBe(true))
  it('Archieved ครบ 100%', () => expect(isEpicFinished('Active', 5, 5)).toBe(true))
  it('Archieved บางใบ', () => expect(isEpicFinished('Active', 3, 5)).toBe(false))
  it('ไม่มีใบงาน', () => expect(isEpicFinished('Active', 0, 0)).toBe(false))
})
