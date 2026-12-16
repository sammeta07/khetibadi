ALTER TABLE export_dispatch_items
  ADD COLUMN IF NOT EXISTS quantity NUMERIC(12, 2),
  ADD COLUMN IF NOT EXISTS unit VARCHAR(20),
  ADD COLUMN IF NOT EXISTS rate_per_unit NUMERIC(12, 2);

UPDATE export_dispatch_items
SET quantity = weight_kg,
    unit = 'kg',
    rate_per_unit = rate_per_kg
WHERE quantity IS NULL OR unit IS NULL OR rate_per_unit IS NULL;

ALTER TABLE export_dispatch_items
  ALTER COLUMN quantity SET NOT NULL,
  ALTER COLUMN unit SET NOT NULL,
  ALTER COLUMN rate_per_unit SET NOT NULL,
  ALTER COLUMN boxes_sold DROP NOT NULL,
  ALTER COLUMN weight_kg DROP NOT NULL,
  ALTER COLUMN rate_per_kg DROP NOT NULL;

ALTER TABLE export_dispatch_items
  DROP CONSTRAINT IF EXISTS export_dispatch_items_boxes_sold_check,
  DROP CONSTRAINT IF EXISTS export_dispatch_items_weight_kg_check,
  DROP CONSTRAINT IF EXISTS export_dispatch_items_rate_per_kg_check;

ALTER TABLE export_dispatch_items
  ADD CONSTRAINT export_dispatch_items_unit_nonempty_check CHECK (BTRIM(unit) <> ''),
  ADD CONSTRAINT export_dispatch_items_boxes_sold_positive_check
    CHECK (boxes_sold IS NULL OR boxes_sold > 0),
  ADD CONSTRAINT export_dispatch_items_weight_kg_positive_check
    CHECK (weight_kg IS NULL OR weight_kg > 0),
  ADD CONSTRAINT export_dispatch_items_rate_per_kg_positive_check
    CHECK (rate_per_kg IS NULL OR rate_per_kg > 0),
  ADD CONSTRAINT export_dispatch_items_quantity_positive_check CHECK (quantity > 0),
  ADD CONSTRAINT export_dispatch_items_rate_per_unit_positive_check CHECK (rate_per_unit > 0);
