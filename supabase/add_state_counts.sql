-- Work Progress Calculation: เก็บจำนวน User Story/Bug แยกราย State ต่อ Epic
-- เพื่อคิดกลุ่ม New / Develop / Testing / Waiting Confirm / Test Done ฝั่งหน้าเว็บ (เปลี่ยนสูตรได้โดยไม่ต้องแก้ DB)
ALTER TABLE epics         ADD COLUMN IF NOT EXISTS state_counts JSONB DEFAULT NULL;
ALTER TABLE epic_progress ADD COLUMN IF NOT EXISTS state_counts JSONB DEFAULT NULL;
