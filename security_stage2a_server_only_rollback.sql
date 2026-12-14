-- Gives logged-in users back the access recorded in sec2a_fn_backup_20261214 (run only if something stopped working).
DO $$
DECLARE r record;
BEGIN
  IF to_regclass('public.sec2a_fn_backup_20261214') IS NULL THEN
    RAISE EXCEPTION 'Stopped: backup table not found. Nothing was changed.';
  END IF;
  FOR r IN SELECT * FROM public.sec2a_fn_backup_20261214 LOOP
    IF r.auth_exec THEN EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated', r.fn); END IF;
  END LOOP;
END $$;
-- (the backup table is kept)
