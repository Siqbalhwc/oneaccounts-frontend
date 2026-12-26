-- Delivery C: allow PKR / AED / SAR / BDT as base currency. One transaction, safe to run twice.
BEGIN;

DO $chk$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname='trg_company_profile_guard'
                  AND (prosrc LIKE '%Only PKR can be the base currency%' OR prosrc LIKE '%Base currency must be one of%')) THEN
    RAISE EXCEPTION 'STOP: the currency rule in the database is not the one that was checked. Nothing changed.';
  END IF;
END $chk$;

CREATE OR REPLACE FUNCTION public.trg_company_profile_guard()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_catalog'
AS $$
DECLARE
  v_changed boolean;
BEGIN
  v_changed := TG_OP = 'INSERT'
    OR NEW.country_code       IS DISTINCT FROM OLD.country_code
    OR NEW.timezone           IS DISTINCT FROM OLD.timezone
    OR NEW.base_currency_code IS DISTINCT FROM OLD.base_currency_code;
  IF NOT v_changed THEN
    RETURN NEW;
  END IF;

  IF NEW.country_code !~ '^[A-Z]{2}$' THEN
    RAISE EXCEPTION 'Country code must be two capital letters';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_timezone_names WHERE name = NEW.timezone) THEN
    RAISE EXCEPTION 'Unknown time zone: %', NEW.timezone;
  END IF;
  IF NEW.base_currency_code NOT IN ('PKR', 'AED', 'SAR', 'BDT') THEN
    RAISE EXCEPTION 'Base currency must be one of PKR, AED, SAR or BDT in this release';
  END IF;

  -- Foreign currencies (multi-currency) work only for PKR companies for now
  IF TG_OP = 'UPDATE' AND NEW.base_currency_code <> 'PKR' AND NEW.base_currency_code IS DISTINCT FROM OLD.base_currency_code THEN
    IF EXISTS (SELECT 1 FROM public.company_features cf JOIN public.features f ON f.id = cf.feature_id
                WHERE cf.company_id = NEW.id AND cf.enabled AND f.code = 'multi_currency')
       OR EXISTS (SELECT 1 FROM public.customers     WHERE company_id = NEW.id AND COALESCE(NULLIF(currency_code,''),'PKR') <> 'PKR')
       OR EXISTS (SELECT 1 FROM public.suppliers     WHERE company_id = NEW.id AND COALESCE(NULLIF(currency_code,''),'PKR') <> 'PKR')
       OR EXISTS (SELECT 1 FROM public.bank_accounts WHERE company_id = NEW.id AND COALESCE(NULLIF(currency_code,''),'PKR') <> 'PKR')
    THEN
      RAISE EXCEPTION 'Turn off multi-currency and remove foreign-currency records before changing the base currency';
    END IF;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF auth.uid() IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM public.user_roles ur
       WHERE ur.user_id = auth.uid() AND ur.company_id = NEW.id AND ur.role = 'admin' AND ur.is_active = true
    ) THEN
      RAISE EXCEPTION 'Only an administrator can change the regional settings';
    END IF;
    IF NEW.base_currency_code IS DISTINCT FROM OLD.base_currency_code
       AND EXISTS (SELECT 1 FROM public.journal_entries je WHERE je.company_id = NEW.id) THEN
      RAISE EXCEPTION 'The base currency cannot be changed after transactions exist';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

-- A non-PKR company cannot hold foreign-currency customers, suppliers or bank accounts
CREATE OR REPLACE FUNCTION public.mc_guard_non_pkr_base() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public','pg_catalog' AS $fn$
BEGIN
  IF COALESCE(NULLIF(NEW.currency_code,''),'PKR') <> 'PKR'
     AND EXISTS (SELECT 1 FROM public.companies c WHERE c.id = NEW.company_id AND c.base_currency_code <> 'PKR') THEN
    RAISE EXCEPTION 'Foreign currencies are not available yet for a company whose base currency is not PKR';
  END IF;
  RETURN NEW;
END $fn$;

DROP TRIGGER IF EXISTS trg_non_pkr_base ON public.customers;
CREATE TRIGGER trg_non_pkr_base BEFORE INSERT OR UPDATE OF currency_code ON public.customers FOR EACH ROW EXECUTE FUNCTION public.mc_guard_non_pkr_base();
DROP TRIGGER IF EXISTS trg_non_pkr_base ON public.suppliers;
CREATE TRIGGER trg_non_pkr_base BEFORE INSERT OR UPDATE OF currency_code ON public.suppliers FOR EACH ROW EXECUTE FUNCTION public.mc_guard_non_pkr_base();
DROP TRIGGER IF EXISTS trg_non_pkr_base ON public.bank_accounts;
CREATE TRIGGER trg_non_pkr_base BEFORE INSERT OR UPDATE OF currency_code ON public.bank_accounts FOR EACH ROW EXECUTE FUNCTION public.mc_guard_non_pkr_base();

CREATE OR REPLACE FUNCTION public.mc_guard_feature_non_pkr() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public','pg_catalog' AS $fn$
BEGIN
  IF NEW.enabled
     AND EXISTS (SELECT 1 FROM public.features f WHERE f.id = NEW.feature_id AND f.code = 'multi_currency')
     AND EXISTS (SELECT 1 FROM public.companies c WHERE c.id = NEW.company_id AND c.base_currency_code <> 'PKR') THEN
    RAISE EXCEPTION 'Multi-currency is not available yet for a company whose base currency is not PKR';
  END IF;
  RETURN NEW;
END $fn$;

DROP TRIGGER IF EXISTS trg_non_pkr_mc_feature ON public.company_features;
CREATE TRIGGER trg_non_pkr_mc_feature BEFORE INSERT OR UPDATE ON public.company_features FOR EACH ROW EXECUTE FUNCTION public.mc_guard_feature_non_pkr();

-- Depreciation: compare the posting date with the company's today, not the database clock
DO $dep$
DECLARE r record; d text; n int := 0;
  today text := $t$(now() AT TIME ZONE COALESCE((SELECT timezone FROM public.companies WHERE id = public.current_company_id()), 'Asia/Karachi'))::date$t$;
BEGIN
  FOR r IN SELECT oid FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname='post_asset_depreciation' LOOP
    d := pg_get_functiondef(r.oid);
    IF d ~* 'p_posting_date\s*>\s*current_date' THEN
      EXECUTE regexp_replace(d, 'p_posting_date\s*>\s*current_date', 'p_posting_date > ' || today, 'gi'); n := n + 1;
    ELSIF d LIKE '%p_posting_date > (now() AT TIME ZONE%' THEN n := n + 1;
    END IF;
  END LOOP;
  IF n = 0 THEN RAISE EXCEPTION 'STOP: depreciation date check not found. Nothing changed.'; END IF;
END $dep$;

COMMIT;

SELECT 'Delivery C database step done' AS result;
