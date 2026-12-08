-- =====================================================================
-- SALES ORDERS - Stage 3B : the order follows the returns of its invoices
-- Problem found: returning PART of an invoice left the order showing "Fully invoiced" with nothing pending.
-- Now: quantity invoiced on an order = quantity invoiced - quantity returned (an invoice returned in full still counts as 0).
--   * A partial return gives the returned quantity back to the order: it becomes "Partly invoiced" again,
--     the quantity is pending again and the stock for it is held again for the customer.
--   * Run this AFTER sales_order_stage3.sql.  Replaces three functions of the feature; nothing else is touched.
-- Safe to run twice.  Undo: run sales_order_stage2.sql again (it restores the older versions).
-- =====================================================================

CREATE OR REPLACE FUNCTION public.so_item_invoiced_qty(p_item_id integer)
RETURNS numeric
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $$
  SELECT COALESCE(SUM(GREATEST(ii.qty - sr_returned_qty(ii.id), 0)), 0)
  FROM invoice_items ii JOIN invoices v ON v.id = ii.invoice_id
  WHERE ii.so_item_id = p_item_id AND v.deleted_at IS NULL AND v.status <> 'Returned';
$$;

CREATE OR REPLACE FUNCTION public.list_sales_orders(p_company_id uuid, p_limit integer DEFAULT 1000, p_offset integer DEFAULT 0)
RETURNS TABLE (id integer, so_no text, customer_id integer, customer_name text, order_date date,
               delivery_date date, status text, total numeric, invoiced_total numeric,
               progress text, reference text, created_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $$
BEGIN
  IF auth.uid() IS NOT NULL AND p_company_id IS DISTINCT FROM current_company_id() THEN
    RAISE EXCEPTION 'Access denied: company mismatch.';
  END IF;
  RETURN QUERY
  SELECT o.id, o.so_no, o.customer_id, c.name, o.order_date, o.delivery_date, o.status, o.total,
         COALESCE(iv.t, 0)::numeric,
         (CASE WHEN COALESCE(pr.invoiced, 0) <= 0 THEN 'Not invoiced'
               WHEN COALESCE(pr.pending, 0) <= 0 THEN 'Fully invoiced'
               ELSE 'Partly invoiced' END)::text,
         o.reference, o.created_at
  FROM sales_orders o
  LEFT JOIN customers c ON c.id = o.customer_id AND c.company_id = o.company_id
  LEFT JOIN LATERAL (
    SELECT SUM(GREATEST(i.qty - COALESCE(x.q, 0), 0)) AS pending, SUM(LEAST(i.qty, COALESCE(x.q, 0))) AS invoiced
    FROM sales_order_items i
    LEFT JOIN LATERAL (
      SELECT SUM(GREATEST(ii.qty - sr_returned_qty(ii.id), 0)) AS q FROM invoice_items ii JOIN invoices v ON v.id = ii.invoice_id
      WHERE ii.so_item_id = i.id AND v.deleted_at IS NULL AND v.status <> 'Returned') x ON TRUE
    WHERE i.sales_order_id = o.id) pr ON TRUE
  LEFT JOIN LATERAL (
    SELECT SUM(v.total - COALESCE(v.returned_amount, 0)) AS t FROM invoices v
    WHERE v.so_id = o.id AND v.deleted_at IS NULL AND v.status <> 'Returned') iv ON TRUE
  WHERE o.company_id = p_company_id AND o.deleted_at IS NULL
  ORDER BY o.order_date DESC, o.id DESC
  LIMIT GREATEST(COALESCE(p_limit, 1000), 1) OFFSET GREATEST(COALESCE(p_offset, 0), 0);
END;
$$;

CREATE OR REPLACE FUNCTION public.get_sales_order(p_company_id uuid, p_so_id integer)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $$
DECLARE v_o sales_orders; v_items jsonb; v_cust jsonb; v_inv jsonb; v_pending numeric; v_invoiced numeric; v_progress text;
BEGIN
  IF auth.uid() IS NOT NULL AND p_company_id IS DISTINCT FROM current_company_id() THEN
    RAISE EXCEPTION 'Access denied: company mismatch.';
  END IF;
  SELECT * INTO v_o FROM sales_orders WHERE id = p_so_id AND company_id = p_company_id AND deleted_at IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'Sales order not found.'; END IF;

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
           'id', i.id, 'line_no', i.line_no, 'product_id', i.product_id, 'product_name', p.name,
           'description', i.description, 'qty', i.qty, 'unit_price', i.unit_price,
           'line_amount', i.line_amount, 'tax_code_id', i.tax_code_id, 'tax_rate', i.tax_rate,
           'tax_amount', i.tax_amount, 'total', i.total,
           'invoiced_qty', LEAST(i.qty, so_item_invoiced_qty(i.id)),
           'pending_qty', GREATEST(i.qty - so_item_invoiced_qty(i.id), 0),
           'stock_on_hand', p.qty_on_hand,
           'cost_price', p.cost_price,
           'reserved_others', CASE WHEN i.product_id IS NULL THEN 0 ELSE so_reserved_qty(p_company_id, i.product_id, p_so_id) END,
           'available', CASE WHEN i.product_id IS NULL THEN NULL ELSE p.qty_on_hand - so_reserved_qty(p_company_id, i.product_id, p_so_id) END
         ) ORDER BY i.line_no, i.id), '[]'::jsonb)
    INTO v_items
  FROM sales_order_items i
  LEFT JOIN products p ON p.id = i.product_id AND p.company_id = i.company_id
  WHERE i.sales_order_id = p_so_id AND i.company_id = p_company_id;

  SELECT COALESCE(SUM(GREATEST(i.qty - so_item_invoiced_qty(i.id), 0)), 0), COALESCE(SUM(LEAST(i.qty, so_item_invoiced_qty(i.id))), 0)
    INTO v_pending, v_invoiced FROM sales_order_items i WHERE i.sales_order_id = p_so_id AND i.company_id = p_company_id;
  v_progress := CASE WHEN v_invoiced <= 0 THEN 'Not invoiced' WHEN v_pending <= 0 THEN 'Fully invoiced' ELSE 'Partly invoiced' END;

  SELECT COALESCE(jsonb_agg(jsonb_build_object('id', v.id, 'invoice_no', v.invoice_no, 'date', v.date,
           'total', v.total, 'status', v.status, 'returned_amount', COALESCE(v.returned_amount, 0)) ORDER BY v.id), '[]'::jsonb)
    INTO v_inv FROM invoices v WHERE v.so_id = p_so_id AND v.company_id = p_company_id AND v.deleted_at IS NULL;

  SELECT jsonb_build_object('id', c.id, 'code', c.code, 'name', c.name, 'phone', c.phone)
    INTO v_cust FROM customers c WHERE c.id = v_o.customer_id AND c.company_id = p_company_id;

  RETURN jsonb_build_object(
    'order', to_jsonb(v_o), 'customer', COALESCE(v_cust, '{}'::jsonb),
    'items', v_items, 'invoices', v_inv, 'progress', v_progress);
END;
$$;

SELECT 'stage 3b' AS kind, 'ok' AS n;
