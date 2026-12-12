-- Back to the previous aging functions (restored from the backup table taken by aging_advance_dating.sql).
DO $$
DECLARE r record;
BEGIN
  IF (SELECT count(*) FROM public.aging_fn_backup_20261212) <> 4 THEN
    RAISE EXCEPTION 'Stopped: backup table is missing or incomplete. Nothing was changed.';
  END IF;
  FOR r IN SELECT fn, def FROM public.aging_fn_backup_20261212 ORDER BY (fn LIKE '%\_fc') LOOP
    EXECUTE r.def;
  END LOOP;
END $$;
DROP FUNCTION IF EXISTS public.supplier_advance_lines_asof(uuid, date);
DROP FUNCTION IF EXISTS public.customer_advance_lines_asof(uuid, date);
-- (the backup table aging_fn_backup_20261212 is kept)
