-- =====================================================================
-- WHT Phase 2A: Cash Purchases - flexible tax on balance payments
--   * an explicit tax amount of 0 now means "exempt" (before: 0 meant "work it out automatically")
--   * an omitted tax amount (NULL) still means "work it out at the saved rate"
--   * each balance payment remembers the effective rate it used
-- Safe to run twice. Every text anchor is checked first; if one is missing nothing changes.
-- =====================================================================
BEGIN;

ALTER TABLE cash_purchase_payments ADD COLUMN IF NOT EXISTS wht_rate numeric;

DO $do$
DECLARE
  v_def text; v_cnt int; v_fn text; v_find text; v_repl text; v_i int;
  v_items jsonb := jsonb_build_array(
    jsonb_build_object('fn','create_cash_purchase_transaction',
      'find','if coalesce(p_wht_amount, 0) > 0 then v_wht := round(p_wht_amount, 2); else',
      'repl','if p_wht_amount is not null then v_wht := round(greatest(p_wht_amount, 0), 2); else'),
    jsonb_build_object('fn','create_cash_purchase_transaction',
      'find','p_wht_amount numeric DEFAULT 0',
      'repl','p_wht_amount numeric DEFAULT NULL::numeric'),
    jsonb_build_object('fn','pay_cash_purchase_balance',
      'find','if coalesce(p_wht_amount, 0) > 0 then v_wht := round(p_wht_amount, 2); else',
      'repl','if p_wht_amount is not null then v_wht := round(greatest(p_wht_amount, 0), 2); else'),
    jsonb_build_object('fn','pay_cash_purchase_balance',
      'find','returning id into v_pay_id;',
      'repl','returning id into v_pay_id; update cash_purchase_payments set wht_rate = case when p_amount > 0 then round(v_wht * 100 / p_amount, 4) else 0 end where id = v_pay_id;'),
    jsonb_build_object('fn','edit_cash_purchase_balance_payment',
      'find','if coalesce(p_wht_amount, 0) > 0 then v_wht := round(p_wht_amount, 2); else',
      'repl','if p_wht_amount is not null then v_wht := round(greatest(p_wht_amount, 0), 2); else'),
    jsonb_build_object('fn','edit_cash_purchase_balance_payment',
      'find','set amount = p_amount, wht_amount = v_wht,',
      'repl','set amount = p_amount, wht_amount = v_wht, wht_rate = case when p_amount > 0 then round(v_wht * 100 / p_amount, 4) else 0 end,')
  );
BEGIN
  -- pass 1: check every anchor
  FOR v_i IN 0 .. jsonb_array_length(v_items) - 1 LOOP
    v_fn := v_items->v_i->>'fn'; v_find := v_items->v_i->>'find'; v_repl := v_items->v_i->>'repl';
    SELECT count(*) INTO v_cnt FROM pg_proc WHERE proname = v_fn AND pronamespace = 'public'::regnamespace;
    IF v_cnt <> 1 THEN RAISE EXCEPTION 'Function % has % versions (expected 1). Stopped, nothing changed.', v_fn, v_cnt; END IF;
    SELECT pg_get_functiondef(oid) INTO v_def FROM pg_proc WHERE proname = v_fn AND pronamespace = 'public'::regnamespace;
    IF position(v_repl in v_def) > 0 THEN CONTINUE; END IF;          -- already patched
    v_cnt := (length(v_def) - length(replace(v_def, v_find, ''))) / length(v_find);
    IF v_cnt <> 1 THEN RAISE EXCEPTION 'Anchor "%" found % times in % (expected 1). Stopped, nothing changed.', v_find, v_cnt, v_fn; END IF;
  END LOOP;
  -- pass 2: apply (each function is re-read so several edits to one function stack up)
  FOR v_i IN 0 .. jsonb_array_length(v_items) - 1 LOOP
    v_fn := v_items->v_i->>'fn'; v_find := v_items->v_i->>'find'; v_repl := v_items->v_i->>'repl';
    SELECT pg_get_functiondef(oid) INTO v_def FROM pg_proc WHERE proname = v_fn AND pronamespace = 'public'::regnamespace;
    IF position(v_repl in v_def) > 0 THEN CONTINUE; END IF;
    EXECUTE replace(v_def, v_find, v_repl);
  END LOOP;
END
$do$;

COMMIT;

-- Check (expect 3 rows, all true):
SELECT proname,
       pg_get_functiondef(oid) LIKE '%p_wht_amount is not null%' AS flexible_tax
FROM pg_proc
WHERE proname IN ('create_cash_purchase_transaction','pay_cash_purchase_balance','edit_cash_purchase_balance_payment')
  AND pronamespace = 'public'::regnamespace;
