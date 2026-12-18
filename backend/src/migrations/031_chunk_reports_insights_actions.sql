INSERT INTO chunk_actions_master (code, label, sort_order)
VALUES
  ('REPORTS', 'Reports', 11),
  ('INSIGHTS', 'Insights', 12)
ON CONFLICT (code) DO NOTHING;
