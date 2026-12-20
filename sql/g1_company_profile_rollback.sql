-- Rolls back G1. Removes the guard and the three columns (the values in them are lost).
BEGIN;
DROP TRIGGER IF EXISTS company_profile_guard ON public.companies;
DROP FUNCTION IF EXISTS public.trg_company_profile_guard();
ALTER TABLE public.companies
  DROP COLUMN IF EXISTS country_code,
  DROP COLUMN IF EXISTS timezone,
  DROP COLUMN IF EXISTS base_currency_code;
COMMIT;
