ALTER TABLE worker_attendance
  ADD COLUMN IF NOT EXISTS applied_daily_rate NUMERIC(10, 2)
  CHECK (applied_daily_rate IS NULL OR applied_daily_rate >= 0);
