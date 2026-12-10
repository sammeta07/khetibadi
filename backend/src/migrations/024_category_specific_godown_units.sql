DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'godown_items'::regclass
      AND conname = 'godown_items_unit_check'
      AND pg_get_constraintdef(oid) LIKE '%truck%'
      AND pg_get_constraintdef(oid) LIKE '%plant%'
      AND pg_get_constraintdef(oid) LIKE '%crate%'
      AND pg_get_constraintdef(oid) LIKE '%gram%'
      AND pg_get_constraintdef(oid) LIKE '%pair%'
  ) THEN
    ALTER TABLE godown_items
      DROP CONSTRAINT IF EXISTS godown_items_unit_check;

    ALTER TABLE godown_items
      ADD CONSTRAINT godown_items_unit_check
        CHECK (unit IN (
          'truck', 'trolley', 'roll', 'bundle', 'pcs', 'kg', 'meter', 'plant', 'packet',
          'bag', 'tray', 'bottle', 'litre', 'ml', 'gram', 'pair', 'crate', 'box', 'Other'
        ));
  END IF;
END
$$;
