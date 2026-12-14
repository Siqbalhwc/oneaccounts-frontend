-- =====================================================================
-- CHANGE HISTORY CLEAN-UP - remove old "bookkeeping only" log rows (archived first, nothing is lost)
-- Removes ONLY rows of data_change_logs where
--    table = accounts / customers / suppliers and the ONLY thing that changed is the balance (and timestamps), or
--    table = products and the ONLY thing that changed is the stock quantity qty_on_hand (and timestamps).
-- These rows were written by the old trigger before the 1 Dec fix; the History screens already hide them.
-- NOT touched: invoices, payments, company settings or any other table; inserts, deletes, line rows; any row with a real field change.
-- Safe: every removed row is first copied to the archive table data_change_logs_noise_archive_20261213
--       (no public access), in the same statement. Stops and changes nothing if a foreign key, view or trigger
--       depends on the log table, or if the number of rows found looks wrong.
-- Safe to run twice. Undo: audit_noise_cleanup_rollback.sql
-- =====================================================================

-- ---------- 1. Archive table (same columns, closed to everyone except the database owner) ----------
CREATE TABLE IF NOT EXISTS public.data_change_logs_noise_archive_20261213 AS
  SELECT * FROM public.data_change_logs WITH NO DATA;
ALTER TABLE public.data_change_logs_noise_archive_20261213 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.data_change_logs_noise_archive_20261213 FROM PUBLIC;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    EXECUTE 'REVOKE ALL ON public.data_change_logs_noise_archive_20261213 FROM anon';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    EXECUTE 'REVOKE ALL ON public.data_change_logs_noise_archive_20261213 FROM authenticated';
  END IF;
END $$;

-- ---------- 2. Pre-checks, then move the noise rows into the archive (archive + delete in ONE statement) ----------
DO $$
DECLARE
  n_fk int; n_view int; n_trg int; n_found int; n_moved int; n_before int; n_after int;
BEGIN
  SELECT count(*) INTO n_fk FROM pg_constraint WHERE confrelid = 'public.data_change_logs'::regclass;
  SELECT count(*) INTO n_view FROM pg_depend d JOIN pg_rewrite r ON r.oid = d.objid JOIN pg_class v ON v.oid = r.ev_class
    WHERE d.refobjid = 'public.data_change_logs'::regclass AND v.oid <> d.refobjid;
  SELECT count(*) INTO n_trg FROM pg_trigger WHERE tgrelid = 'public.data_change_logs'::regclass AND NOT tgisinternal;
  IF n_fk > 0 OR n_view > 0 OR n_trg > 0 THEN
    RAISE EXCEPTION 'Stopped: the log table has % foreign key(s), % view(s), % trigger(s) tied to it. Nothing was changed.', n_fk, n_view, n_trg;
  END IF;

  SELECT count(*) INTO n_before FROM public.data_change_logs;

  SELECT count(*) INTO n_found FROM public.data_change_logs d
  WHERE d.action = 'UPDATE' AND d.old_values IS NOT NULL AND d.new_values IS NOT NULL
    AND d.parent_table IS NULL AND d.parent_id IS NULL
    AND ( (d.table_name IN ('accounts', 'customers', 'suppliers')
             AND (d.old_values - ARRAY['balance', 'updated_at', 'updated_by']) = (d.new_values - ARRAY['balance', 'updated_at', 'updated_by']))
       OR (d.table_name = 'products'
             AND (d.old_values - ARRAY['qty_on_hand', 'updated_at', 'updated_by']) = (d.new_values - ARRAY['qty_on_hand', 'updated_at', 'updated_by'])) );

  IF n_found > 40000 THEN
    RAISE EXCEPTION 'Stopped: found % rows to remove, far more than the ~25,000 expected. Nothing was changed.', n_found;
  END IF;

  WITH moved AS (
    DELETE FROM public.data_change_logs d
    WHERE d.action = 'UPDATE' AND d.old_values IS NOT NULL AND d.new_values IS NOT NULL
      AND d.parent_table IS NULL AND d.parent_id IS NULL
      AND ( (d.table_name IN ('accounts', 'customers', 'suppliers')
               AND (d.old_values - ARRAY['balance', 'updated_at', 'updated_by']) = (d.new_values - ARRAY['balance', 'updated_at', 'updated_by']))
         OR (d.table_name = 'products'
               AND (d.old_values - ARRAY['qty_on_hand', 'updated_at', 'updated_by']) = (d.new_values - ARRAY['qty_on_hand', 'updated_at', 'updated_by'])) )
    RETURNING d.*
  )
  INSERT INTO public.data_change_logs_noise_archive_20261213 SELECT * FROM moved;
  GET DIAGNOSTICS n_moved = ROW_COUNT;

  SELECT count(*) INTO n_after FROM public.data_change_logs;
  IF n_moved <> n_found OR n_after <> n_before - n_moved THEN
    RAISE EXCEPTION 'Stopped: counts do not add up (found %, archived %, before %, after %). Nothing was changed.', n_found, n_moved, n_before, n_after;
  END IF;
  RAISE NOTICE 'Archived and removed % rows (log table: % -> %).', n_moved, n_before, n_after;
END $$;

-- ---------- 3. Result ----------
SELECT 'removed (archived)'::text AS what, table_name::text AS detail, count(*)::text AS rows
FROM public.data_change_logs_noise_archive_20261213 GROUP BY table_name
UNION ALL
SELECT 'log table now', 'all tables', count(*)::text FROM public.data_change_logs
UNION ALL
SELECT 'archive total', 'all tables', count(*)::text FROM public.data_change_logs_noise_archive_20261213
ORDER BY 1, 2;
