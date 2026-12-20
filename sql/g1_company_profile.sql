-- G1: Company profile (country, time zone, base currency)
-- Additive only. Every existing company becomes Pakistan / Asia/Karachi / PKR, exactly as it behaves today.
-- Run once in the Supabase SQL Editor. All-or-nothing (one transaction). Safe to run twice.
BEGIN;

-- Safety check: the time zone database must know Asia/Karachi
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_timezone_names WHERE name = 'Asia/Karachi') THEN
    RAISE EXCEPTION 'STOP: time zone Asia/Karachi is not available in this database';
  END IF;
END $$;

ALTER TABLE public.companies
  ADD COLUMN IF NOT EXISTS country_code       text NOT NULL DEFAULT 'PK',
  ADD COLUMN IF NOT EXISTS timezone           text NOT NULL DEFAULT 'Asia/Karachi',
  ADD COLUMN IF NOT EXISTS base_currency_code text NOT NULL DEFAULT 'PKR';

-- Guard: valid values always; only an administrator of THAT company may change them from the app;
-- the base currency is PKR-only in this release and can never change once the company has postings.
-- Fires only when one of the three new columns is inserted or changed, so every other update is untouched.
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
    -- signed-in users: administrators of this company only (SQL Editor and server routes have no user and pass)
    IF auth.uid() IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM public.user_roles ur
       WHERE ur.user_id = auth.uid() AND ur.company_id = NEW.id AND ur.role = 'admin' AND ur.is_active = true
    ) THEN
      RAISE EXCEPTION 'Only an administrator can change the regional settings';
    END IF;
    -- the base currency is fixed once the company has any posting
    IF NEW.base_currency_code IS DISTINCT FROM OLD.base_currency_code
       AND EXISTS (SELECT 1 FROM public.journal_entries je WHERE je.company_id = NEW.id) THEN
      RAISE EXCEPTION 'The base currency cannot be changed after transactions exist';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS company_profile_guard ON public.companies;
CREATE TRIGGER company_profile_guard
  BEFORE INSERT OR UPDATE ON public.companies
  FOR EACH ROW EXECUTE FUNCTION public.trg_company_profile_guard();

COMMIT;
