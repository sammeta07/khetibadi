ALTER TABLE godown_items
  DROP CONSTRAINT IF EXISTS godown_items_unit_check;

ALTER TABLE godown_items
  ADD CONSTRAINT godown_items_unit_check
    CHECK (unit IN ('kg', 'litre', 'bag', 'pcs', 'roll', 'box', 'Other'));
