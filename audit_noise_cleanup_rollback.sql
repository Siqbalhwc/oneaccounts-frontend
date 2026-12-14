-- Puts the archived log rows back (same ids). The archive table is kept afterwards.
DO $$
DECLARE cols text; n int;
BEGIN
  IF to_regclass('public.data_change_logs_noise_archive_20261213') IS NULL THEN
    RAISE EXCEPTION 'Stopped: archive table not found. Nothing was changed.';
  END IF;
  SELECT string_agg(quote_ident(column_name), ', ' ORDER BY ordinal_position) INTO cols
  FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'data_change_logs';
  EXECUTE format('INSERT INTO public.data_change_logs (%1$s) OVERRIDING SYSTEM VALUE SELECT %1$s FROM public.data_change_logs_noise_archive_20261213 ON CONFLICT (id) DO NOTHING', cols);
  GET DIAGNOSTICS n = ROW_COUNT;
  RAISE NOTICE 'Restored % rows.', n;
END $$;
SELECT 'log table now' AS what, count(*)::text AS rows FROM public.data_change_logs;
