-- Rolls G1b back: base currency is PKR-only again (same function text as g1_company_profile.sql).
-- NOTE: a company already set to AED/SAR/BDT keeps that value; set it back first if you roll back:
--   UPDATE companies SET base_currency_code='PKR' WHERE base_currency_code <> 'PKR';  (only for companies without postings)
BEGIN;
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
  IF NEW.base_currency_code <> 'PKR' THEN
    RAISE EXCEPTION 'Only PKR can be the base currency in this release';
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
COMMIT;
