ALTER TABLE godown_items
  DROP CONSTRAINT IF EXISTS godown_items_category_check;

ALTER TABLE godown_items
  ADD CONSTRAINT godown_items_category_check
    CHECK (category IN ('FERTILIZER_PESTICIDE', 'PLANTATION', 'FIELD_SUPPLY', 'PACKAGING', 'OTHER'));
