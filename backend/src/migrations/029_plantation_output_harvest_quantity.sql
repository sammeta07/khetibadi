ALTER TABLE harvest_batches
  ADD COLUMN IF NOT EXISTS quantity NUMERIC(12, 2),
  ADD COLUMN IF NOT EXISTS remaining_quantity NUMERIC(12, 2),
  ADD COLUMN IF NOT EXISTS unit VARCHAR(20);

UPDATE harvest_batches
SET quantity = total_weight_kg,
    remaining_quantity = remaining_weight_kg,
    unit = 'kg'
WHERE quantity IS NULL OR remaining_quantity IS NULL OR unit IS NULL;

ALTER TABLE harvest_batches
  ALTER COLUMN quantity SET NOT NULL,
  ALTER COLUMN remaining_quantity SET NOT NULL,
  ALTER COLUMN unit SET NOT NULL;

ALTER TABLE harvest_batches
  DROP CONSTRAINT IF EXISTS harvest_batches_total_boxes_check,
  DROP CONSTRAINT IF EXISTS harvest_batches_remaining_boxes_check,
  DROP CONSTRAINT IF EXISTS harvest_batches_total_weight_kg_check,
  DROP CONSTRAINT IF EXISTS harvest_batches_remaining_weight_kg_check;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'harvest_batches'::regclass
      AND conname = 'harvest_batches_total_boxes_nonnegative_check'
  ) THEN
    ALTER TABLE harvest_batches
      ADD CONSTRAINT harvest_batches_total_boxes_nonnegative_check CHECK (total_boxes >= 0);
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'harvest_batches'::regclass
      AND conname = 'harvest_batches_remaining_boxes_nonnegative_check'
  ) THEN
    ALTER TABLE harvest_batches
      ADD CONSTRAINT harvest_batches_remaining_boxes_nonnegative_check
        CHECK (remaining_boxes >= 0 AND remaining_boxes <= total_boxes);
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'harvest_batches'::regclass
      AND conname = 'harvest_batches_total_weight_nonnegative_check'
  ) THEN
    ALTER TABLE harvest_batches
      ADD CONSTRAINT harvest_batches_total_weight_nonnegative_check CHECK (total_weight_kg >= 0);
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'harvest_batches'::regclass
      AND conname = 'harvest_batches_remaining_weight_nonnegative_check'
  ) THEN
    ALTER TABLE harvest_batches
      ADD CONSTRAINT harvest_batches_remaining_weight_nonnegative_check
        CHECK (remaining_weight_kg >= 0 AND remaining_weight_kg <= total_weight_kg);
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'harvest_batches'::regclass
      AND conname = 'harvest_batches_quantity_positive_check'
  ) THEN
    ALTER TABLE harvest_batches
      ADD CONSTRAINT harvest_batches_quantity_positive_check CHECK (quantity > 0);
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'harvest_batches'::regclass
      AND conname = 'harvest_batches_remaining_quantity_check'
  ) THEN
    ALTER TABLE harvest_batches
      ADD CONSTRAINT harvest_batches_remaining_quantity_check
        CHECK (remaining_quantity >= 0 AND remaining_quantity <= quantity);
  END IF;
END
$$;

DO $$
DECLARE
  constraint_record RECORD;
BEGIN
  FOR constraint_record IN
    SELECT conname, pg_get_constraintdef(oid) AS definition
    FROM pg_constraint
    WHERE conrelid = 'chunk_action_entries'::regclass
      AND contype = 'c'
      AND conname NOT IN (
        'chunk_action_entries_item_quantity_check',
        'chunk_action_entries_item_unit_check'
      )
  LOOP
    IF constraint_record.definition LIKE '%item_id IS NULL%quantity IS NULL%'
      OR constraint_record.definition LIKE '%item_id IS NULL%unit IS NULL%' THEN
      EXECUTE format(
        'ALTER TABLE chunk_action_entries DROP CONSTRAINT %I',
        constraint_record.conname
      );
    END IF;
  END LOOP;
END
$$;

UPDATE chunk_action_entries
SET quantity = weight_kg,
    unit = 'kg'
WHERE action_code = 'HARVESTING'
  AND quantity IS NULL
  AND weight_kg IS NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'chunk_action_entries'::regclass
      AND conname = 'chunk_action_entries_item_quantity_check'
  ) THEN
    ALTER TABLE chunk_action_entries
      ADD CONSTRAINT chunk_action_entries_item_quantity_check
        CHECK ((item_id IS NULL) = (quantity IS NULL) OR action_code = 'HARVESTING');
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'chunk_action_entries'::regclass
      AND conname = 'chunk_action_entries_item_unit_check'
  ) THEN
    ALTER TABLE chunk_action_entries
      ADD CONSTRAINT chunk_action_entries_item_unit_check
        CHECK ((item_id IS NULL) = (unit IS NULL) OR action_code = 'HARVESTING');
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'chunk_action_entries'::regclass
      AND conname = 'chunk_action_entries_harvest_details_check'
  ) THEN
    ALTER TABLE chunk_action_entries
      ADD CONSTRAINT chunk_action_entries_harvest_details_check
        CHECK (
          action_code <> 'HARVESTING'
          OR (
            plantation_id IS NOT NULL
            AND crop_name IS NOT NULL
            AND grade_name IS NOT NULL
            AND quantity IS NOT NULL
            AND unit IS NOT NULL
          )
        );
  END IF;
END
$$;

