import { readFile } from 'node:fs/promises';
import { pool } from './db.js';

const schemaSql = await readFile(
  new URL('../../schema.sql', import.meta.url),
  'utf8',
);
const plantationMaterialSql = await readFile(
  new URL('../migrations/015_plantation_godown_material.sql', import.meta.url),
  'utf8',
);
const supervisorChunkAccessSql = await readFile(
  new URL('../migrations/016_supervisor_chunk_access.sql', import.meta.url),
  'utf8',
);
const nullablePlantationCategorySql = await readFile(
  new URL('../migrations/019_nullable_plantation_category.sql', import.meta.url),
  'utf8',
);
const chunkActionsSql = await readFile(
  new URL('../migrations/020_chunk_actions_master.sql', import.meta.url),
  'utf8',
);
const godownActionCategoriesSql = await readFile(
  new URL('../migrations/021_godown_action_categories.sql', import.meta.url),
  'utf8',
);
const categorySpecificGodownUnitsSql = await readFile(
  new URL('../migrations/024_category_specific_godown_units.sql', import.meta.url),
  'utf8',
);
const godownItemVarietySql = await readFile(
  new URL('../migrations/025_godown_item_variety.sql', import.meta.url),
  'utf8',
);
const chunkActionEntriesSql = await readFile(
  new URL('../migrations/026_chunk_action_entries.sql', import.meta.url),
  'utf8',
);
const stockInCatalogSql = await readFile(
  new URL('../migrations/027_stock_in_catalog.sql', import.meta.url),
  'utf8',
);
const godownSuppliersSql = await readFile(
  new URL('../migrations/028_godown_suppliers.sql', import.meta.url),
  'utf8',
);
const plantationOutputHarvestQuantitySql = await readFile(
  new URL('../migrations/029_plantation_output_harvest_quantity.sql', import.meta.url),
  'utf8',
);
const plantationOutputNameSql = await readFile(
  new URL('../migrations/030_plantation_output_name.sql', import.meta.url),
  'utf8',
);
const chunkReportsInsightsActionsSql = await readFile(
  new URL('../migrations/031_chunk_reports_insights_actions.sql', import.meta.url),
  'utf8',
);
const chunkUsageActionSql = await readFile(
  new URL('../migrations/032_chunk_usage_action.sql', import.meta.url),
  'utf8',
);

