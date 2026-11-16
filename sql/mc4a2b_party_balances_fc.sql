-- =====================================================================
-- OneAccounts - Multi-Currency Stage 4A-2b: Customers / Suppliers list balance in foreign currency
-- READ-ONLY. One new function; nothing existing is changed. Needs mc4a_foreign_reports.sql (4A-1) installed first.
-- Returns one row per FOREIGN customer / supplier of the company: the closing balance in its own currency.
--   customers: receivable = positive.   suppliers: payable = positive (same as the stored balance column).
-- Run once in the Supabase SQL Editor. Safe to run twice.
-- =====================================================================
BEGIN;

CREATE OR REPLACE FUNCTION public.mc_party_balances_fc(p_company_id uuid, p_kind text)
RETURNS TABLE(party_id integer, currency_code text, balance_fc numeric)
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
#variable_conflict use_column
DECLARE
  r      record;
  v_bal  numeric;
  v_role text;
BEGIN
  -- tenant guard: a logged-in browser user may only read their OWN company
  v_role := COALESCE(NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role', '');
  IF v_role = 'authenticated' AND p_company_id IS DISTINCT FROM public.current_company_id() THEN
    RETURN;
  END IF;

  IF p_kind = 'customer' THEN
    FOR r IN SELECT c.id AS pid, c.currency_code AS ccy FROM customers c
              WHERE c.company_id = p_company_id AND c.deleted_at IS NULL
                AND c.currency_code IS NOT NULL AND c.currency_code <> 'PKR' LOOP
      SELECT l.running_balance_fc INTO v_bal FROM customer_ledger_fc(p_company_id, r.pid, NULL, NULL) l ORDER BY l.seq DESC LIMIT 1;
      party_id := r.pid; currency_code := r.ccy; balance_fc := COALESCE(v_bal, 0);
      RETURN NEXT;
    END LOOP;
  ELSIF p_kind = 'supplier' THEN
    FOR r IN SELECT s.id AS pid, s.currency_code AS ccy FROM suppliers s
              WHERE s.company_id = p_company_id AND s.deleted_at IS NULL
                AND s.currency_code IS NOT NULL AND s.currency_code <> 'PKR' LOOP
      SELECT l.running_balance_fc INTO v_bal FROM supplier_ledger_fc(p_company_id, r.pid, NULL, NULL) l ORDER BY l.seq DESC LIMIT 1;
      party_id := r.pid; currency_code := r.ccy; balance_fc := -COALESCE(v_bal, 0);   -- payable shown positive
      RETURN NEXT;
    END LOOP;
  END IF;
END;
$function$;

COMMIT;
