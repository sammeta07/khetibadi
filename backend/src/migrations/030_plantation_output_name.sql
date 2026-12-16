ALTER TABLE chunk_plantations
  ADD COLUMN IF NOT EXISTS output_name TEXT;

UPDATE chunk_plantations
SET output_name = COALESCE(
  NULLIF(BTRIM(REGEXP_REPLACE(plant_name, '[[:space:]]+(Sapling|Seeds?)$', '', 'i')), ''),
  BTRIM(plant_name)
)
WHERE output_name IS NULL OR BTRIM(output_name) = '';

ALTER TABLE chunk_plantations
  ALTER COLUMN output_name SET NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'chunk_plantations'::regclass
      AND conname = 'chunk_plantations_output_name_nonempty_check'
  ) THEN
    ALTER TABLE chunk_plantations
      ADD CONSTRAINT chunk_plantations_output_name_nonempty_check
        CHECK (BTRIM(output_name) <> '');
  END IF;
END
$$;

CREATE INDEX IF NOT EXISTS chunk_plantations_output_lock_idx
  ON chunk_plantations (farm_id, chunk_id, LOWER(BTRIM(output_name)));

DROP INDEX IF EXISTS chunk_plantations_crop_output_lock_idx;

UPDATE harvest_batches batch
SET crop_name = plantation.output_name
FROM chunk_plantations plantation
WHERE batch.plantation_id = plantation.id
  AND batch.crop_name IS DISTINCT FROM plantation.output_name;

UPDATE chunk_action_entries entry
SET crop_name = plantation.output_name
FROM chunk_plantations plantation
WHERE entry.action_code = 'HARVESTING'
  AND entry.plantation_id = plantation.id
  AND entry.crop_name IS DISTINCT FROM plantation.output_name;
