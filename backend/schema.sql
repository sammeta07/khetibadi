-- Fresh-install reference schema. Existing databases must use versioned migrations.
CREATE TABLE IF NOT EXISTS users (
  id SERIAL PRIMARY KEY,
  name VARCHAR(100) NOT NULL,
  email VARCHAR(150) NOT NULL,
  mobile VARCHAR(15) NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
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
  role VARCHAR(16) NOT NULL CHECK (role IN ('OWNER', 'LEADER', 'WORKER')),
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

CREATE TABLE IF NOT EXISTS chunk_plantations (
  id SERIAL PRIMARY KEY,
  chunk_id INT NOT NULL REFERENCES plots(id) ON DELETE CASCADE,
  farm_id INT NOT NULL REFERENCES farms(id) ON DELETE CASCADE,
  plant_name VARCHAR(100) NOT NULL,
  plant_category VARCHAR(16) NOT NULL CHECK (plant_category IN ('TREE', 'PLANT', 'CROP')),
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

CREATE TABLE IF NOT EXISTS fertilizers (
  id SERIAL PRIMARY KEY,
  farm_id INT NOT NULL REFERENCES farms(id) ON DELETE CASCADE,
  name VARCHAR(100) NOT NULL,
  default_unit VARCHAR(20) NOT NULL DEFAULT 'kg',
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
  quantity NUMERIC(10, 2) NOT NULL DEFAULT 0,
  unit VARCHAR(20) NOT NULL DEFAULT 'kg',
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS daily_fertilizer_entries_farm_date_idx
  ON daily_fertilizer_entries (farm_id, entry_date DESC);
