-- Stage "New" ของหน้า Project Progress: จำนวน User Story/Bug ที่ State = New ต่อ Epic
ALTER TABLE epics         ADD COLUMN IF NOT EXISTS new_count INTEGER DEFAULT NULL;
ALTER TABLE epic_progress ADD COLUMN IF NOT EXISTS new_count INTEGER DEFAULT NULL;
