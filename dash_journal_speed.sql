-- =====================================================================
-- DASHBOARD + JOURNAL SUMMARY - speed (company checked once, not a security check on every ledger row)
-- get_dashboard_metrics and get_journal_summary now run as SECURITY DEFINER with a company guard:
--   - Dashboard: asking for another company's figures raises "Not allowed for this company." (as for the aging reports)
--   - Journal summary: asking for another company's figures returns zeros
-- Nothing else in either function changes (the live text is patched, not rewritten).
-- Safe: backs up both live functions first (table dash_fn_backup_20261213), then compares old and new for EVERY company:
--   A) as the database owner  - any difference STOPS the script and undoes everything
--   B) as a real app user of that company (what the browser sees) - differences are only LISTED in the result
-- Safe to run twice. Undo: dash_journal_speed_rollback.sql
-- Run time: up to a minute or two (it checks every company).
-- =====================================================================

-- ---------- 1. Backup of the live functions (kept from the first run only) ----------
CREATE TABLE IF NOT EXISTS public.dash_fn_backup_20261213 (
  fn text PRIMARY KEY, def text NOT NULL, saved_at timestamptz NOT NULL DEFAULT now());

DO $$
DECLARE n int;
BEGIN
  SELECT count(*) INTO n FROM pg_proc p JOIN pg_namespace ns ON ns.oid = p.pronamespace
   WHERE ns.nspname = 'public' AND p.proname IN ('get_dashboard_metrics', 'get_journal_summary');
  IF n <> 2 THEN
    RAISE EXCEPTION 'Stopped: expected exactly 1 get_dashboard_metrics and 1 get_journal_summary, found % functions. Nothing was changed.', n;
  END IF;
END $$;

INSERT INTO public.dash_fn_backup_20261213 (fn, def)
SELECT p.proname, pg_get_functiondef(p.oid)
FROM pg_proc p JOIN pg_namespace ns ON ns.oid = p.pronamespace
WHERE ns.nspname = 'public' AND p.proname IN ('get_dashboard_metrics', 'get_journal_summary')
ON CONFLICT (fn) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.dash_fix_check_20261213 (
  company text, fn text, note text, checked_at timestamptz NOT NULL DEFAULT now());

-- ---------- 2. Temporary copies of the OLD functions, used only for the comparison ----------
DO $$
DECLARE d text;
BEGIN
  SELECT def INTO d FROM public.dash_fn_backup_20261213 WHERE fn = 'get_dashboard_metrics';
  EXECUTE replace(d, 'FUNCTION public.get_dashboard_metrics(', 'FUNCTION public.zz_old_dashboard_metrics(');
  EXECUTE 'GRANT EXECUTE ON FUNCTION public.zz_old_dashboard_metrics(uuid, date, date) TO authenticated';
  SELECT def INTO d FROM public.dash_fn_backup_20261213 WHERE fn = 'get_journal_summary';
  EXECUTE replace(d, 'FUNCTION public.get_journal_summary(', 'FUNCTION public.zz_old_journal_summary(');
  EXECUTE 'GRANT EXECUTE ON FUNCTION public.zz_old_journal_summary(uuid) TO authenticated';
END $$;

-- ---------- 3. Patch the LIVE text (every anchor must be found exactly the expected number of times) ----------
CREATE OR REPLACE FUNCTION pg_temp.dj_rep(def text, old text, new text, expected int, fn text) RETURNS text
LANGUAGE plpgsql AS $f$
DECLARE n int;
BEGIN
  n := (length(def) - length(replace(def, old, ''))) / length(old);
  IF n <> expected THEN
    RAISE EXCEPTION 'Stopped: in % expected % place(s) to change but found % (looking for: %). Nothing was changed.', fn, expected, n, left(old, 70);
  END IF;
  RETURN replace(def, old, new);
END $f$;

DO $$
DECLARE d text;
BEGIN
  -- Dashboard
  SELECT pg_get_functiondef(p.oid) INTO d FROM pg_proc p JOIN pg_namespace ns ON ns.oid = p.pronamespace
   WHERE ns.nspname = 'public' AND p.proname = 'get_dashboard_metrics';
  IF position('SECURITY DEFINER' IN d) = 0 THEN
    d := pg_temp.dj_rep(d, 'LANGUAGE plpgsql',
         'LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''public''', 1, 'get_dashboard_metrics');
    d := pg_temp.dj_rep(d, 'range_start := COALESCE(p_date_from, ''1970-01-01'');',
         'IF auth.uid() IS NOT NULL AND p_company_id IS DISTINCT FROM current_company_id() THEN RAISE EXCEPTION ''Not allowed for this company.''; END IF;'
         || chr(10) || '  range_start := COALESCE(p_date_from, ''1970-01-01'');', 1, 'get_dashboard_metrics');
    EXECUTE d;
  END IF;

  -- Journal summary
  SELECT pg_get_functiondef(p.oid) INTO d FROM pg_proc p JOIN pg_namespace ns ON ns.oid = p.pronamespace
   WHERE ns.nspname = 'public' AND p.proname = 'get_journal_summary';
  IF position('SECURITY DEFINER' IN d) = 0 THEN
    d := pg_temp.dj_rep(d, 'STABLE', 'STABLE SECURITY DEFINER SET search_path TO ''public''', 1, 'get_journal_summary');
    d := pg_temp.dj_rep(d, 'je.company_id = p_company_id',
         'je.company_id = p_company_id AND (auth.uid() IS NULL OR p_company_id IS NOT DISTINCT FROM current_company_id())',
         3, 'get_journal_summary');
    EXECUTE d;
  END IF;