const startupSql = `
  ALTER TABLE IF EXISTS users ALTER COLUMN mobile DROP NOT NULL;
  ALTER TABLE IF EXISTS users ALTER COLUMN password_hash DROP NOT NULL;
  ALTER TABLE IF EXISTS plots
    ADD COLUMN IF NOT EXISTS is_disabled BOOLEAN NOT NULL DEFAULT FALSE;
  ALTER TABLE IF EXISTS worker_attendance
    ADD COLUMN IF NOT EXISTS applied_daily_rate NUMERIC(10, 2)
    CHECK (applied_daily_rate IS NULL OR applied_daily_rate >= 0);

  ALTER TABLE IF EXISTS fertilizers
    ADD COLUMN IF NOT EXISTS total_quantity NUMERIC(12, 2) NOT NULL DEFAULT 0;
  ALTER TABLE IF EXISTS fertilizers ALTER COLUMN total_quantity SET DEFAULT 0;
  UPDATE fertilizers SET total_quantity = 0 WHERE total_quantity IS NULL;
  ALTER TABLE IF EXISTS fertilizers ALTER COLUMN total_quantity SET NOT NULL;

  CREATE TABLE IF NOT EXISTS harvest_batches (
    id SERIAL PRIMARY KEY,
    farm_id INT NOT NULL REFERENCES farms(id) ON DELETE CASCADE,
    chunk_id INT NOT NULL REFERENCES plots(id) ON DELETE CASCADE,
    plantation_id INT REFERENCES chunk_plantations(id) ON DELETE SET NULL,
    crop_name TEXT NOT NULL,
    grade_name TEXT NOT NULL,
    harvest_date DATE NOT NULL,
    total_boxes INT NOT NULL CHECK (total_boxes > 0),
    remaining_boxes INT NOT NULL CHECK (remaining_boxes >= 0 AND remaining_boxes <= total_boxes),
    total_weight_kg NUMERIC(10, 2) NOT NULL CHECK (total_weight_kg > 0),
    remaining_weight_kg NUMERIC(10, 2) NOT NULL
      CHECK (remaining_weight_kg >= 0 AND remaining_weight_kg <= total_weight_kg),
    notes TEXT,
    created_by INT REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );
  CREATE INDEX IF NOT EXISTS harvest_batches_farm_date_idx
    ON harvest_batches (farm_id, harvest_date DESC, id DESC);

  CREATE TABLE IF NOT EXISTS dispatch_buyers (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    farm_id INT NOT NULL REFERENCES farms(id) ON DELETE CASCADE,
    company_name TEXT NOT NULL,
    location TEXT NOT NULL,
    contact_person TEXT NOT NULL,
    contact_mobile TEXT,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );
  CREATE UNIQUE INDEX IF NOT EXISTS dispatch_buyers_farm_company_contact_unique_idx
    ON dispatch_buyers (
      farm_id,
      LOWER(BTRIM(company_name)),
      LOWER(BTRIM(contact_person))
    );

  DO $$
  DECLARE
    buyer_id_type TEXT;
  BEGIN
    SELECT data_type
    INTO buyer_id_type
    FROM information_schema.columns
    WHERE table_schema = current_schema()
      AND table_name = 'dispatch_buyers'
      AND column_name = 'id';

    IF buyer_id_type = 'integer' THEN
      ALTER TABLE dispatch_buyers ALTER COLUMN id DROP DEFAULT;
      ALTER TABLE dispatch_buyers
        ALTER COLUMN id TYPE UUID USING gen_random_uuid();
      ALTER TABLE dispatch_buyers ALTER COLUMN id SET DEFAULT gen_random_uuid();
      DROP SEQUENCE IF EXISTS dispatch_buyers_id_seq;
    END IF;
  END
  $$;

  ALTER TABLE IF EXISTS dispatch_buyers
    ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

  CREATE TABLE IF NOT EXISTS export_dispatches (
    id SERIAL PRIMARY KEY,
    farm_id INT NOT NULL REFERENCES farms(id) ON DELETE CASCADE,
    buyer_id UUID REFERENCES dispatch_buyers(id) ON DELETE SET NULL,
    dispatch_date DATE NOT NULL,
    company_name TEXT NOT NULL,
    location TEXT NOT NULL,
    contact_person TEXT NOT NULL,
    contact_mobile TEXT,
    total_boxes INT NOT NULL DEFAULT 0 CHECK (total_boxes >= 0),
    total_weight_kg NUMERIC(10, 2) NOT NULL DEFAULT 0 CHECK (total_weight_kg >= 0),
    total_amount NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (total_amount >= 0),
    amount_received NUMERIC(12, 2) NOT NULL DEFAULT 0
      CHECK (amount_received >= 0 AND amount_received <= total_amount),
    payment_status TEXT NOT NULL DEFAULT 'PENDING'
      CHECK (payment_status IN ('PENDING', 'PARTIAL', 'PAID')),
    notes TEXT,
    created_by INT REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );
  ALTER TABLE IF EXISTS export_dispatches
    ADD COLUMN IF NOT EXISTS buyer_id UUID
    REFERENCES dispatch_buyers(id) ON DELETE SET NULL;
  CREATE INDEX IF NOT EXISTS export_dispatches_farm_date_idx
    ON export_dispatches (farm_id, dispatch_date DESC, id DESC);
  CREATE INDEX IF NOT EXISTS export_dispatches_buyer_idx
    ON export_dispatches (buyer_id)
    WHERE buyer_id IS NOT NULL;

  CREATE TABLE IF NOT EXISTS export_dispatch_items (
    id SERIAL PRIMARY KEY,
    dispatch_id INT NOT NULL REFERENCES export_dispatches(id) ON DELETE CASCADE,
    harvest_batch_id INT REFERENCES harvest_batches(id) ON DELETE SET NULL,
    chunk_id INT REFERENCES plots(id) ON DELETE SET NULL,
    crop_name TEXT NOT NULL,
    grade_name TEXT NOT NULL,
    boxes_sold INT NOT NULL CHECK (boxes_sold > 0),
    weight_kg NUMERIC(10, 2) NOT NULL CHECK (weight_kg > 0),
    rate_per_kg NUMERIC(10, 2) NOT NULL CHECK (rate_per_kg > 0),
    line_amount NUMERIC(12, 2) NOT NULL CHECK (line_amount >= 0)
  );
  CREATE INDEX IF NOT EXISTS export_dispatch_items_dispatch_idx
    ON export_dispatch_items (dispatch_id, id);
  CREATE INDEX IF NOT EXISTS export_dispatch_items_batch_idx
    ON export_dispatch_items (harvest_batch_id)
    WHERE harvest_batch_id IS NOT NULL;

  CREATE TABLE IF NOT EXISTS godown_items (
    id SERIAL PRIMARY KEY,
    farm_id INT NOT NULL REFERENCES farms(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    category TEXT NOT NULL CHECK (
      category IN (
        'SETUP', 'PLANTATION', 'IRRIGATION', 'FERTILIZER', 'SPRAY',
        'PRUNING', 'COVERING', 'HARVESTING', 'PACKING', 'CLEARING', 'OTHER',
        'FERTILIZER_PESTICIDE', 'FIELD_SUPPLY', 'PACKAGING', 'USAGE'
      )
    ),
    unit TEXT NOT NULL CHECK (unit IN (
      'truck', 'trolley', 'roll', 'bundle', 'pcs', 'kg', 'meter', 'plant', 'packet',
      'bag', 'tray', 'bottle', 'litre', 'ml', 'gram', 'pair', 'crate', 'box', 'Other'
    )),
    variety VARCHAR(100),
    low_stock_threshold NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (low_stock_threshold >= 0),
    is_returnable BOOLEAN NOT NULL DEFAULT FALSE,
    issued_quantity NUMERIC(12, 2) NOT NULL DEFAULT 0,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );
  CREATE INDEX IF NOT EXISTS godown_items_farm_category_idx
    ON godown_items (farm_id, category, is_active, name);

  CREATE TABLE IF NOT EXISTS godown_purchases (
    id SERIAL PRIMARY KEY,
    farm_id INT NOT NULL REFERENCES farms(id) ON DELETE CASCADE,
    purchase_date DATE NOT NULL,
    supplier_name TEXT NOT NULL,
    invoice_no TEXT,
    payment_status TEXT NOT NULL DEFAULT 'PENDING'
      CHECK (payment_status IN ('PAID', 'PENDING')),
    total_amount NUMERIC(12, 2) NOT NULL CHECK (total_amount >= 0),
    notes TEXT,
    created_by INT REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );
  CREATE INDEX IF NOT EXISTS godown_purchases_farm_date_idx
    ON godown_purchases (farm_id, purchase_date DESC, id DESC);

  CREATE TABLE IF NOT EXISTS godown_purchase_items (
    id SERIAL PRIMARY KEY,
    purchase_id INT NOT NULL REFERENCES godown_purchases(id) ON DELETE CASCADE,
    item_id INT NOT NULL REFERENCES godown_items(id),
    quantity NUMERIC(12, 2) NOT NULL CHECK (quantity > 0),
    unit_price NUMERIC(12, 2) NOT NULL CHECK (unit_price >= 0),
    total_price NUMERIC(12, 2) NOT NULL CHECK (total_price >= 0)
  );
  CREATE INDEX IF NOT EXISTS godown_purchase_items_purchase_idx
    ON godown_purchase_items (purchase_id, id);

  CREATE TABLE IF NOT EXISTS godown_stock_movements (
    id SERIAL PRIMARY KEY,
    farm_id INT NOT NULL REFERENCES farms(id) ON DELETE CASCADE,
    item_id INT NOT NULL REFERENCES godown_items(id),
    movement_type TEXT NOT NULL CHECK (movement_type IN ('IN', 'OUT', 'ADJUSTMENT')),
    quantity NUMERIC(12, 2) NOT NULL CHECK (quantity > 0),
    unit_cost NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (unit_cost >= 0),
    reference_type TEXT NOT NULL CHECK (
      reference_type IN ('PURCHASE', 'DAILY_ENTRY', 'PLANTATION', 'EXPORT_DISPATCH', 'RETURN')
    ),
    reference_id INT,
    chunk_id INT REFERENCES plots(id) ON DELETE SET NULL,
    movement_date DATE NOT NULL,
    notes TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );
  CREATE INDEX IF NOT EXISTS godown_stock_movements_farm_item_date_idx
    ON godown_stock_movements (farm_id, item_id, movement_date DESC, id DESC);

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

  CREATE INDEX IF NOT EXISTS farm_members_user_active_idx
    ON farm_members (user_id, is_active, role);
  CREATE INDEX IF NOT EXISTS farms_owner_id_id_idx
    ON farms (owner_id, id);
  CREATE INDEX IF NOT EXISTS farm_invitations_farm_created_at_idx
    ON farm_invitations (farm_id, created_at DESC, id DESC);
  CREATE INDEX IF NOT EXISTS chunk_plantations_farm_chunk_idx
    ON chunk_plantations (farm_id, chunk_id);
  CREATE INDEX IF NOT EXISTS chunk_plantations_chunk_id_idx
    ON chunk_plantations (chunk_id);
  CREATE INDEX IF NOT EXISTS daily_fertilizer_entries_farm_date_idx
    ON daily_fertilizer_entries (farm_id, entry_date DESC);
  CREATE INDEX IF NOT EXISTS daily_fertilizer_entries_chunk_id_idx
    ON daily_fertilizer_entries (chunk_id);
  CREATE INDEX IF NOT EXISTS daily_fertilizer_entries_farm_chunk_date_idx
    ON daily_fertilizer_entries (farm_id, chunk_id, entry_date DESC);
`;

export async function initializeDatabase(db = pool) {
  await db.query(schemaSql);
  await db.query(
    `${startupSql}\n${nullablePlantationCategorySql}\n${chunkActionsSql}\n${godownActionCategoriesSql}\n${categorySpecificGodownUnitsSql}\n${godownItemVarietySql}\n${chunkActionEntriesSql}\n${stockInCatalogSql}\n${godownSuppliersSql}\n${plantationOutputHarvestQuantitySql}\n${plantationOutputNameSql}\n${chunkReportsInsightsActionsSql}\n${chunkUsageActionSql}`,
  );
  await db.query(plantationMaterialSql);
  await db.query(supervisorChunkAccessSql);
}
