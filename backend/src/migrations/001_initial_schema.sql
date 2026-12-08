CREATE TABLE IF NOT EXISTS users (
  id SERIAL PRIMARY KEY,
  name VARCHAR(100) NOT NULL,
  mobile VARCHAR(15) UNIQUE NOT NULL,
  email VARCHAR(150) UNIQUE,
  auth_subject VARCHAR(255) UNIQUE,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

ALTER TABLE users ADD COLUMN IF NOT EXISTS auth_subject VARCHAR(255);
CREATE UNIQUE INDEX IF NOT EXISTS users_auth_subject_unique_idx
  ON users(auth_subject)
  WHERE auth_subject IS NOT NULL;

CREATE TABLE IF NOT EXISTS farms (
  id SERIAL PRIMARY KEY,
  owner_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  farm_name VARCHAR(150) NOT NULL,
  location VARCHAR(150),
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS farm_workers (
  id SERIAL PRIMARY KEY,
  farm_id INT NOT NULL REFERENCES farms(id) ON DELETE CASCADE,
  worker_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  assigned_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(farm_id, worker_id)
);

CREATE TABLE IF NOT EXISTS plots (
  id SERIAL PRIMARY KEY,
  farm_id INT NOT NULL REFERENCES farms(id) ON DELETE CASCADE,
  plot_code VARCHAR(50) NOT NULL,
  UNIQUE(farm_id, plot_code)
);

CREATE TABLE IF NOT EXISTS fertilizers (
  id SERIAL PRIMARY KEY,
  farm_id INT NOT NULL REFERENCES farms(id) ON DELETE CASCADE,
  name VARCHAR(100) NOT NULL,
  default_unit VARCHAR(20) NOT NULL DEFAULT 'kg',
  total_quantity NUMERIC(12, 2) NOT NULL DEFAULT 0,
  UNIQUE(farm_id, name)
);

CREATE TABLE IF NOT EXISTS daily_entries (
  id SERIAL PRIMARY KEY,
  farm_id INT NOT NULL REFERENCES farms(id) ON DELETE CASCADE,
  plot_id INT NOT NULL REFERENCES plots(id) ON DELETE CASCADE,
  fertilizer_id INT REFERENCES fertilizers(id) ON DELETE SET NULL,
  entered_by INT NOT NULL REFERENCES users(id),
  entry_date DATE NOT NULL DEFAULT CURRENT_DATE,
  quantity NUMERIC(10, 2) NOT NULL DEFAULT 0,
  unit VARCHAR(20) NOT NULL DEFAULT 'kg',
  notes TEXT,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS daily_entries_farm_date_idx
  ON daily_entries(farm_id, entry_date DESC);

CREATE INDEX IF NOT EXISTS farm_workers_worker_idx
  ON farm_workers(worker_id, is_active);
