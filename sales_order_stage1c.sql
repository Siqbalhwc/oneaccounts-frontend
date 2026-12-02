-- =====================================================================
-- SALES ORDERS - Stage 1C : stock reservation
-- Rules (agreed with Shahid):
--   * A CONFIRMED order holds (reserves) its pending quantity. Draft and Cancelled orders hold nothing.
--   * An order cannot be confirmed (or edited while confirmed) if the stock is not there:
--       available = stock on hand - stock held by OTHER confirmed orders.
--   * A normal sale cannot take stock that is held by a confirmed order.
--     To free the stock: cancel the order (or reverse the invoice and the order).
-- Only objects of the Sales Orders feature are replaced or added. The invoice kernel is not touched.
-- Safe to run twice. Undo: sales_order_stage1c_rollback.sql, then run sales_order_stage1.sql again.
-- =====================================================================

-- 1. How much stock is held by confirmed orders (Stage 2 will subtract what is already invoiced)
CREATE OR REPLACE FUNCTION public.so_reserved_qty(p_company_id uuid, p_product_id integer, p_exclude_so integer DEFAULT NULL)
RETURNS numeric
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $$
  SELECT COALESCE(SUM(i.qty), 0)
  FROM sales_order_items i
  JOIN sales_orders o ON o.id = i.sales_order_id
  WHERE i.company_id = p_company_id AND i.product_id = p_product_id
    AND o.status = 'Confirmed' AND o.deleted_at IS NULL
    AND (p_exclude_so IS NULL OR o.id <> p_exclude_so);
$$;

-- 2. The check used when an order is confirmed or changed while confirmed
CREATE OR REPLACE FUNCTION public.so_check_stock(p_company_id uuid, p_so_id integer)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $$
DECLARE
  r record; v_msgs text[] := ARRAY[]::text[]; v_held boolean := false;
BEGIN
  -- one confirmation at a time per company, so two users cannot both take the same stock
  PERFORM pg_advisory_xact_lock(hashtext('SOSTOCK:' || p_company_id::text));
  FOR r IN
    SELECT i.product_id, p.name, SUM(i.qty) AS need, p.qty_on_hand AS on_hand,
           so_reserved_qty(p_company_id, i.product_id, p_so_id) AS held
    FROM sales_order_items i
    JOIN products p ON p.id = i.product_id AND p.company_id = i.company_id
    WHERE i.sales_order_id = p_so_id AND i.company_id = p_company_id AND i.product_id IS NOT NULL
    GROUP BY i.product_id, p.name, p.qty_on_hand
    ORDER BY p.name
  LOOP
    IF r.need > r.on_hand - r.held + 0.0005 THEN
      v_msgs := v_msgs || format('%s: available %s, ordered %s (short by %s)',
                  r.name, trim_scale(round(GREATEST(r.on_hand - r.held, 0), 3)), trim_scale(round(r.need, 3)),
                  trim_scale(round(r.need - GREATEST(r.on_hand - r.held, 0), 3)));
      IF r.held > 0 THEN v_held := true; END IF;
    END IF;
  END LOOP;
  IF array_length(v_msgs, 1) > 0 THEN
    RAISE EXCEPTION 'Not enough stock to confirm this order. %.%', array_to_string(v_msgs, '; '),
      CASE WHEN v_held THEN ' Some stock is held by other confirmed orders; cancel an order to release it.' ELSE '' END;
  END IF;
END;
$$;

