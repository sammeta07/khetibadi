ALTER TABLE fertilizers
  ADD COLUMN IF NOT EXISTS total_quantity NUMERIC(12, 2) NOT NULL DEFAULT 0;

ALTER TABLE fertilizers
  ALTER COLUMN total_quantity SET DEFAULT 0;

UPDATE fertilizers
SET total_quantity = 0
WHERE total_quantity IS NULL;

ALTER TABLE fertilizers
  ALTER COLUMN total_quantity SET NOT NULL;
