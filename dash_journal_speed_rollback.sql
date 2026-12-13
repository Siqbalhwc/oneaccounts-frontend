-- Back to the previous Dashboard and Journal summary functions (restored from dash_fn_backup_20261213).
DO $$
DECLARE r record;
BEGIN
  IF (SELECT count(*) FROM public.dash_fn_backup_20261213) <> 2 THEN
    RAISE EXCEPTION 'Stopped: backup table is missing or incomplete. Nothing was changed.';
  END IF;
  FOR r IN SELECT fn, def FROM public.dash_fn_backup_20261213 LOOP
    EXECUTE r.def;
  END LOOP;
END $$;
-- (the backup table dash_fn_backup_20261213 is kept)
