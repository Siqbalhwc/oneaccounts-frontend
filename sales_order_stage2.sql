-- =====================================================================
-- SALES ORDERS - Stage 2 : invoice from a sales order, "orders only" setting
--
-- * The invoice itself is posted by your EXISTING invoice kernel, called unchanged.
--   The new function create_so_invoice_transaction only checks the order first and links the
--   invoice to it afterwards, all in ONE transaction (any failure rolls everything back).
-- * Two nullable link columns are added: invoices.so_id and invoice_items.so_item_id.
-- * When a company switches "Direct invoices" OFF, the database refuses any sales invoice that
--   does not come from a confirmed sales order (screens, imports, recurring - every path).
-- * An invoice that came from an order cannot be edited (reverse it instead).
-- Do NOT run sales_order_stage1c.sql again after this file (it would restore the older reservation function).
-- Safe to run twice.  Undo: sales_order_stage2_rollback.sql
-- =====================================================================

-- 1. Link columns (additive, nullable) and request log
ALTER TABLE public.invoices      ADD COLUMN IF NOT EXISTS so_id integer;
ALTER TABLE public.invoice_items ADD COLUMN IF NOT EXISTS so_item_id integer;
CREATE INDEX IF NOT EXISTS idx_invoices_so ON public.invoices (company_id, so_id) WHERE so_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_invoice_items_so_item ON public.invoice_items (so_item_id) WHERE so_item_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.sales_order_invoice_requests (
  company_id uuid    NOT NULL,
  request_id uuid    NOT NULL,
  invoice_id integer NOT NULL,
  so_id      integer NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (company_id, request_id)
);
ALTER TABLE public.sales_order_invoice_requests ENABLE ROW LEVEL SECURITY;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='sales_order_invoice_requests' AND policyname='so_inv_req_select') THEN
    CREATE POLICY so_inv_req_select ON public.sales_order_invoice_requests FOR SELECT USING (company_id = public.current_company_id());
  END IF;
END $$;

-- 2. Quantities: what is already invoiced, what is held --------------------------------
-- An invoice that was reversed (status Returned) or deleted no longer counts as invoiced.
CREATE OR REPLACE FUNCTION public.so_item_invoiced_qty(p_item_id integer)
RETURNS numeric
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $$
  SELECT COALESCE(SUM(ii.qty), 0)
  FROM invoice_items ii JOIN invoices v ON v.id = ii.invoice_id
  WHERE ii.so_item_id = p_item_id AND v.deleted_at IS NULL AND v.status <> 'Returned';
$$;

CREATE OR REPLACE FUNCTION public.so_has_live_invoices(p_so_id integer)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $$
  SELECT EXISTS (SELECT 1 FROM invoices v WHERE v.so_id = p_so_id AND v.deleted_at IS NULL AND v.status <> 'Returned');
$$;

-- Held stock = what confirmed orders still have to deliver (ordered minus invoiced)
CREATE OR REPLACE FUNCTION public.so_reserved_qty(p_company_id uuid, p_product_id integer, p_exclude_so integer DEFAULT NULL)
RETURNS numeric
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $$
  SELECT COALESCE(SUM(GREATEST(i.qty - so_item_invoiced_qty(i.id), 0)), 0)
  FROM sales_order_items i
  JOIN sales_orders o ON o.id = i.sales_order_id
  WHERE i.company_id = p_company_id AND i.product_id = p_product_id
    AND o.status = 'Confirmed' AND o.deleted_at IS NULL
    AND (p_exclude_so IS NULL OR o.id <> p_exclude_so);
$$;

CREATE OR REPLACE FUNCTION public.so_check_stock(p_company_id uuid, p_so_id integer)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $$
DECLARE
  r record; v_msgs text[] := ARRAY[]::text[]; v_held boolean := false;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('SOSTOCK:' || p_company_id::text));
  FOR r IN
    SELECT i.product_id, p.name, SUM(GREATEST(i.qty - so_item_invoiced_qty(i.id), 0)) AS need, p.qty_on_hand AS on_hand,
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

