DROP FUNCTION IF EXISTS public.get_product_stock_summary(bigint[]);
CREATE FUNCTION public.get_product_stock_summary(p_product_ids bigint[])
RETURNS TABLE(product_id bigint, inflow numeric, outflow numeric)
LANGUAGE sql STABLE
SET search_path = public
AS $$
  SELECT m.product_id::bigint,
         COALESCE(SUM(CASE WHEN COALESCE(m.qty,0) > 0 THEN m.qty ELSE 0 END), 0),
         COALESCE(SUM(CASE WHEN COALESCE(m.qty,0) > 0 THEN 0 ELSE ABS(COALESCE(m.qty,0)) END), 0)
    FROM stock_moves m
   WHERE m.company_id = current_company_id() AND m.product_id = ANY(p_product_ids)
   GROUP BY m.product_id;
$$;
GRANT EXECUTE ON FUNCTION public.get_product_stock_summary(bigint[]) TO authenticated;
