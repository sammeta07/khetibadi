CREATE TABLE IF NOT EXISTS catalog_items_master (
  id SERIAL PRIMARY KEY,
  category VARCHAR(40) NOT NULL REFERENCES chunk_actions_master(code) ON UPDATE CASCADE ON DELETE RESTRICT,
  name VARCHAR(120) NOT NULL,
  default_unit VARCHAR(20) NOT NULL,
  item_type VARCHAR(20) NOT NULL DEFAULT 'CONSUMABLE'
    CHECK (item_type IN ('CONSUMABLE', 'RETURNABLE')),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS catalog_items_master_category_name_uidx
  ON catalog_items_master (LOWER(category), LOWER(name));

ALTER TABLE godown_items
  ADD COLUMN IF NOT EXISTS catalog_item_id INT
    REFERENCES catalog_items_master(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS godown_items_catalog_item_idx
  ON godown_items (catalog_item_id)
  WHERE catalog_item_id IS NOT NULL;

INSERT INTO catalog_items_master (category, name, default_unit, item_type)
VALUES
  ('SETUP', 'Kali Mitti / Red Soil', 'truck', 'CONSUMABLE'),
  ('SETUP', 'Gobar Khad / Compost', 'trolley', 'CONSUMABLE'),
  ('SETUP', 'Mulching Polythene Sheet', 'roll', 'CONSUMABLE'),
  ('SETUP', 'Bamboo Poles', 'pcs', 'CONSUMABLE'),
  ('SETUP', 'GI Wire', 'kg', 'CONSUMABLE'),
  ('SETUP', 'Shade Net', 'roll', 'CONSUMABLE'),
  ('PLANTATION', 'Amrud / Guava Sapling', 'pcs', 'CONSUMABLE'),
  ('PLANTATION', 'Mango Sapling', 'pcs', 'CONSUMABLE'),
  ('PLANTATION', 'Lemon Sapling', 'pcs', 'CONSUMABLE'),
  ('PLANTATION', 'Papaya Sapling', 'pcs', 'CONSUMABLE'),
  ('PLANTATION', 'Banana Sapling', 'pcs', 'CONSUMABLE'),
  ('PLANTATION', 'Vegetable Seeds', 'packet', 'CONSUMABLE'),
  ('PLANTATION', 'Coco-peat', 'bag', 'CONSUMABLE'),
  ('PLANTATION', 'Seedling Tray', 'tray', 'CONSUMABLE'),
  ('PLANTATION', 'Root Hormone', 'bottle', 'CONSUMABLE'),
  ('IRRIGATION', 'Drip Lateral Pipe', 'roll', 'CONSUMABLE'),
  ('IRRIGATION', 'PVC Pipe', 'pcs', 'CONSUMABLE'),
  ('IRRIGATION', 'Dripper / Emitter', 'pcs', 'CONSUMABLE'),
  ('IRRIGATION', 'Drip Joiner & End-cap', 'packet', 'CONSUMABLE'),
  ('IRRIGATION', 'Drip Flush Acid', 'litre', 'CONSUMABLE'),
  ('FERTILIZER', 'Urea', 'bag', 'CONSUMABLE'),
  ('FERTILIZER', 'DAP', 'bag', 'CONSUMABLE'),
  ('FERTILIZER', 'MOP / Potash', 'bag', 'CONSUMABLE'),
  ('FERTILIZER', 'NPK 19:19:19', 'bag', 'CONSUMABLE'),
  ('FERTILIZER', 'Calcium Nitrate', 'bag', 'CONSUMABLE'),
  ('FERTILIZER', 'Micronutrient Mix', 'kg', 'CONSUMABLE'),
  ('FERTILIZER', 'Humic Acid', 'litre', 'CONSUMABLE'),
  ('SPRAY', 'Insecticide', 'litre', 'CONSUMABLE'),
  ('SPRAY', 'Fungicide', 'kg', 'CONSUMABLE'),
  ('SPRAY', 'Weedicide / Herbicide', 'litre', 'CONSUMABLE'),
  ('SPRAY', 'Neem Oil', 'litre', 'CONSUMABLE'),
  ('SPRAY', 'Foliar Tonic / PGR', 'litre', 'CONSUMABLE'),
  ('SPRAY', 'Sticker / Spreader', 'bottle', 'CONSUMABLE'),
  ('PRUNING', 'Pruning Secateur / Cutter', 'pcs', 'RETURNABLE'),
  ('PRUNING', 'Copper Oxychloride / Bordeaux Paste', 'kg', 'CONSUMABLE'),
  ('PRUNING', 'Grafting Tape', 'roll', 'CONSUMABLE'),
  ('PRUNING', 'Plastic / Jute Sutli', 'bundle', 'CONSUMABLE'),
  ('COVERING', 'Non-woven Fruit Bags', 'bundle', 'CONSUMABLE'),
  ('COVERING', 'Perforated Polythene Covers', 'bundle', 'CONSUMABLE'),
  ('COVERING', 'Foam Net Sleeves', 'bundle', 'CONSUMABLE'),
  ('HARVESTING', 'Plastic Harvesting Crates', 'pcs', 'RETURNABLE'),
  ('HARVESTING', 'Harvesting Clippers', 'pcs', 'RETURNABLE'),
  ('HARVESTING', 'Cotton Gloves', 'pair', 'CONSUMABLE'),
  ('PACKING', 'Corrugated Export Boxes', 'box', 'CONSUMABLE'),
  ('PACKING', 'Inner Polythene Liners', 'bundle', 'CONSUMABLE'),
  ('PACKING', 'BOPP Packing Tape', 'roll', 'CONSUMABLE'),
  ('PACKING', 'Brand / Barcode Stickers', 'roll', 'CONSUMABLE'),
  ('CLEARING', 'Bleaching Powder', 'bag', 'CONSUMABLE'),
  ('CLEARING', 'Agricultural Lime / Choona', 'bag', 'CONSUMABLE'),
  ('CLEARING', 'Debris / Garbage Bags', 'pcs', 'CONSUMABLE')
ON CONFLICT DO NOTHING;

UPDATE godown_items item
SET catalog_item_id = catalog.id
FROM catalog_items_master catalog
WHERE item.catalog_item_id IS NULL
  AND LOWER(item.category) = LOWER(catalog.category)
  AND LOWER(item.name) = LOWER(catalog.name);
