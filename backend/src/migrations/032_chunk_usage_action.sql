INSERT INTO chunk_actions_master (code, label, sort_order)
VALUES ('USAGE', 'Others', 13)
ON CONFLICT (code) DO NOTHING;

UPDATE chunk_actions_master
SET label = 'Others'
WHERE code = 'USAGE'
  AND label <> 'Others';

INSERT INTO chunk_actions (chunk_id, action_id)
SELECT plot.id, action.id
FROM plots plot
JOIN chunk_actions_master action
  ON action.code IN ('PLANTATION', 'FERTILIZER', 'HARVESTING', 'REPORTS', 'INSIGHTS', 'USAGE')
WHERE action.is_active
ON CONFLICT DO NOTHING;
