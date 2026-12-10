ALTER TABLE godown_items
  ADD COLUMN IF NOT EXISTS is_returnable BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS issued_quantity NUMERIC(12, 2) NOT NULL DEFAULT 0;

ALTER TABLE godown_items
  DROP CONSTRAINT IF EXISTS godown_items_farm_id_name_key;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'godown_items'::regclass
      AND conname = 'godown_items_issued_quantity_check'
      AND pg_get_constraintdef(oid) LIKE '%is_returnable%'
  ) THEN
    ALTER TABLE godown_items
      DROP CONSTRAINT IF EXISTS godown_items_issued_quantity_check;

    ALTER TABLE godown_items
      ADD CONSTRAINT godown_items_issued_quantity_check
        CHECK (issued_quantity >= 0 AND (issued_quantity = 0 OR is_returnable));
  END IF;
END
$$;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM godown_items
    GROUP BY farm_id, category, LOWER(name)
    HAVING COUNT(*) > 1
  ) THEN
    RAISE EXCEPTION
      'Cannot remove item varieties while duplicate item names exist in the same farm and category.';
  END IF;
END
$$;

DROP INDEX IF EXISTS godown_items_farm_category_name_variety_uidx;

ALTER TABLE godown_items
  DROP COLUMN IF EXISTS variety;

ALTER TABLE chunk_plantations
  DROP COLUMN IF EXISTS variety;

CREATE UNIQUE INDEX IF NOT EXISTS godown_items_farm_category_name_uidx
  ON godown_items (farm_id, category, LOWER(name));

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'godown_stock_movements'::regclass
      AND conname = 'godown_stock_movements_reference_type_check'
      AND pg_get_constraintdef(oid) LIKE '%RETURN%'
  ) THEN
    ALTER TABLE godown_stock_movements
      DROP CONSTRAINT IF EXISTS godown_stock_movements_reference_type_check;

    ALTER TABLE godown_stock_movements
      ADD CONSTRAINT godown_stock_movements_reference_type_check
        CHECK (reference_type IN ('PURCHASE', 'DAILY_ENTRY', 'PLANTATION', 'EXPORT_DISPATCH', 'RETURN'));
  END IF;
END
$$;

CREATE TABLE IF NOT EXISTS godown_item_returns (
  id SERIAL PRIMARY KEY,
  farm_id INT NOT NULL REFERENCES farms(id) ON DELETE CASCADE,
  item_id INT NOT NULL REFERENCES godown_items(id) ON DELETE CASCADE,
  quantity NUMERIC(12, 2) NOT NULL CHECK (quantity > 0),
  damaged_quantity NUMERIC(12, 2) NOT NULL DEFAULT 0
    CHECK (damaged_quantity >= 0 AND damaged_quantity <= quantity),
  returned_by INT REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS godown_item_returns_farm_item_date_idx
  ON godown_item_returns (farm_id, item_id, created_at DESC, id DESC);
