ALTER TABLE IF EXISTS chunk_plantations
  ADD COLUMN IF NOT EXISTS material_item_id INT
  REFERENCES godown_items(id) ON DELETE SET NULL;

ALTER TABLE IF EXISTS chunk_plantations
  ADD COLUMN IF NOT EXISTS material_quantity NUMERIC(12, 2);

ALTER TABLE IF EXISTS chunk_plantations
  ADD COLUMN IF NOT EXISTS material_cost NUMERIC(12, 2);