-- 3. Availability for the screens (form and order page)
CREATE OR REPLACE FUNCTION public.get_sales_order_availability(p_company_id uuid, p_product_ids integer[], p_exclude_so integer DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $$
BEGIN
  IF auth.uid() IS NOT NULL AND p_company_id IS DISTINCT FROM current_company_id() THEN
    RAISE EXCEPTION 'Access denied: company mismatch.';
  END IF;
  RETURN COALESCE((
    SELECT jsonb_agg(jsonb_build_object(
             'product_id', p.id, 'on_hand', p.qty_on_hand,
             'reserved_others', so_reserved_qty(p_company_id, p.id, p_exclude_so),
             'available', p.qty_on_hand - so_reserved_qty(p_company_id, p.id, p_exclude_so)))
    FROM products p
    WHERE p.company_id = p_company_id AND p.id = ANY (COALESCE(p_product_ids, ARRAY[]::integer[]))
  ), '[]'::jsonb);
END;
$$;

-- 4. Replaced Stage 1 functions (same signatures, stock check added) -----------------

CREATE OR REPLACE FUNCTION public.create_sales_order(
  p_company_id uuid, p_customer_id integer, p_order_date date, p_delivery_date date, p_items jsonb,
  p_reference text DEFAULT '', p_notes text DEFAULT '', p_user_email text DEFAULT 'system',
  p_confirm boolean DEFAULT false,
  p_wht_tax_code_id uuid DEFAULT NULL, p_wht_rate numeric DEFAULT NULL, p_wht_amount numeric DEFAULT 0,
  p_request_id uuid DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $$
DECLARE
  v_user text; v_prefix text; v_next integer; v_no text; v_id integer; v_tot jsonb; v_dup sales_orders;
BEGIN
  PERFORM so_guard(p_company_id);
  IF p_order_date IS NULL THEN RAISE EXCEPTION 'Please choose the order date.'; END IF;
  IF p_delivery_date IS NOT NULL AND p_delivery_date < p_order_date THEN
    RAISE EXCEPTION 'Delivery date cannot be before the order date.';
  END IF;
  v_user := COALESCE(NULLIF(p_user_email, ''), COALESCE(auth.uid()::text, 'system'));

  PERFORM pg_advisory_xact_lock(hashtext('SO:' || p_company_id::text));

  -- Duplicate submission (double click, retry after a slow network): return the order already created
  IF p_request_id IS NOT NULL THEN
    SELECT * INTO v_dup FROM sales_orders WHERE company_id = p_company_id AND request_id = p_request_id;
    IF FOUND THEN
      RETURN jsonb_build_object('success', true, 'duplicate', true, 'id', v_dup.id, 'so_no', v_dup.so_no,
                                'total', v_dup.total, 'status', v_dup.status);
    END IF;
  END IF;

  v_prefix := 'SO/' || to_char(p_order_date, 'YYYYMM') || '/';
  SELECT COALESCE(MAX(NULLIF(regexp_replace(substr(so_no, length(v_prefix) + 1), '\D', '', 'g'), '')::integer), 0) + 1
    INTO v_next FROM sales_orders WHERE company_id = p_company_id AND so_no LIKE v_prefix || '%';
  v_no := v_prefix || lpad(v_next::text, 4, '0');

  INSERT INTO sales_orders (company_id, so_no, customer_id, order_date, delivery_date, status, reference, notes, created_by, updated_by, request_id)
  VALUES (p_company_id, v_no, p_customer_id, p_order_date, p_delivery_date,
          CASE WHEN p_confirm THEN 'Confirmed' ELSE 'Draft' END,
          COALESCE(p_reference, ''), COALESCE(p_notes, ''), v_user, v_user, p_request_id)
  RETURNING id INTO v_id;

  v_tot := so_save_lines(p_company_id, v_id, p_items);
  PERFORM so_check_customer_wht(p_company_id, p_customer_id, p_wht_tax_code_id, p_wht_amount, (v_tot->>'total')::numeric);

  UPDATE sales_orders SET
    subtotal = (v_tot->>'subtotal')::numeric, total_tax = (v_tot->>'total_tax')::numeric, total = (v_tot->>'total')::numeric,
    wht_tax_code_id = p_wht_tax_code_id,
    wht_rate = CASE WHEN p_wht_tax_code_id IS NULL THEN NULL ELSE p_wht_rate END,
    wht_amount = CASE WHEN p_wht_tax_code_id IS NULL THEN 0 ELSE ROUND(COALESCE(p_wht_amount, 0), 2) END
  WHERE id = v_id;

  IF p_confirm THEN PERFORM so_check_stock(p_company_id, v_id); END IF;

  RETURN jsonb_build_object('success', true, 'id', v_id, 'so_no', v_no, 'total', (v_tot->>'total')::numeric,
                            'status', CASE WHEN p_confirm THEN 'Confirmed' ELSE 'Draft' END);
END;
$$;

CREATE OR REPLACE FUNCTION public.update_sales_order(
  p_company_id uuid, p_so_id integer, p_customer_id integer, p_order_date date, p_delivery_date date, p_items jsonb,
  p_reference text DEFAULT '', p_notes text DEFAULT '', p_user_email text DEFAULT 'system',
  p_confirm boolean DEFAULT NULL,
  p_wht_tax_code_id uuid DEFAULT NULL, p_wht_rate numeric DEFAULT NULL, p_wht_amount numeric DEFAULT 0)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $$
DECLARE
  v_so sales_orders; v_user text; v_tot jsonb; v_status text;
BEGIN
  PERFORM so_guard(p_company_id);
  SELECT * INTO v_so FROM sales_orders
  WHERE id = p_so_id AND company_id = p_company_id AND deleted_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Sales order not found.'; END IF;
  IF v_so.status = 'Cancelled' THEN
    RAISE EXCEPTION 'Order % is cancelled. Set it back to Draft before editing.', v_so.so_no;
  END IF;
  IF p_order_date IS NULL THEN RAISE EXCEPTION 'Please choose the order date.'; END IF;
  IF p_delivery_date IS NOT NULL AND p_delivery_date < p_order_date THEN
    RAISE EXCEPTION 'Delivery date cannot be before the order date.';
  END IF;
  v_user := COALESCE(NULLIF(p_user_email, ''), COALESCE(auth.uid()::text, 'system'));

  v_tot := so_save_lines(p_company_id, p_so_id, p_items);
  PERFORM so_check_customer_wht(p_company_id, p_customer_id, p_wht_tax_code_id, p_wht_amount, (v_tot->>'total')::numeric);

  v_status := CASE WHEN p_confirm IS NULL THEN v_so.status WHEN p_confirm THEN 'Confirmed' ELSE 'Draft' END;

  UPDATE sales_orders SET
    customer_id = p_customer_id, order_date = p_order_date, delivery_date = p_delivery_date,
    reference = COALESCE(p_reference, ''), notes = COALESCE(p_notes, ''), status = v_status,
    subtotal = (v_tot->>'subtotal')::numeric, total_tax = (v_tot->>'total_tax')::numeric, total = (v_tot->>'total')::numeric,
    wht_tax_code_id = p_wht_tax_code_id,
    wht_rate = CASE WHEN p_wht_tax_code_id IS NULL THEN NULL ELSE p_wht_rate END,
    wht_amount = CASE WHEN p_wht_tax_code_id IS NULL THEN 0 ELSE ROUND(COALESCE(p_wht_amount, 0), 2) END,
    updated_by = v_user, updated_at = now()
  WHERE id = p_so_id;

  IF v_status = 'Confirmed' THEN PERFORM so_check_stock(p_company_id, p_so_id); END IF;

  RETURN jsonb_build_object('success', true, 'id', p_so_id, 'so_no', v_so.so_no, 'total', (v_tot->>'total')::numeric, 'status', v_status);
END;
$$;

CREATE OR REPLACE FUNCTION public.set_sales_order_status(p_company_id uuid, p_so_id integer, p_status text)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $$
DECLARE v_so sales_orders;
BEGIN
  PERFORM so_guard(p_company_id);
  IF p_status NOT IN ('Draft', 'Confirmed', 'Cancelled') THEN
    RAISE EXCEPTION 'Unknown status.';
  END IF;
  SELECT * INTO v_so FROM sales_orders
  WHERE id = p_so_id AND company_id = p_company_id AND deleted_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Sales order not found.'; END IF;
  IF v_so.status = p_status THEN
    RETURN jsonb_build_object('success', true, 'status', p_status);
  END IF;
  IF p_status = 'Confirmed' THEN PERFORM so_check_stock(p_company_id, p_so_id); END IF;
  UPDATE sales_orders SET status = p_status, updated_at = now(),
         updated_by = COALESCE(auth.uid()::text, 'system')
  WHERE id = p_so_id;
  RETURN jsonb_build_object('success', true, 'status', p_status);
END;
$$;

CREATE OR REPLACE FUNCTION public.get_sales_order(p_company_id uuid, p_so_id integer)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $$
DECLARE v_o sales_orders; v_items jsonb; v_cust jsonb;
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
           'invoiced_qty', 0, 'pending_qty', i.qty,
           'stock_on_hand', p.qty_on_hand,
           'reserved_others', CASE WHEN i.product_id IS NULL THEN 0 ELSE so_reserved_qty(p_company_id, i.product_id, p_so_id) END,
           'available', CASE WHEN i.product_id IS NULL THEN NULL ELSE p.qty_on_hand - so_reserved_qty(p_company_id, i.product_id, p_so_id) END) ORDER BY i.line_no, i.id), '[]'::jsonb)
    INTO v_items
  FROM sales_order_items i
  LEFT JOIN products p ON p.id = i.product_id AND p.company_id = i.company_id
  WHERE i.sales_order_id = p_so_id AND i.company_id = p_company_id;

  SELECT jsonb_build_object('id', c.id, 'code', c.code, 'name', c.name, 'phone', c.phone)
    INTO v_cust FROM customers c WHERE c.id = v_o.customer_id AND c.company_id = p_company_id;

  RETURN jsonb_build_object(
    'order', to_jsonb(v_o), 'customer', COALESCE(v_cust, '{}'::jsonb),
    'items', v_items, 'invoices', '[]'::jsonb, 'progress', 'Not invoiced');
