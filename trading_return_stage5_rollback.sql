-- Puts the Sales Orders check back in the return functions and removes the Trading additions.
DO $patch$
DECLARE r record; d text;
BEGIN
  FOR r IN SELECT p.oid FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace
            AND p.proname IN ('get_sales_return_context', 'search_returnable_invoices', 'create_sales_return_v2',
                              'insert_sales_return_attachment', 'get_sales_return_attachments',
                              'delete_sales_return_attachment', 'link_sales_return_attachments', 'reverse_sales_return')
  LOOP
    d := pg_get_functiondef(r.oid);
    IF position('PERFORM sr_guard(p_company_id)' IN d) > 0 THEN
      EXECUTE replace(d, 'PERFORM sr_guard(p_company_id)', 'PERFORM so_guard(p_company_id)');
    END IF;
  END LOOP;
  d := pg_get_functiondef('public.trg_so_returned_invoice_lock()'::regprocedure);
  IF position('sr_feature_on(OLD.company_id)' IN d) > 0 THEN
    EXECUTE replace(d, 'sr_feature_on(OLD.company_id)', 'so_feature_on(OLD.company_id)');
  END IF;
END
$patch$;
DROP FUNCTION IF EXISTS public.create_sales_return_std(uuid, integer, date, jsonb, text, text, uuid);
DROP FUNCTION IF EXISTS public.sr_guard(uuid);
DROP FUNCTION IF EXISTS public.sr_feature_on(uuid);
