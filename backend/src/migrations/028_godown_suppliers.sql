CREATE TABLE IF NOT EXISTS godown_suppliers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  farm_id INT NOT NULL REFERENCES farms(id) ON DELETE CASCADE,
  supplier_name TEXT NOT NULL,
  contact_person TEXT,
  contact_mobile TEXT,
  location TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS godown_suppliers_farm_name_uidx
  ON godown_suppliers (farm_id, LOWER(BTRIM(supplier_name)));

CREATE INDEX IF NOT EXISTS godown_suppliers_farm_updated_idx
  ON godown_suppliers (farm_id, updated_at DESC, id DESC);

ALTER TABLE godown_purchases
  ADD COLUMN IF NOT EXISTS supplier_id UUID
    REFERENCES godown_suppliers(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS godown_purchases_supplier_idx
  ON godown_purchases (supplier_id)
  WHERE supplier_id IS NOT NULL;

INSERT INTO godown_suppliers (farm_id, supplier_name)
SELECT DISTINCT ON (purchase.farm_id, LOWER(BTRIM(purchase.supplier_name)))
       purchase.farm_id, BTRIM(purchase.supplier_name)
FROM godown_purchases purchase
WHERE BTRIM(purchase.supplier_name) <> ''
ORDER BY purchase.farm_id, LOWER(BTRIM(purchase.supplier_name)), purchase.id
ON CONFLICT DO NOTHING;

UPDATE godown_purchases purchase
SET supplier_id = supplier.id
FROM godown_suppliers supplier
WHERE purchase.supplier_id IS NULL
  AND supplier.farm_id = purchase.farm_id
  AND LOWER(BTRIM(supplier.supplier_name)) = LOWER(BTRIM(purchase.supplier_name));