END $$;

-- ---------- 4. Check: old and new must agree for EVERY company ----------
DO $$
DECLARE
  c record; uids uuid[]; u uuid;
  vo jsonb; vn jsonb; jo jsonb; jn jsonb; matched boolean;
  n_ok int := 0; n_skip int := 0;
BEGIN
  TRUNCATE public.dash_fix_check_20261213;

  -- A) as the database owner: any difference stops everything
  FOR c IN SELECT id, name FROM public.companies LOOP
    IF public.zz_old_dashboard_metrics(c.id) IS DISTINCT FROM public.get_dashboard_metrics(c.id) THEN
      RAISE EXCEPTION 'Stopped: dashboard figures differ for company % . Nothing was changed.', c.name;
    END IF;
    IF public.zz_old_dashboard_metrics(c.id, current_date - 365, current_date)
         IS DISTINCT FROM public.get_dashboard_metrics(c.id, current_date - 365, current_date) THEN
      RAISE EXCEPTION 'Stopped: dashboard figures (last 12 months) differ for company % . Nothing was changed.', c.name;
    END IF;
    IF public.zz_old_journal_summary(c.id) IS DISTINCT FROM public.get_journal_summary(c.id) THEN
      RAISE EXCEPTION 'Stopped: journal summary differs for company % . Nothing was changed.', c.name;
    END IF;
  END LOOP;

  -- B) as a real app user of each company (what the browser sees): differences are listed, not blocking
  FOR c IN SELECT id, name FROM public.companies LOOP
    SELECT array_agg(user_id) INTO uids FROM public.user_roles WHERE company_id = c.id AND is_active;
    matched := false;
    IF uids IS NOT NULL THEN
      FOREACH u IN ARRAY uids LOOP
        PERFORM set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true);
        SET LOCAL ROLE authenticated;
        IF public.current_company_id() IS NOT DISTINCT FROM c.id THEN
          vo := public.zz_old_dashboard_metrics(c.id);
          vn := public.get_dashboard_metrics(c.id);
          jo := public.zz_old_journal_summary(c.id);
          jn := public.get_journal_summary(c.id);
          matched := true;
        END IF;
        RESET ROLE;
        EXIT WHEN matched;
      END LOOP;
    END IF;
    IF matched THEN
      n_ok := n_ok + 1;
      IF vo IS DISTINCT FROM vn THEN
        INSERT INTO public.dash_fix_check_20261213 (company, fn, note)
        VALUES (c.name, 'dashboard', 'browser saw ' || left(vo::text, 120) || '  | now ' || left(vn::text, 120));
      END IF;
      IF jo IS DISTINCT FROM jn THEN
        INSERT INTO public.dash_fix_check_20261213 (company, fn, note)
        VALUES (c.name, 'journal summary', 'browser saw ' || jo::text || '  | now ' || jn::text);
      END IF;
    ELSE
      n_skip := n_skip + 1;
    END IF;
  END LOOP;
  PERFORM set_config('request.jwt.claims', '', true);
  INSERT INTO public.dash_fix_check_20261213 (company, fn, note)
  VALUES ('(summary)', 'app-user checks', n_ok || ' companies compared, ' || n_skip || ' skipped (no active user)');
END $$;

-- ---------- 5. Remove the temporary comparison copies ----------
DROP FUNCTION public.zz_old_dashboard_metrics(uuid, date, date);
DROP FUNCTION public.zz_old_journal_summary(uuid);

-- ---------- 6. Result: both functions must say true; any "check" rows besides (summary) are differences to show me ----------
SELECT 'patched'::text AS kind, p.proname::text AS name,
       (pg_get_functiondef(p.oid) ILIKE '%SECURITY DEFINER%')::text AS result
FROM pg_proc p JOIN pg_namespace ns ON ns.oid = p.pronamespace
WHERE ns.nspname = 'public' AND p.proname IN ('get_dashboard_metrics', 'get_journal_summary')
UNION ALL
SELECT 'check', company || ' / ' || fn, note FROM public.dash_fix_check_20261213
ORDER BY 1, 2;