-- 3. Status and edit rules once invoices exist ------------------------------------------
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
  IF p_status IN ('Draft', 'Cancelled') AND so_has_live_invoices(p_so_id) THEN
    RAISE EXCEPTION 'Order % already has invoices. Reverse the invoice(s) first, then cancel the order.', v_so.so_no;
  END IF;
  IF p_status = 'Confirmed' THEN PERFORM so_check_stock(p_company_id, p_so_id); END IF;
  UPDATE sales_orders SET status = p_status, updated_at = now(),
         updated_by = COALESCE(auth.uid()::text, 'system')
  WHERE id = p_so_id;
  RETURN jsonb_build_object('success', true, 'status', p_status);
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
  IF so_has_live_invoices(p_so_id) THEN
    RAISE EXCEPTION 'Order % already has invoices and cannot be changed. Reverse the invoice(s) first.', v_so.so_no;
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
-- (update_sales_order above blocks edits once invoices exist)


-- 4. Reading: list (with paging) and one order, now with real invoiced quantities -------------
DROP FUNCTION IF EXISTS public.list_sales_orders(uuid);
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
      SELECT SUM(ii.qty) AS q FROM invoice_items ii JOIN invoices v ON v.id = ii.invoice_id
      WHERE ii.so_item_id = i.id AND v.deleted_at IS NULL AND v.status <> 'Returned') x ON TRUE
    WHERE i.sales_order_id = o.id) pr ON TRUE
  LEFT JOIN LATERAL (
    SELECT SUM(v.total) AS t FROM invoices v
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
           'total', v.total, 'status', v.status) ORDER BY v.id), '[]'::jsonb)
    INTO v_inv FROM invoices v WHERE v.so_id = p_so_id AND v.company_id = p_company_id AND v.deleted_at IS NULL;

  SELECT jsonb_build_object('id', c.id, 'code', c.code, 'name', c.name, 'phone', c.phone)
    INTO v_cust FROM customers c WHERE c.id = v_o.customer_id AND c.company_id = p_company_id;

  RETURN jsonb_build_object(
    'order', to_jsonb(v_o), 'customer', COALESCE(v_cust, '{}'::jsonb),
    'items', v_items, 'invoices', v_inv, 'progress', v_progress);
END;
$$;

