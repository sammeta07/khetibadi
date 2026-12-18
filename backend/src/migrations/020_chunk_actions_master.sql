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
  ('INSIGHTS', 'Insights', 12)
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
