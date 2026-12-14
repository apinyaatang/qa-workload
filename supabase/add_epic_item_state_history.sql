-- Epic Insight: ประวัติ State ของ User Story / Bug (เก็บเฉพาะช่วงที่ State เปลี่ยน)
-- 1 แถว = งาน 1 ใบอยู่ใน State หนึ่ง ตั้งแต่ start_date ถึง end_date (end_date = NULL คือยังอยู่)
-- Sync ทุกรอบ (เว็บ / ↻ รายแถว / GitHub) ปิดช่วงเก่า + เปิดช่วงใหม่เมื่อ State เปลี่ยน
-- เก็บย้อนหลัง 6 เดือน (Sync ลบช่วงที่จบก่อนนั้นทิ้ง)
CREATE TABLE IF NOT EXISTS epic_item_state_history (
  id           BIGSERIAL PRIMARY KEY,
  item_id      INTEGER     NOT NULL,
  epic_no      INTEGER     NOT NULL,
  item_type    TEXT,
  title        TEXT,
  state        TEXT        NOT NULL,
  start_date   DATE        NOT NULL,   -- วันที่เข้า State (เวลาไทย, จาก StateChangeDate)
  end_date     DATE,                   -- วันที่ออกจาก State
  recorded_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_eish_epic      ON epic_item_state_history (epic_no);
CREATE INDEX IF NOT EXISTS idx_eish_open_item ON epic_item_state_history (item_id) WHERE end_date IS NULL;
CREATE INDEX IF NOT EXISTS idx_eish_end       ON epic_item_state_history (end_date);

ALTER TABLE epic_item_state_history ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "allow_all_epic_item_state_history" ON epic_item_state_history;
CREATE POLICY "allow_all_epic_item_state_history" ON epic_item_state_history
  FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);
