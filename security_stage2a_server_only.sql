-- =====================================================================
-- SECURITY STAGE 2A - close server-only and internal-helper functions to logged-in browsers
-- Permissions only: no function logic, no data, no form or report code changes.
--   Server-only (called only with the service key): the Group/customer portal functions, mc_setup_company,
--      recurring_generate_drafts, save_budgets, save_monthly_budgets, zz_bak_supplier_ledger.
--   Internal helpers (no caller in the app code; only other database functions call them): the *_pkr posting variants,
--      so_* / sr_* / mc_* helpers, number generators, payroll_account, get_or_create_account, ...
-- A function is LEFT OPEN (and listed in the result) if anything running as the logged-in user depends on it:
--   a function that runs as the caller, a row-level-security rule, a table check, or a column default.
-- Safe: backs up the old permissions (sec2a_fn_backup_20261214), re-checks every change, stops and undoes everything
--       if a check fails. Safe to run twice. Undo: security_stage2a_server_only_rollback.sql
-- Stage 2B (company check on the ~50 functions the screens call) comes separately.
-- =====================================================================

CREATE TABLE IF NOT EXISTS public.sec2a_fn_backup_20261214 (
  fn text PRIMARY KEY, auth_exec boolean, svc_exec boolean, saved_at timestamptz NOT NULL DEFAULT now());
ALTER TABLE public.sec2a_fn_backup_20261214 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.sec2a_fn_backup_20261214 FROM PUBLIC;
CREATE TABLE IF NOT EXISTS public.sec2a_skipped_20261214 (fn text, reason text);
ALTER TABLE public.sec2a_skipped_20261214 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.sec2a_skipped_20261214 FROM PUBLIC;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    EXECUTE 'REVOKE ALL ON public.sec2a_fn_backup_20261214 FROM anon';
    EXECUTE 'REVOKE ALL ON public.sec2a_skipped_20261214 FROM anon';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    EXECUTE 'REVOKE ALL ON public.sec2a_fn_backup_20261214 FROM authenticated';
    EXECUTE 'REVOKE ALL ON public.sec2a_skipped_20261214 FROM authenticated';
  END IF;
END $$;

DO $$
DECLARE
  r record; reason text; n_done int := 0; auth_before boolean;
  names text[] := ARRAY[
    -- server-only (service key)
    'portal_balance','portal_claim_cancel','portal_claim_create','portal_claim_list','portal_create_connect_code',
    'portal_disconnect_by_company','portal_disconnect_by_owner','portal_group_metrics','portal_log','portal_log_access',
    'portal_open_items','portal_opening_due','portal_owns_invoice','portal_party_balances','portal_register_fail',
    'portal_register_success','portal_session','portal_statement','portal_stock_report','portal_usable',
    'mc_setup_company','recurring_generate_drafts','save_budgets','save_monthly_budgets','zz_bak_supplier_ledger',
    -- internal helpers (no caller in the app code)
    'cash_purchase_cash_account','cash_purchase_validate_items','create_bill_transaction_pkr','create_invoice_transaction_pkr',
    'update_bill_transaction_pkr','update_invoice_transaction_pkr','get_next_bill_no_for_date','get_next_invoice_no_for_date',
    'get_next_receipt_seq','get_or_create_account','journal_entry_is_manual','mc_check_foreign_doc','mc_feature_on',
    'mc_has_foreign_activity','mc_stamp_document','next_bill_no','payroll_account','sales_orders_setup',
    'so_check_customer_wht','so_check_stock','so_feature_on','so_has_live_invoices','so_item_invoiced_qty',
    'so_reserved_qty','so_save_lines','sr_feature_on','sr_invoice_has_automation','sr_returned_amounts','sr_returned_qty'];
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated')
     OR NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    RAISE EXCEPTION 'Stopped: expected roles authenticated and service_role were not found. Nothing was changed.';
  END IF;
  TRUNCATE public.sec2a_skipped_20261214;

  FOR r IN
    SELECT p.oid, p.proname, format('%I.%I(%s)', n.nspname, p.proname, pg_get_function_identity_arguments(p.oid)) AS sig
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.prokind = 'f' AND p.proname = ANY (names)
  LOOP
    reason := NULL;
    IF EXISTS (SELECT 1 FROM pg_proc q JOIN pg_namespace qn ON qn.oid = q.pronamespace
                WHERE qn.nspname = 'public' AND NOT q.prosecdef AND q.oid <> r.oid AND q.prosrc ILIKE '%' || r.proname || '(%') THEN
      reason := 'used by a function that runs as the logged-in user';
    ELSIF EXISTS (SELECT 1 FROM pg_policy pol
                   WHERE position(r.proname || '(' IN COALESCE(pg_get_expr(pol.polqual, pol.polrelid), '') || ' ' ||
                                                      COALESCE(pg_get_expr(pol.polwithcheck, pol.polrelid), '')) > 0) THEN
      reason := 'used inside a row-level-security rule';
    ELSIF EXISTS (SELECT 1 FROM pg_constraint c WHERE c.contype = 'c' AND position(r.proname || '(' IN pg_get_constraintdef(c.oid)) > 0) THEN
      reason := 'used inside a table check';
    ELSIF EXISTS (SELECT 1 FROM pg_attrdef d WHERE position(r.proname || '(' IN pg_get_expr(d.adbin, d.adrelid)) > 0) THEN
      reason := 'used as a column default';
    END IF;
    IF reason IS NOT NULL THEN
      INSERT INTO public.sec2a_skipped_20261214 VALUES (r.sig, reason);
      CONTINUE;
    END IF;

    auth_before := has_function_privilege('authenticated', r.oid, 'EXECUTE');
    INSERT INTO public.sec2a_fn_backup_20261214 (fn, auth_exec, svc_exec)
    VALUES (r.sig, auth_before, has_function_privilege('service_role', r.oid, 'EXECUTE'))
    ON CONFLICT (fn) DO NOTHING;

    EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM authenticated', r.sig);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', r.sig);

    IF has_function_privilege('authenticated', r.oid, 'EXECUTE') THEN
      RAISE EXCEPTION 'Stopped: % is still open to logged-in browsers. Nothing was changed.', r.sig;
    END IF;
    IF NOT has_function_privilege('service_role', r.oid, 'EXECUTE') THEN
      RAISE EXCEPTION 'Stopped: server routes would lose access to %. Nothing was changed.', r.sig;
    END IF;
    n_done := n_done + 1;
  END LOOP;

  IF n_done < 5 THEN
    RAISE EXCEPTION 'Stopped: only % functions were found, far fewer than expected. Nothing was changed.', n_done;
  END IF;
  RAISE NOTICE 'Closed % functions to logged-in browsers.', n_done;
END $$;

-- Result
SELECT 'closed to logged-in browsers' AS what, count(*)::text AS detail FROM public.sec2a_fn_backup_20261214
UNION ALL
SELECT 'LEFT OPEN: ' || reason, fn FROM public.sec2a_skipped_20261214
UNION ALL
SELECT 'still runnable by logged-in users (checked list)', p.proname::text
FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public' AND p.prokind = 'f' AND p.proname LIKE 'portal\_%' ESCAPE '\' AND has_function_privilege('authenticated', p.oid, 'EXECUTE')
ORDER BY 1, 2;
