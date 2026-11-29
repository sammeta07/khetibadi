ALTER TABLE users
  ADD COLUMN IF NOT EXISTS password_hash TEXT,
  ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT TRUE;

ALTER TABLE users ALTER COLUMN password_hash DROP NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS users_email_case_insensitive_unique_idx
  ON users (LOWER(email))
  WHERE email IS NOT NULL;

ALTER TABLE farms
  ADD COLUMN IF NOT EXISTS total_area NUMERIC(12, 2);

CREATE TABLE IF NOT EXISTS farm_members (
  id SERIAL PRIMARY KEY,
  farm_id INT NOT NULL REFERENCES farms(id) ON DELETE CASCADE,
  user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role VARCHAR(16) NOT NULL CHECK (role IN ('OWNER', 'LEADER', 'WORKER')),
  invited_by INT REFERENCES users(id) ON DELETE SET NULL,
  joined_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  UNIQUE (farm_id, user_id)
);

INSERT INTO farm_members (farm_id, user_id, role, invited_by, is_active)
SELECT id, owner_id, 'OWNER', owner_id, TRUE
FROM farms
ON CONFLICT (farm_id, user_id) DO UPDATE
SET role = 'OWNER', is_active = TRUE;

INSERT INTO farm_members (farm_id, user_id, role, invited_by, joined_at, is_active)
SELECT fw.farm_id, fw.worker_id, 'WORKER', f.owner_id, fw.assigned_at, fw.is_active
FROM farm_workers fw
JOIN farms f ON f.id = fw.farm_id
ON CONFLICT (farm_id, user_id) DO NOTHING;

CREATE INDEX IF NOT EXISTS farm_members_user_active_idx
  ON farm_members (user_id, is_active, role);

CREATE TABLE IF NOT EXISTS farm_invitations (
  id SERIAL PRIMARY KEY,
  farm_id INT NOT NULL REFERENCES farms(id) ON DELETE CASCADE,
  invited_by INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  invitee_email VARCHAR(150) NOT NULL,
  role VARCHAR(16) NOT NULL CHECK (role IN ('LEADER', 'WORKER')),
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

CREATE INDEX IF NOT EXISTS farm_invitations_farm_status_idx
  ON farm_invitations (farm_id, status, created_at DESC);

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = current_schema()
      AND table_name = 'plots'
      AND column_name = 'plot_code'
  ) AND NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = current_schema()
      AND table_name = 'plots'
      AND column_name = 'chunk_code'
  ) THEN
    ALTER TABLE plots RENAME COLUMN plot_code TO chunk_code;
  END IF;
END $$;

ALTER TABLE plots
  ADD COLUMN IF NOT EXISTS area_size NUMERIC(12, 2),
  ADD COLUMN IF NOT EXISTS notes TEXT,
  ADD COLUMN IF NOT EXISTS created_by INT REFERENCES users(id) ON DELETE SET NULL;

DO $$
BEGIN
  IF to_regclass('daily_fertilizer_entries') IS NULL
     AND to_regclass('daily_entries') IS NOT NULL THEN
    ALTER TABLE daily_entries RENAME TO daily_fertilizer_entries;
  END IF;
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = current_schema()
      AND table_name = 'daily_fertilizer_entries'
      AND column_name = 'plot_id'
  ) AND NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = current_schema()
      AND table_name = 'daily_fertilizer_entries'
      AND column_name = 'chunk_id'
  ) THEN
    ALTER TABLE daily_fertilizer_entries RENAME COLUMN plot_id TO chunk_id;
  END IF;
END $$;

ALTER INDEX IF EXISTS daily_entries_farm_date_idx
  RENAME TO daily_fertilizer_entries_farm_date_idx;

CREATE TABLE IF NOT EXISTS daily_fertilizer_entries (
  id SERIAL PRIMARY KEY,
  farm_id INT NOT NULL REFERENCES farms(id) ON DELETE CASCADE,
  chunk_id INT NOT NULL REFERENCES plots(id) ON DELETE CASCADE,
  fertilizer_id INT REFERENCES fertilizers(id) ON DELETE SET NULL,
  entered_by INT NOT NULL REFERENCES users(id),
  entry_date DATE NOT NULL DEFAULT CURRENT_DATE,
  quantity NUMERIC(10, 2) NOT NULL DEFAULT 0,
  unit VARCHAR(20) NOT NULL DEFAULT 'kg',
  notes TEXT,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS daily_fertilizer_entries_farm_date_idx
  ON daily_fertilizer_entries (farm_id, entry_date DESC);

CREATE TABLE IF NOT EXISTS chunk_plantations (
  id SERIAL PRIMARY KEY,
  chunk_id INT NOT NULL REFERENCES plots(id) ON DELETE CASCADE,
  farm_id INT NOT NULL REFERENCES farms(id) ON DELETE CASCADE,
  plant_name VARCHAR(100) NOT NULL,
  plant_category VARCHAR(16) NOT NULL
    CHECK (plant_category IN ('TREE', 'PLANT', 'CROP')),
  plant_count INT NOT NULL CHECK (plant_count >= 0),
  expected_yield_type VARCHAR(16) NOT NULL
    CHECK (expected_yield_type IN ('FRUIT', 'FLOWER', 'VEGETABLE', 'OTHER')),
  expected_yield_qty NUMERIC(12, 2) NOT NULL CHECK (expected_yield_qty >= 0),
  expected_yield_unit VARCHAR(20) NOT NULL,
  planted_date DATE,
  created_by INT NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS chunk_plantations_farm_chunk_idx
  ON chunk_plantations (farm_id, chunk_id);
