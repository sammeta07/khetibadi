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

ALTER TABLE dispatch_buyers
  ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

ALTER TABLE export_dispatches
  ADD COLUMN IF NOT EXISTS buyer_id UUID
    REFERENCES dispatch_buyers(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS export_dispatches_buyer_idx
  ON export_dispatches (buyer_id)
  WHERE buyer_id IS NOT NULL;
