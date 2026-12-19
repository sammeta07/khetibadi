UPDATE chunk_actions_master
SET label = 'Others'
WHERE code = 'USAGE'
  AND label <> 'Others';
