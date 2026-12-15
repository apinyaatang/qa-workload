/**
 * สร้างช่วง State (start_date..end_date) ของงาน 1 ใบ จากประวัติการเปลี่ยน State ใน ADO
 * ใช้กับ scripts/backfill-state-history.mjs — ความหมายตรงกับ src/utils/stateHistory.ts:
 * งานอยู่ใน State ช่วงวัน d เมื่อ start_date <= d < end_date (end_date = null คือยังอยู่)
 *
 * events: [{ at: ISO datetime (UTC), state }] — ลำดับไม่สำคัญ
 * sinceIso: วันเริ่มเก็บ (YYYY-MM-DD, เวลาไทย)
 * วันเดียวเปลี่ยนหลายครั้ง → ใช้ State สุดท้ายของวัน
 */
const BKK_OFFSET_MS = 7 * 3_600_000
export function toBkkDay(iso) {
  return new Date(Date.parse(iso) + BKK_OFFSET_MS).toISOString().slice(0, 10)
}

export function buildRanges(events, sinceIso) {
  const sorted = events.filter(e => e.at && e.state).slice().sort((a, b) => Date.parse(a.at) - Date.parse(b.at))
  if (sorted.length === 0) return []
  // State สุดท้ายของแต่ละวัน
  const byDay = new Map()
  for (const e of sorted) byDay.set(toBkkDay(e.at), e.state)
  const days = [...byDay.keys()].sort()

  let cur = null  // { state, start }
  const out = []
  for (const d of days) {
    const s = byDay.get(d)
    if (d < sinceIso) { cur = { state: s, start: sinceIso }; continue }
    if (!cur) { cur = { state: s, start: d }; continue }
    if (s === cur.state) continue
    if (cur.start < d) out.push({ state: cur.state, start_date: cur.start, end_date: d })
    cur = { state: s, start: d }
  }
  if (cur) out.push({ state: cur.state, start_date: cur.start, end_date: null })
  // รวมช่วงติดกันที่ State เดียวกัน (เกิดได้เมื่อช่วงกลางถูกตัดทิ้งเพราะยาว 0 วัน)
  const merged = []
  for (const r of out) {
    const last = merged[merged.length - 1]
    if (last && last.state === r.state && last.end_date === r.start_date) last.end_date = r.end_date
    else merged.push({ ...r })
  }
  return merged
}
