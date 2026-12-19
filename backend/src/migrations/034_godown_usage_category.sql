DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'godown_items'::regclass
      AND conname = 'godown_items_category_check'
      AND pg_get_constraintdef(oid) LIKE '%USAGE%'
  ) THEN
    ALTER TABLE godown_items
      DROP CONSTRAINT IF EXISTS godown_items_category_check;

    ALTER TABLE godown_items
      ADD CONSTRAINT godown_items_category_check
        CHECK (category IN (
          'SETUP',
          'PLANTATION',
          'IRRIGATION',
          'FERTILIZER',
          'SPRAY',
          'PRUNING',
          'COVERING',
          'HARVESTING',
          'PACKING',
          'CLEARING',
          'OTHER',
          'FERTILIZER_PESTICIDE',
          'FIELD_SUPPLY',
          'PACKAGING',
          'USAGE'
        ));
  END IF;
END
$$;
