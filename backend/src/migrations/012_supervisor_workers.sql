DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = current_schema()
      AND table_name = 'farm_workers'
      AND column_name = 'worker_id'
  ) THEN
    IF to_regclass('farm_worker_memberships_legacy') IS NOT NULL THEN
      RAISE EXCEPTION 'Cannot preserve legacy farm_workers: farm_worker_memberships_legacy already exists.';
    END IF;
    ALTER TABLE farm_workers RENAME TO farm_worker_memberships_legacy;
  END IF;
END
$$;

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
