import { describe, it, expect } from 'vitest'
// @ts-expect-error — plain .mjs helper used by the backfill script
import { buildRanges, toBkkDay } from '../../scripts/lib/backfillRanges.mjs'

const S = '2026-12-01'
describe('buildRanges (backfill state history)', () => {
  it('แปลงเวลา UTC เป็นวันไทย', () => expect(toBkkDay('2026-11-30T17:30:00Z')).toBe('2026-12-01'))
  it('State ก่อนวันเริ่ม → เริ่มที่วันเริ่ม', () => {
    expect(buildRanges([{ at: '2026-10-01T03:00:00Z', state: 'Ready' }], S))
      .toEqual([{ state: 'Ready', start_date: S, end_date: null }])
  })
  it('เปลี่ยน State หลังวันเริ่ม', () => {
    expect(buildRanges([
      { at: '2026-10-01T03:00:00Z', state: 'Ready' },
      { at: '2026-12-05T03:00:00Z', state: 'Testing' },
      { at: '2026-12-09T03:00:00Z', state: 'Wait for deploy' },
    ], S)).toEqual([
      { state: 'Ready', start_date: S, end_date: '2026-12-05' },
      { state: 'Testing', start_date: '2026-12-05', end_date: '2026-12-09' },
      { state: 'Wait for deploy', start_date: '2026-12-09', end_date: null },
    ])
  })
  it('งานสร้างหลังวันเริ่ม → เริ่มวันที่สร้าง', () => {
    expect(buildRanges([{ at: '2026-12-10T02:00:00Z', state: 'New' }], S))
      .toEqual([{ state: 'New', start_date: '2026-12-10', end_date: null }])
  })
  it('วันเดียวเปลี่ยนหลายครั้ง → ใช้ State สุดท้ายของวัน', () => {
    expect(buildRanges([
      { at: '2026-11-20T03:00:00Z', state: 'Ready' },
      { at: '2026-12-03T02:00:00Z', state: 'Development Doing' },
      { at: '2026-12-03T09:00:00Z', state: 'Development Done' },
    ], S)).toEqual([
      { state: 'Ready', start_date: S, end_date: '2026-12-03' },
      { state: 'Development Done', start_date: '2026-12-03', end_date: null },
    ])
  })
  it('เปลี่ยนในวันเริ่ม → ไม่มีช่วงยาว 0 วัน', () => {
    expect(buildRanges([
      { at: '2026-11-20T03:00:00Z', state: 'Ready' },
      { at: '2026-12-01T03:00:00Z', state: 'Testing' },
    ], S)).toEqual([{ state: 'Testing', start_date: S, end_date: null }])
  })
  it('กลับไป State เดิม', () => {
    expect(buildRanges([
      { at: '2026-11-20T03:00:00Z', state: 'Testing' },
      { at: '2026-12-04T03:00:00Z', state: 'Edit' },
      { at: '2026-12-06T03:00:00Z', state: 'Testing' },
    ], S)).toEqual([
      { state: 'Testing', start_date: S, end_date: '2026-12-04' },
      { state: 'Edit', start_date: '2026-12-04', end_date: '2026-12-06' },
      { state: 'Testing', start_date: '2026-12-06', end_date: null },
    ])
  })
  it('ไม่มีประวัติ → ว่าง', () => expect(buildRanges([], S)).toEqual([]))
})
