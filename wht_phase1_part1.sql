-- =====================================================================
-- WHT Phase 1 (part 1 of 2): tables, base cleanup, validation triggers
-- Safe to run twice. Run part 1, then part 2.
-- =====================================================================
BEGIN;

-- 1. Calculation base: only GROSS or NET remain.
--    Every existing WHT code is set to GROSS because that is how the app has always calculated.
--    (If you want Net for a code, set it in Settings > Tax after this script.)
UPDATE tax_codes
   SET wht_base = 'gross'
 WHERE tax_category_code = 'wht'
    OR (wht_base IS NOT NULL AND wht_base NOT IN ('gross','net'));

ALTER TABLE tax_codes DROP CONSTRAINT IF EXISTS tax_codes_wht_base_chk;
ALTER TABLE tax_codes ADD CONSTRAINT tax_codes_wht_base_chk
  CHECK (wht_base IS NULL OR wht_base IN ('gross','net'));

-- 2. Receipts now remember the rate that was applied
ALTER TABLE receipt_withholding ADD COLUMN IF NOT EXISTS wht_rate numeric;

-- 3. Payments now remember the tax withheld per bill (same idea as receipt_withholding)
CREATE TABLE IF NOT EXISTS payment_withholding (
  id              bigserial PRIMARY KEY,
  company_id      uuid    NOT NULL,
  payment_id      integer NOT NULL,
  bill_id         integer NOT NULL,
  wht_tax_code_id uuid    NOT NULL,
  account_id      integer NOT NULL,
  amount          numeric NOT NULL CHECK (amount >= 0),   -- 0 = bill was paid exempt from tax (remembered for edits)
  wht_rate        numeric,
  created_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS payment_withholding_payment_idx ON payment_withholding (payment_id);
CREATE INDEX IF NOT EXISTS payment_withholding_company_idx ON payment_withholding (company_id);

ALTER TABLE payment_withholding ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS payment_withholding_company_all ON payment_withholding;
CREATE POLICY payment_withholding_company_all ON payment_withholding
  FOR ALL USING (company_id = current_company_id()) WITH CHECK (company_id = current_company_id());

-- 4. Server-side check of the tax code on every receipt / payment tax row:
--    must be a WHT code of the same company. (Locked / expired codes are hidden in the pickers for NEW
--    documents only; a document that already carries a code can still be settled.)
CREATE OR REPLACE FUNCTION public.wht_validate_code() RETURNS trigger
LANGUAGE plpgsql AS $fn$
DECLARE
  v_cat text;
BEGIN
  SELECT tc.tax_category_code INTO v_cat
    FROM tax_codes tc
   WHERE tc.id = NEW.wht_tax_code_id AND tc.company_id = NEW.company_id;
  IF NOT FOUND OR v_cat IS DISTINCT FROM 'wht' THEN
    RAISE EXCEPTION 'The selected tax code is not a withholding tax code of this company.';
  END IF;
  RETURN NEW;
END;
$fn$;

DROP TRIGGER IF EXISTS trg_receipt_wht_validate ON receipt_withholding;
CREATE TRIGGER trg_receipt_wht_validate BEFORE INSERT ON receipt_withholding
  FOR EACH ROW EXECUTE FUNCTION public.wht_validate_code();

DROP TRIGGER IF EXISTS trg_payment_wht_validate ON payment_withholding;
CREATE TRIGGER trg_payment_wht_validate BEFORE INSERT ON payment_withholding
  FOR EACH ROW EXECUTE FUNCTION public.wht_validate_code();

-- 5. Patch the live receipt and reverse-payment functions with small anchored text replacements.
--    Every anchor is checked first; if one is missing the whole script stops and changes nothing.
DO $do$
DECLARE
  v_def text;
  v_cnt int;
  v_oid oid;
  v_fn  text;
  v_find text;
  v_repl text;
  v_i int;
  v_items jsonb := jsonb_build_array(
    jsonb_build_object('fn','create_receipt_transaction_pkr','find','wht_tax_code_id, account_id, amount)','repl','wht_tax_code_id, account_id, amount, wht_rate)'),
    jsonb_build_object('fn','create_receipt_transaction_pkr','find','v_wht_code, v_wht_account, v_wht);','repl','v_wht_code, v_wht_account, v_wht, NULLIF(v_allocation->>''wht_rate'','''')::numeric);'),
    jsonb_build_object('fn','update_receipt_transaction_pkr','find','wht_tax_code_id, account_id, amount)','repl','wht_tax_code_id, account_id, amount, wht_rate)'),
    jsonb_build_object('fn','update_receipt_transaction_pkr','find','v_wht_code, v_wht_account, v_wht);','repl','v_wht_code, v_wht_account, v_wht, NULLIF(v_allocation->>''wht_rate'','''')::numeric);'),
    jsonb_build_object('fn','reverse_vendor_payment_pkr','find','PERFORM undo_vendor_payment_business_effects(p_payment_id, p_company_id);','repl','PERFORM undo_vendor_payment_business_effects(p_payment_id, p_company_id); DELETE FROM payment_withholding WHERE payment_id = p_payment_id AND company_id = p_company_id;')
  );
BEGIN
  -- pass 1: check every anchor
  FOR v_i IN 0 .. jsonb_array_length(v_items) - 1 LOOP
    v_fn := v_items->v_i->>'fn';
    v_find := v_items->v_i->>'find';
    v_repl := v_items->v_i->>'repl';
    SELECT count(*) INTO v_cnt FROM pg_proc WHERE proname = v_fn AND pronamespace = 'public'::regnamespace;
    IF v_cnt <> 1 THEN RAISE EXCEPTION 'Function % has % versions (expected 1). Stopped, nothing changed.', v_fn, v_cnt; END IF;
    SELECT pg_get_functiondef(oid) INTO v_def FROM pg_proc WHERE proname = v_fn AND pronamespace = 'public'::regnamespace;
    IF position(v_repl in v_def) > 0 THEN CONTINUE; END IF;   -- already patched
    v_cnt := (length(v_def) - length(replace(v_def, v_find, ''))) / length(v_find);
    IF v_cnt <> 1 THEN RAISE EXCEPTION 'Anchor "%" found % times in % (expected 1). Stopped, nothing changed.', v_find, v_cnt, v_fn; END IF;
  END LOOP;
  -- pass 2: apply
  FOR v_i IN 0 .. jsonb_array_length(v_items) - 1 LOOP
    v_fn := v_items->v_i->>'fn';
    v_find := v_items->v_i->>'find';
    v_repl := v_items->v_i->>'repl';
    SELECT pg_get_functiondef(oid) INTO v_def FROM pg_proc WHERE proname = v_fn AND pronamespace = 'public'::regnamespace;
    IF position(v_repl in v_def) > 0 THEN CONTINUE; END IF;
    EXECUTE replace(v_def, v_find, v_repl);
  END LOOP;
END
$do$;

COMMIT;

-- Check (expect 3 rows, all true):
SELECT proname,
       CASE proname
         WHEN 'reverse_vendor_payment_pkr' THEN pg_get_functiondef(oid) LIKE '%DELETE FROM payment_withholding%'
         ELSE pg_get_functiondef(oid) LIKE '%wht_rate)%'
       END AS patched
FROM pg_proc
WHERE proname IN ('create_receipt_transaction_pkr','update_receipt_transaction_pkr','reverse_vendor_payment_pkr')
  AND pronamespace = 'public'::regnamespace;
