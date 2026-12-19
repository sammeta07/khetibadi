-- Fresh-install reference schema. Existing databases must use versioned migrations.
CREATE TABLE IF NOT EXISTS users (
  id SERIAL PRIMARY KEY,
  name VARCHAR(100) NOT NULL,
  email VARCHAR(150) NOT NULL,
  mobile VARCHAR(15) UNIQUE,
  password_hash TEXT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE UNIQUE INDEX IF NOT EXISTS users_email_case_insensitive_unique_idx
  ON users (LOWER(email));

CREATE TABLE IF NOT EXISTS farms (
  id SERIAL PRIMARY KEY,
  owner_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  farm_name VARCHAR(150) NOT NULL,
  location VARCHAR(150),
  total_area NUMERIC(12, 2) CHECK (total_area IS NULL OR total_area >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS farm_members (
  id SERIAL PRIMARY KEY,
  farm_id INT NOT NULL REFERENCES farms(id) ON DELETE CASCADE,
  user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role VARCHAR(16) NOT NULL CHECK (role IN ('OWNER', 'SUPERVISOR', 'WORKER')),
  invited_by INT REFERENCES users(id) ON DELETE SET NULL,
  joined_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  UNIQUE (farm_id, user_id)
);

CREATE INDEX IF NOT EXISTS farm_members_user_active_idx
  ON farm_members (user_id, is_active, role);

CREATE TABLE IF NOT EXISTS farm_invitations (
  id SERIAL PRIMARY KEY,
  farm_id INT NOT NULL REFERENCES farms(id) ON DELETE CASCADE,
  invited_by INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  invitee_email VARCHAR(150) NOT NULL,
  role VARCHAR(16) NOT NULL CHECK (role IN ('SUPERVISOR', 'WORKER')),
  status VARCHAR(16) NOT NULL DEFAULT 'PENDING'
    CHECK (status IN ('PENDING', 'ACCEPTED', 'REJECTED', 'CANCELLED')),
  token VARCHAR(128) NOT NULL UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  responded_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS farm_invitations_email_status_idx
  ON farm_invitations (LOWER(invitee_email), status);
CREATE UNIQUE INDEX IF NOT EXISTS farm_invitations_pending_unique_idx
  ON farm_invitations (farm_id, LOWER(invitee_email))
  WHERE status = 'PENDING';

CREATE TABLE IF NOT EXISTS plots (
  id SERIAL PRIMARY KEY,
  farm_id INT NOT NULL REFERENCES farms(id) ON DELETE CASCADE,
  chunk_code VARCHAR(50) NOT NULL,
  area_size NUMERIC(12, 2),
  notes TEXT,
  created_by INT REFERENCES users(id) ON DELETE SET NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  UNIQUE (farm_id, chunk_code)
);

CREATE TABLE IF NOT EXISTS chunk_actions_master (
  id SERIAL PRIMARY KEY,
  code VARCHAR(40) NOT NULL UNIQUE,
  CHECK (code = UPPER(code) AND code ~ '^[A-Z][A-Z0-9_]*$'),
  label VARCHAR(60) NOT NULL,
  sort_order INT NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE
);

INSERT INTO chunk_actions_master (code, label, sort_order)
VALUES
  ('SETUP', 'Setup', 1),
  ('PLANTATION', 'Plantation', 2),
  ('IRRIGATION', 'Irrigation', 3),
  ('FERTILIZER', 'Fertilizer', 4),
  ('SPRAY', 'Spray', 5),
  ('PRUNING', 'Pruning', 6),
  ('COVERING', 'Covering', 7),
  ('HARVESTING', 'Harvesting', 8),
  ('PACKING', 'Packing', 9),
  ('CLEARING', 'Clearing', 10),
  ('REPORTS', 'Reports', 11),
  ('INSIGHTS', 'Insights', 12),
  ('USAGE', 'Others', 13)
ON CONFLICT (code) DO NOTHING;

CREATE TABLE IF NOT EXISTS chunk_actions (
  chunk_id INT NOT NULL REFERENCES plots(id) ON DELETE CASCADE,
  action_id INT NOT NULL REFERENCES chunk_actions_master(id) ON DELETE CASCADE,
  PRIMARY KEY (chunk_id, action_id)
);

CREATE INDEX IF NOT EXISTS chunk_actions_action_id_idx
  ON chunk_actions (action_id, chunk_id);

INSERT INTO chunk_actions (chunk_id, action_id)
SELECT plot.id, action.id
FROM plots plot
CROSS JOIN chunk_actions_master action
WHERE action.is_active
  AND NOT EXISTS (
    SELECT 1
    FROM chunk_actions assigned
    WHERE assigned.chunk_id = plot.id
  )
ON CONFLICT DO NOTHING;

CREATE TABLE IF NOT EXISTS chunk_plantations (
  id SERIAL PRIMARY KEY,
  chunk_id INT NOT NULL REFERENCES plots(id) ON DELETE CASCADE,
  farm_id INT NOT NULL REFERENCES farms(id) ON DELETE CASCADE,
  plant_name VARCHAR(100) NOT NULL,
  output_name TEXT NOT NULL,
  plant_category VARCHAR(16) CHECK (plant_category IN ('TREE', 'PLANT', 'CROP', 'HERB')),
  plant_count INT NOT NULL CHECK (plant_count >= 0),
  expected_yield_type VARCHAR(16) NOT NULL
    CHECK (expected_yield_type IN ('FRUIT', 'GRAIN', 'FLOWER', 'VEGETABLE', 'TIMBER', 'OTHER')),
  expected_yield_qty NUMERIC(12, 2) NOT NULL CHECK (expected_yield_qty >= 0),
  expected_yield_unit VARCHAR(20) NOT NULL,
  planted_date DATE,
  created_by INT NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS chunk_plantations_farm_chunk_idx
  ON chunk_plantations (farm_id, chunk_id);

CREATE TABLE IF NOT EXISTS fertilizers (
  id SERIAL PRIMARY KEY,
  farm_id INT NOT NULL REFERENCES farms(id) ON DELETE CASCADE,
  name VARCHAR(100) NOT NULL,
  default_unit VARCHAR(20) NOT NULL DEFAULT 'kg',
  total_quantity NUMERIC(12, 2) NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  UNIQUE (farm_id, name)
);

CREATE TABLE IF NOT EXISTS daily_fertilizer_entries (
  id SERIAL PRIMARY KEY,
  farm_id INT NOT NULL REFERENCES farms(id) ON DELETE CASCADE,
  chunk_id INT NOT NULL REFERENCES plots(id) ON DELETE CASCADE,
  fertilizer_id INT REFERENCES fertilizers(id) ON DELETE SET NULL,
  entered_by INT NOT NULL REFERENCES users(id),
  entry_date DATE NOT NULL DEFAULT CURRENT_DATE,
  quantity NUMERIC(10, 2),
  unit VARCHAR(20) NOT NULL DEFAULT 'kg',
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS daily_fertilizer_entries_farm_date_idx
  ON daily_fertilizer_entries (farm_id, entry_date DESC);

CREATE TABLE IF NOT EXISTS farm_workers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  farm_id INT NOT NULL REFERENCES farms(id) ON DELETE CASCADE,
  name VARCHAR(100) NOT NULL,
  mobile VARCHAR(20),
  role_tag VARCHAR(20)
    CHECK (role_tag IS NULL OR role_tag IN ('Harvesting', 'Spraying', 'Plucking', 'General')),
  payment_cycle VARCHAR(10) NOT NULL DEFAULT 'WEEKLY'
    CHECK (payment_cycle IN ('WEEKLY', 'MONTHLY')),
  daily_wage NUMERIC(10, 2) NOT NULL CHECK (daily_wage > 0),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (farm_id, id)
);

CREATE INDEX IF NOT EXISTS farm_workers_farm_active_name_idx
  ON farm_workers (farm_id, is_active, LOWER(name));

CREATE TABLE IF NOT EXISTS worker_attendance (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  farm_id INT NOT NULL,
  worker_id UUID NOT NULL,
  date DATE NOT NULL,
  status VARCHAR(10) NOT NULL CHECK (status IN ('PRESENT', 'HALF_DAY', 'ABSENT')),
  wage_earned NUMERIC(10, 2) NOT NULL CHECK (wage_earned >= 0),
  note VARCHAR(500),
  CONSTRAINT worker_attendance_worker_farm_fk
    FOREIGN KEY (farm_id, worker_id)
    REFERENCES farm_workers (farm_id, id) ON DELETE CASCADE,
  UNIQUE (farm_id, worker_id, date)
);

CREATE INDEX IF NOT EXISTS worker_attendance_farm_date_idx
  ON worker_attendance (farm_id, date DESC);

CREATE TABLE IF NOT EXISTS worker_payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  farm_id INT NOT NULL,
  worker_id UUID NOT NULL,
  date DATE NOT NULL,
  amount NUMERIC(10, 2) NOT NULL CHECK (amount > 0),
  payment_type VARCHAR(10) NOT NULL CHECK (payment_type IN ('ADVANCE', 'SETTLEMENT')),
  payment_mode VARCHAR(4) NOT NULL CHECK (payment_mode IN ('CASH', 'UPI')),
  note VARCHAR(500),
  CONSTRAINT worker_payments_worker_farm_fk
    FOREIGN KEY (farm_id, worker_id)
    REFERENCES farm_workers (farm_id, id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS worker_payments_farm_worker_date_idx
  ON worker_payments (farm_id, worker_id, date DESC);
