-- =====================================================================
-- TRADING COMPANIES : use the item-wise Sales Return (Good / Scrap, partial, advance, WHT, Reverse return)
-- Only Trading companies (and companies that already have the Sales Orders feature) can use it.
-- Service, NGO and Construction companies are NOT changed: they keep the old full return exactly as before.
-- How: a new check (sr_guard) replaces the Sales Orders check inside the return functions. The functions are rebuilt
--      from their CURRENT live text with only that one line changed, so nothing else can drift.
-- Gate pass details stay required for Sales Orders companies only. Trading companies without Sales Orders post the
--      return through create_sales_return_std (no gate pass).  Safe to run twice.  Undo: trading_return_stage5_rollback.sql
-- =====================================================================
CREATE OR REPLACE FUNCTION public.sr_feature_on(p_company_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $$
  SELECT so_feature_on(p_company_id)
      OR EXISTS (SELECT 1 FROM companies c WHERE c.id = p_company_id AND lower(COALESCE(c.business_type, '')) = 'trading');
$$;

CREATE OR REPLACE FUNCTION public.sr_guard(p_company_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $$
BEGIN
  IF auth.uid() IS NOT NULL AND p_company_id IS DISTINCT FROM current_company_id() THEN
    RAISE EXCEPTION 'Access denied: company mismatch.';
  END IF;
  IF NOT sr_feature_on(p_company_id) THEN
    RAISE EXCEPTION 'Item-wise returns are not enabled for this company.';
  END IF;
END;
$$;

DO $patch$
DECLARE r record; d text; n integer := 0;
BEGIN
  FOR r IN SELECT p.oid, p.proname FROM pg_proc p
            WHERE p.pronamespace = 'public'::regnamespace
              AND p.proname IN ('get_sales_return_context', 'search_returnable_invoices', 'create_sales_return_v2',
                                'insert_sales_return_attachment', 'get_sales_return_attachments',
                                'delete_sales_return_attachment', 'link_sales_return_attachments', 'reverse_sales_return')
  LOOP
    d := pg_get_functiondef(r.oid);
    IF position('PERFORM so_guard(p_company_id)' IN d) > 0 THEN
      EXECUTE replace(d, 'PERFORM so_guard(p_company_id)', 'PERFORM sr_guard(p_company_id)');
      n := n + 1;
    ELSE
      RAISE NOTICE 'function % needs no change', r.proname;
    END IF;
  END LOOP;
  -- an invoice that already has item returns cannot have its lines edited (now also for Trading companies)
  d := pg_get_functiondef('public.trg_so_returned_invoice_lock()'::regprocedure);
  IF position('so_feature_on(OLD.company_id)' IN d) > 0 THEN
    EXECUTE replace(d, 'so_feature_on(OLD.company_id)', 'sr_feature_on(OLD.company_id)');
    n := n + 1;
  END IF;
  RAISE NOTICE 'functions changed: %', n;
END
$patch$;

-- Posting a return for a Trading company that does not use Sales Orders (no gate pass)
CREATE OR REPLACE FUNCTION public.create_sales_return_std(
  p_company_id uuid, p_invoice_id integer, p_return_date date, p_items jsonb,
  p_reason text, p_user_email text, p_request_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $$
BEGIN
  PERFORM sr_guard(p_company_id);
  IF so_feature_on(p_company_id) THEN
    RAISE EXCEPTION 'This company records gate pass details with every return. Please use the return form.';
  END IF;
  -- the "Recycle Scrap" account is created the first time something is scrapped
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(COALESCE(p_items, '[]'::jsonb)) e WHERE e->>'disp' = 'scrap') THEN
    PERFORM sales_orders_setup(p_company_id);
  END IF;
  RETURN create_sales_return_v2(p_company_id, p_invoice_id, p_return_date, p_items,
                                COALESCE(p_reason, ''), COALESCE(NULLIF(p_user_email, ''), 'system'), p_request_id);
END;
$$;
GRANT EXECUTE ON FUNCTION public.create_sales_return_std(uuid, integer, date, jsonb, text, text, uuid) TO authenticated;

SELECT 'trading return' AS kind,
       (SELECT count(*) FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname IN ('sr_guard', 'sr_feature_on', 'create_sales_return_std'))::text AS new_functions,
       (SELECT count(*) FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND pg_get_functiondef(oid) LIKE '%sr_guard(p_company_id)%'
          AND proname <> 'create_sales_return_std')::text AS functions_using_new_check;
