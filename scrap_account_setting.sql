-- Remember the scrap account chosen on a sales return. Safe to run again.
CREATE OR REPLACE FUNCTION public.set_return_scrap_account(p_company_id uuid, p_account_id integer)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF auth.uid() IS NOT NULL AND p_company_id IS DISTINCT FROM current_company_id() THEN RAISE EXCEPTION 'Not allowed for this company.'; END IF;
  PERFORM sr_guard(p_company_id);
  IF NOT EXISTS (SELECT 1 FROM accounts WHERE id = p_account_id AND company_id = p_company_id AND type = 'Expense') THEN
    RAISE EXCEPTION 'Please choose an expense account of this company.'; END IF;
  INSERT INTO sales_order_settings (company_id) VALUES (p_company_id) ON CONFLICT (company_id) DO NOTHING;
  UPDATE sales_order_settings SET scrap_account_id = p_account_id, updated_at = now() WHERE company_id = p_company_id;
END $$;
REVOKE ALL ON FUNCTION public.set_return_scrap_account(uuid, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_return_scrap_account(uuid, integer) TO authenticated;
SELECT 'scrap account setting ok' AS result;
