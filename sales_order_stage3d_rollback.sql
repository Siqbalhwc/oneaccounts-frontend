-- Removes the reverse function and puts back the Stage 3C Product List function. Reversed returns already made stay as they are.
DROP FUNCTION IF EXISTS public.reverse_sales_return(uuid, integer, text, text, date);
DROP FUNCTION IF EXISTS public.get_product_stock_summary(bigint[]);
CREATE FUNCTION public.get_product_stock_summary(p_product_ids bigint[])
RETURNS TABLE(product_id bigint, inflow numeric, outflow numeric, scrapped numeric)
LANGUAGE sql STABLE
SET search_path = public
AS $$
  WITH m AS (
    SELECT x.product_id, COALESCE(x.qty,0) AS qty, x.move_type, x.source_type
      FROM stock_moves x
     WHERE x.company_id = current_company_id() AND x.product_id = ANY(p_product_ids)
  ), sc AS (
    SELECT product_id, SUM(-qty) AS q FROM m
     WHERE move_type = 'scrap' AND source_type = 'sale_return' AND qty < 0 GROUP BY product_id
  ), t AS (
    SELECT product_id,
           SUM(CASE WHEN qty > 0 THEN qty ELSE 0 END) AS i,
           SUM(CASE WHEN qty > 0 THEN 0 ELSE ABS(qty) END) AS o
      FROM m GROUP BY product_id
  )
  SELECT t.product_id::bigint, COALESCE(t.i,0) - COALESCE(sc.q,0), COALESCE(t.o,0) - COALESCE(sc.q,0), COALESCE(sc.q,0)
    FROM t LEFT JOIN sc ON sc.product_id = t.product_id;
$$;
GRANT EXECUTE ON FUNCTION public.get_product_stock_summary(bigint[]) TO authenticated;