END;
$$;

-- 5. A normal sale (invoice or cash sale) cannot take stock that a confirmed order is holding.
--    Runs after the stock quantity is updated, so a sale that would leave less than the held quantity is refused.
--    Does nothing for companies without the feature, and for movements that are not sales.
CREATE OR REPLACE FUNCTION public.trg_so_reservation_guard()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $$
DECLARE v_on_hand numeric; v_held numeric; v_name text; v_own integer;
BEGIN
  IF NEW.move_type IS DISTINCT FROM 'sale' OR NEW.qty >= 0 OR NEW.product_id IS NULL THEN
    RETURN NEW;
  END IF;
  IF NOT so_feature_on(NEW.company_id) THEN
    RETURN NEW;
  END IF;
  PERFORM pg_advisory_xact_lock(hashtext('SOSTOCK:' || NEW.company_id::text));
  -- an invoice made from an order may use that order's own held stock (set by the order-invoice function in Stage 2)
  v_own := NULLIF(current_setting('app.so_id', true), '')::integer;
  v_held := so_reserved_qty(NEW.company_id, NEW.product_id, v_own);
  IF v_held <= 0 THEN RETURN NEW; END IF;
  SELECT qty_on_hand, name INTO v_on_hand, v_name FROM products WHERE id = NEW.product_id AND company_id = NEW.company_id;
  IF v_on_hand < v_held THEN
    RAISE EXCEPTION 'Not enough free stock for "%". % can be sold now (% is held for confirmed sales orders). Cancel an order to release its stock.',
      v_name, trim_scale(round(GREATEST(v_on_hand - NEW.qty - v_held, 0), 3)), trim_scale(round(v_held, 3));
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_zz_so_reservation_guard ON public.stock_moves;
CREATE TRIGGER trg_zz_so_reservation_guard
  AFTER INSERT ON public.stock_moves
  FOR EACH ROW EXECUTE FUNCTION public.trg_so_reservation_guard();

SELECT 'reservation objects' AS kind, count(*)::text AS n FROM pg_proc
 WHERE pronamespace = 'public'::regnamespace AND proname IN ('so_reserved_qty','so_check_stock','get_sales_order_availability','trg_so_reservation_guard');
