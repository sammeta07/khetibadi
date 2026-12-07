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

CREATE TABLE IF NOT EXISTS export_dispatches (
  id SERIAL PRIMARY KEY,
  farm_id INT NOT NULL REFERENCES farms(id) ON DELETE CASCADE,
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

CREATE INDEX IF NOT EXISTS export_dispatches_farm_date_idx
  ON export_dispatches (farm_id, dispatch_date DESC, id DESC);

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