-- 5. The invoice from an order: checks, then YOUR existing kernel, then the link - one transaction ------
CREATE OR REPLACE FUNCTION public.create_so_invoice_transaction(
  p_company_id uuid, p_so_id integer, p_party_id integer, p_invoice_date date, p_due_date date, p_items jsonb,
  p_reference text DEFAULT '', p_notes text DEFAULT '', p_user_email text DEFAULT 'system',
  p_tax_enabled boolean DEFAULT false, p_automation_config jsonb DEFAULT '{}'::jsonb,
  p_automation_allowed boolean DEFAULT false, p_business_type text DEFAULT '',
  p_currency_code text DEFAULT NULL, p_exchange_rate numeric DEFAULT NULL,
  p_invoice_no text DEFAULT NULL, p_request_id uuid DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $$
DECLARE
  v_so sales_orders; v_it sales_order_items; v_res jsonb; v_req sales_order_invoice_requests;
  v_e jsonb; v_ord bigint; v_sid integer; v_qty numeric; v_pending numeric; v_seen integer[] := ARRAY[]::integer[];
  v_inv integer; v_n integer; v_cnt integer;
BEGIN
  PERFORM so_guard(p_company_id);
  IF COALESCE(NULLIF(p_currency_code, ''), 'PKR') <> 'PKR' THEN
    RAISE EXCEPTION 'Sales orders support PKR invoices only in this version.';
  END IF;
  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'Add at least one item to the invoice.';
  END IF;

  -- same request twice (double click, retry): return the invoice already made
  IF p_request_id IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(hashtext('SOINV:' || p_company_id::text || ':' || p_request_id::text));
    SELECT * INTO v_req FROM sales_order_invoice_requests WHERE company_id = p_company_id AND request_id = p_request_id;
    IF FOUND THEN
      RETURN jsonb_build_object('success', true, 'duplicate', true, 'invoice_id', v_req.invoice_id, 'so_id', v_req.so_id,
               'invoice_no', (SELECT invoice_no FROM invoices WHERE id = v_req.invoice_id),
               'total', (SELECT total FROM invoices WHERE id = v_req.invoice_id));
    END IF;
  END IF;

  -- lock the order: two users cannot invoice the same quantity at the same time
  SELECT * INTO v_so FROM sales_orders
  WHERE id = p_so_id AND company_id = p_company_id AND deleted_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Sales order not found.'; END IF;
  IF v_so.status <> 'Confirmed' THEN
    RAISE EXCEPTION 'Order % is % and cannot be invoiced. Only a confirmed order can be invoiced.', v_so.so_no, lower(v_so.status);
  END IF;
  IF p_party_id IS DISTINCT FROM v_so.customer_id THEN
    RAISE EXCEPTION 'The customer must be the same as on sales order %.', v_so.so_no;
  END IF;

  FOR v_e, v_ord IN SELECT e, ord FROM jsonb_array_elements(p_items) WITH ORDINALITY AS t(e, ord)
  LOOP
    v_sid := NULLIF(v_e->>'so_item_id', '')::integer;
    IF v_sid IS NULL THEN
      RAISE EXCEPTION 'Line %: this line is not linked to a line of the sales order.', v_ord;
    END IF;
    IF v_sid = ANY (v_seen) THEN
      RAISE EXCEPTION 'Line %: the same order line is used twice.', v_ord;
    END IF;
    v_seen := v_seen || v_sid;
    SELECT * INTO v_it FROM sales_order_items WHERE id = v_sid AND sales_order_id = p_so_id AND company_id = p_company_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'Line %: not a line of sales order %.', v_ord, v_so.so_no; END IF;
    IF COALESCE(NULLIF(v_e->>'product_id', '')::integer, 0) IS DISTINCT FROM COALESCE(v_it.product_id, 0) THEN
      RAISE EXCEPTION 'Line %: the product does not match the sales order.', v_ord;
    END IF;
    v_qty := NULLIF(v_e->>'qty', '')::numeric;
    IF v_qty IS NULL OR v_qty <= 0 THEN RAISE EXCEPTION 'Line %: quantity must be more than zero.', v_ord; END IF;
    v_pending := v_it.qty - so_item_invoiced_qty(v_sid);
    IF v_qty > v_pending + 0.0005 THEN
      RAISE EXCEPTION 'Line %: only % can still be invoiced on this order line (ordered %, already invoiced %).',
        v_ord, trim_scale(round(GREATEST(v_pending, 0), 3)), trim_scale(round(v_it.qty, 3)), trim_scale(round(v_it.qty - v_pending, 3));
    END IF;
  END LOOP;

  -- post the invoice with the existing kernel (unchanged); the flag lets it use this order's own held stock
  PERFORM set_config('app.so_id', p_so_id::text, true);
  IF NULLIF(btrim(COALESCE(p_invoice_no, '')), '') IS NOT NULL THEN
    v_res := public.create_invoice_with_number(
      p_company_id => p_company_id, p_party_id => p_party_id, p_invoice_date => p_invoice_date, p_due_date => p_due_date,
      p_items => p_items, p_reference => p_reference, p_notes => p_notes, p_user_email => p_user_email,
      p_tax_enabled => p_tax_enabled, p_automation_config => p_automation_config,
      p_automation_allowed => p_automation_allowed, p_business_type => p_business_type, p_invoice_no => btrim(p_invoice_no));
  ELSE
    v_res := public.create_invoice_transaction(
      p_company_id => p_company_id, p_party_id => p_party_id, p_invoice_date => p_invoice_date, p_due_date => p_due_date,
      p_items => p_items, p_reference => p_reference, p_notes => p_notes, p_user_email => p_user_email,
      p_tax_enabled => p_tax_enabled, p_automation_config => p_automation_config,
      p_automation_allowed => p_automation_allowed, p_business_type => p_business_type);
  END IF;
  PERFORM set_config('app.so_id', '', true);

  v_inv := (v_res->>'invoice_id')::integer;
  IF v_inv IS NULL THEN RAISE EXCEPTION 'The invoice was not created.'; END IF;

  -- link the invoice and its lines to the order (the kernel inserts lines in the same order as p_items)
  UPDATE invoices SET so_id = p_so_id WHERE id = v_inv AND company_id = p_company_id;
  WITH inv_items AS (
    SELECT id, row_number() OVER (ORDER BY id) AS rn FROM invoice_items WHERE invoice_id = v_inv AND company_id = p_company_id),
  src AS (
    SELECT ord AS rn, NULLIF(e->>'so_item_id', '')::integer AS sid FROM jsonb_array_elements(p_items) WITH ORDINALITY AS t(e, ord))
  UPDATE invoice_items ii SET so_item_id = src.sid FROM inv_items, src
  WHERE ii.id = inv_items.id AND inv_items.rn = src.rn;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  SELECT count(*) INTO v_cnt FROM invoice_items WHERE invoice_id = v_inv AND company_id = p_company_id;
  IF v_n <> jsonb_array_length(p_items) OR v_cnt <> jsonb_array_length(p_items) THEN
    RAISE EXCEPTION 'Could not link the invoice lines to the sales order. Nothing was saved.';
  END IF;
  -- final safety: no order line may end up invoiced more than ordered
  IF EXISTS (SELECT 1 FROM sales_order_items i WHERE i.sales_order_id = p_so_id AND i.company_id = p_company_id
               AND so_item_invoiced_qty(i.id) > i.qty + 0.0005) THEN
    RAISE EXCEPTION 'This invoice would invoice more than was ordered. Nothing was saved.';
  END IF;

  IF p_request_id IS NOT NULL THEN
    INSERT INTO sales_order_invoice_requests (company_id, request_id, invoice_id, so_id)
    VALUES (p_company_id, p_request_id, v_inv, p_so_id) ON CONFLICT DO NOTHING;
  END IF;

  RETURN v_res || jsonb_build_object('so_id', p_so_id, 'so_no', v_so.so_no);
END;
$$;

-- 6. Guards (separate objects; nothing happens for companies without the feature) -----------------
-- 6a. "Orders only": with direct invoices switched off, a sales invoice must come from a confirmed order
CREATE OR REPLACE FUNCTION public.trg_so_direct_invoice_guard()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $$
DECLARE v_so integer; v_status text; v_allow boolean;
BEGIN
  IF NEW.type IS DISTINCT FROM 'sale' THEN RETURN NEW; END IF;
  IF NOT so_feature_on(NEW.company_id) THEN RETURN NEW; END IF;
  v_so := NULLIF(current_setting('app.so_id', true), '')::integer;
  IF v_so IS NOT NULL THEN
    SELECT status INTO v_status FROM sales_orders WHERE id = v_so AND company_id = NEW.company_id AND deleted_at IS NULL;
    IF v_status IS DISTINCT FROM 'Confirmed' THEN
      RAISE EXCEPTION 'The sales order is not confirmed, or it does not belong to this company.';
    END IF;
    NEW.so_id := v_so;
    RETURN NEW;
  END IF;
  SELECT allow_direct_invoice INTO v_allow FROM sales_order_settings WHERE company_id = NEW.company_id;
  IF COALESCE(v_allow, true) = false THEN
    RAISE EXCEPTION 'Direct invoices are switched off for this company. Create the invoice from a confirmed sales order.';
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_so_direct_invoice_guard ON public.invoices;
CREATE TRIGGER trg_so_direct_invoice_guard
  BEFORE INSERT ON public.invoices
  FOR EACH ROW EXECUTE FUNCTION public.trg_so_direct_invoice_guard();

-- 6b. An invoice that came from an order cannot be edited (its lines are tied to the order): reverse it instead
CREATE OR REPLACE FUNCTION public.trg_so_invoice_item_lock()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.so_item_id IS NOT NULL THEN
      RAISE EXCEPTION 'This invoice was made from a sales order and cannot be edited. Reverse it and create a new one.';
    END IF;
    RETURN OLD;
  END IF;
  IF OLD.so_item_id IS NOT NULL AND (NEW.qty IS DISTINCT FROM OLD.qty OR NEW.so_item_id IS DISTINCT FROM OLD.so_item_id
                                     OR NEW.product_id IS DISTINCT FROM OLD.product_id) THEN
    RAISE EXCEPTION 'This invoice was made from a sales order and cannot be edited. Reverse it and create a new one.';
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_so_invoice_item_lock_del ON public.invoice_items;
CREATE TRIGGER trg_so_invoice_item_lock_del BEFORE DELETE ON public.invoice_items
  FOR EACH ROW WHEN (OLD.so_item_id IS NOT NULL) EXECUTE FUNCTION public.trg_so_invoice_item_lock();
DROP TRIGGER IF EXISTS trg_so_invoice_item_lock_upd ON public.invoice_items;
CREATE TRIGGER trg_so_invoice_item_lock_upd BEFORE UPDATE ON public.invoice_items
  FOR EACH ROW WHEN (OLD.so_item_id IS NOT NULL) EXECUTE FUNCTION public.trg_so_invoice_item_lock();

SELECT 'stage 2 objects' AS kind, count(*)::text AS n FROM pg_proc
 WHERE pronamespace = 'public'::regnamespace
   AND proname IN ('create_so_invoice_transaction','so_item_invoiced_qty','so_has_live_invoices','trg_so_direct_invoice_guard','trg_so_invoice_item_lock');
