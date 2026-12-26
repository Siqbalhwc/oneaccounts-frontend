-- Delivery C2: database functions use the company's date instead of the database clock.
-- One transaction, safe to run twice. Old versions are saved in fn_backup_c2 for undo.
BEGIN;

CREATE OR REPLACE FUNCTION public.company_today() RETURNS date
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public','pg_catalog' AS $f$
  SELECT (now() AT TIME ZONE COALESCE(
    (SELECT timezone FROM public.companies WHERE id = public.current_company_id()), 'Asia/Karachi'))::date
$f$;
GRANT EXECUTE ON FUNCTION public.company_today() TO anon, authenticated, service_role;

CREATE TABLE IF NOT EXISTS public.fn_backup_c2 (
  signature text PRIMARY KEY, definition text NOT NULL, saved_at timestamptz NOT NULL DEFAULT now());
ALTER TABLE public.fn_backup_c2 ENABLE ROW LEVEL SECURITY;   -- no policies: not readable from the app

DO $do$
DECLARE r record; d text; n int := 0;
BEGIN
  FOR r IN
    SELECT p.oid, p.oid::regprocedure::text AS sig FROM pg_proc p
     WHERE p.pronamespace = 'public'::regnamespace AND p.prokind = 'f'
       AND p.proname <> 'company_today'
       AND p.proname !~ '(deprecated|_old|^zz_)'
       AND pg_get_functiondef(p.oid) ~* '\mcurrent_date\M'
  LOOP
    d := pg_get_functiondef(r.oid);
    INSERT INTO public.fn_backup_c2(signature, definition) VALUES (r.sig, d) ON CONFLICT (signature) DO NOTHING;
    EXECUTE regexp_replace(d, '\mcurrent_date\M', 'public.company_today()', 'gi');
    n := n + 1;
  END LOOP;
  RAISE NOTICE '% functions updated', n;
END $do$;

COMMIT;

SELECT count(*) AS functions_changed, string_agg(split_part(signature, '(', 1), ', ' ORDER BY signature) AS names
FROM public.fn_backup_c2;
