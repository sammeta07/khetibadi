CREATE TEMP TABLE supervisor_role_constraints (
  table_name TEXT NOT NULL,
  constraint_name TEXT NOT NULL,
  definition TEXT NOT NULL,
  was_validated BOOLEAN NOT NULL
) ON COMMIT DROP;

DO $$
DECLARE
  target_table TEXT;
  role_constraint RECORD;
  role_default TEXT;
  table_oid REGCLASS;
BEGIN
  FOREACH target_table IN ARRAY ARRAY['users', 'farm_members', 'farm_invitations']
  LOOP
    table_oid := to_regclass(format('%I.%I', current_schema(), target_table));
    IF table_oid IS NULL OR NOT EXISTS (
      SELECT 1
      FROM information_schema.columns
      WHERE table_schema = current_schema()
        AND table_name = target_table
        AND column_name = 'role'
    ) THEN
      CONTINUE;
    END IF;

    FOR role_constraint IN
      SELECT conname, pg_get_constraintdef(oid) AS definition, convalidated
      FROM pg_constraint
      WHERE conrelid = table_oid
        AND contype = 'c'
        AND pg_get_constraintdef(oid) LIKE '%LEADER%'
    LOOP
      INSERT INTO pg_temp.supervisor_role_constraints
        (table_name, constraint_name, definition, was_validated)
      VALUES
        (target_table, role_constraint.conname, role_constraint.definition, role_constraint.convalidated);
      EXECUTE format(
        'ALTER TABLE %I.%I DROP CONSTRAINT %I',
        current_schema(),
        target_table,
        role_constraint.conname
      );
    END LOOP;

    SELECT pg_get_expr(defaults.adbin, defaults.adrelid)
    INTO role_default
    FROM pg_attrdef defaults
    JOIN pg_attribute columns
      ON columns.attrelid = defaults.adrelid
     AND columns.attnum = defaults.adnum
    WHERE defaults.adrelid = table_oid
      AND columns.attname = 'role';

    IF role_default IS NOT NULL AND role_default LIKE '%LEADER%' THEN
      EXECUTE format(
        'ALTER TABLE %I.%I ALTER COLUMN role SET DEFAULT %s',
        current_schema(),
        target_table,
        replace(role_default, 'LEADER', 'SUPERVISOR')
      );
    END IF;

    EXECUTE format(
      'UPDATE %I.%I SET role = $1 WHERE role = $2',
      current_schema(),
      target_table
    )
    USING 'SUPERVISOR', 'LEADER';
  END LOOP;

  FOR role_constraint IN
    SELECT table_name, constraint_name, definition, was_validated
    FROM pg_temp.supervisor_role_constraints
  LOOP
    EXECUTE format(
      'ALTER TABLE %I.%I ADD CONSTRAINT %I %s%s',
      current_schema(),
      role_constraint.table_name,
      role_constraint.constraint_name,
      replace(role_constraint.definition, 'LEADER', 'SUPERVISOR'),
      CASE WHEN role_constraint.was_validated THEN '' ELSE ' NOT VALID' END
    );
  END LOOP;
END
$$;
