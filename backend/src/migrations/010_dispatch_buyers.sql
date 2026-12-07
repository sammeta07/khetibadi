CREATE TABLE IF NOT EXISTS dispatch_buyers (
  id SERIAL PRIMARY KEY,
  farm_id INT NOT NULL REFERENCES farms(id) ON DELETE CASCADE,
  company_name TEXT NOT NULL,
  location TEXT NOT NULL,
  contact_person TEXT NOT NULL,
  contact_mobile TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS dispatch_buyers_farm_company_contact_unique_idx
  ON dispatch_buyers (
    farm_id,
    LOWER(BTRIM(company_name)),
    LOWER(BTRIM(contact_person))
  );
