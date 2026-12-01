ALTER TABLE daily_fertilizer_entries
  ALTER COLUMN quantity DROP NOT NULL,
  ALTER COLUMN quantity DROP DEFAULT;
