CREATE TABLE IF NOT EXISTS chunk_action_entries (
  id SERIAL PRIMARY KEY,
  farm_id INT NOT NULL REFERENCES farms(id) ON DELETE CASCADE,
  chunk_id INT NOT NULL REFERENCES plots(id) ON DELETE CASCADE,
  action_code VARCHAR(40) NOT NULL
    REFERENCES chunk_actions_master(code) ON UPDATE CASCADE ON DELETE RESTRICT,
  entry_date DATE NOT NULL,
  item_id INT REFERENCES godown_items(id) ON DELETE RESTRICT,
  quantity NUMERIC(12, 2) CHECK (quantity IS NULL OR quantity > 0),
  unit VARCHAR(20),
  water_quantity NUMERIC(12, 2) CHECK (water_quantity IS NULL OR water_quantity > 0),
  water_unit VARCHAR(20),
  duration_minutes NUMERIC(10, 2)
    CHECK (duration_minutes IS NULL OR duration_minutes > 0),
  plantation_id INT REFERENCES chunk_plantations(id) ON DELETE SET NULL,
  crop_name VARCHAR(150),
  grade_name VARCHAR(80),
  total_boxes INT CHECK (total_boxes IS NULL OR total_boxes > 0),
  weight_kg NUMERIC(12, 2) CHECK (weight_kg IS NULL OR weight_kg > 0),
  harvest_batch_id INT UNIQUE REFERENCES harvest_batches(id) ON DELETE SET NULL,
  material_cost NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (material_cost >= 0),
  notes TEXT,
  created_by INT REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (action_code <> 'PLANTATION'),
  CHECK ((item_id IS NULL) = (quantity IS NULL)),
  CHECK ((item_id IS NULL) = (unit IS NULL)),
  CHECK ((water_quantity IS NULL) = (water_unit IS NULL))
);

CREATE INDEX IF NOT EXISTS chunk_action_entries_farm_chunk_date_idx
  ON chunk_action_entries (farm_id, chunk_id, entry_date DESC, id DESC);

CREATE INDEX IF NOT EXISTS chunk_action_entries_farm_action_date_idx
  ON chunk_action_entries (farm_id, action_code, entry_date DESC, id DESC);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'godown_stock_movements'::regclass
      AND conname = 'godown_stock_movements_reference_type_check'
      AND pg_get_constraintdef(oid) LIKE '%CHUNK_ACTION%'
  ) THEN
    ALTER TABLE godown_stock_movements
      DROP CONSTRAINT IF EXISTS godown_stock_movements_reference_type_check;

    ALTER TABLE godown_stock_movements
      ADD CONSTRAINT godown_stock_movements_reference_type_check
        CHECK (reference_type IN (
          'PURCHASE', 'DAILY_ENTRY', 'PLANTATION', 'EXPORT_DISPATCH', 'RETURN', 'CHUNK_ACTION'
        ));
  END IF;
END
$$;
