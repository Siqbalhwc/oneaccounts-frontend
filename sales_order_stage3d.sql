-- =====================================================================
-- SALES ORDERS - Stage 3D : Reverse a Sales Return
-- Undoes a posted return exactly: counter journal entry, stock, invoice paid/status, customer balance,
-- receipt allocations (the part that became customer advance) and the WHT estimate.
-- The return is kept (soft-deleted, marked Reversed with who/when/why) and its quantity can be returned again.
-- Blocks when: the advance it created was already used or refunded, or the goods it put back in stock were sold since.
-- Admin and accountant only; a reason is required. All-or-nothing. Safe to run twice.
-- Undo: sales_order_stage3d_rollback.sql
-- =====================================================================
ALTER TABLE public.invoices ADD COLUMN IF NOT EXISTS reversed_at timestamptz;
ALTER TABLE public.invoices ADD COLUMN IF NOT EXISTS reversed_by text;
ALTER TABLE public.invoices ADD COLUMN IF NOT EXISTS reversal_reason text;
ALTER TABLE public.invoices ADD COLUMN IF NOT EXISTS reversal_entry_id integer;
ALTER TABLE public.sales_return_settlements ADD COLUMN IF NOT EXISTS reversed_at timestamptz;

-- Product List: a reversed return (its original and its reversal movements) drops out of Inflow / Outflow / Scrapped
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
       AND NOT (x.source_type = 'sale_return'
                AND EXISTS (SELECT 1 FROM invoices ri WHERE ri.id = x.source_id AND ri.reversed_at IS NOT NULL))
  ), sc AS (
    SELECT product_id, SUM(-qty) AS q FROM m
     WHERE move_type = 'scrap' AND source_type = 'sale_return' AND qty < 0 GROUP BY product_id
  ), t AS (
    SELECT product_id,
           SUM(CASE WHEN qty > 0 THEN qty ELSE 0 END) AS i,
           SUM(CASE WHEN qty > 0 THEN 0 ELSE ABS(qty) END) AS o
      FROM m GROUP BY product_id
  )
  SELECT t.product_id::bigint,
         COALESCE(t.i,0) - COALESCE(sc.q,0),
         COALESCE(t.o,0) - COALESCE(sc.q,0),
         COALESCE(sc.q,0)
    FROM t LEFT JOIN sc ON sc.product_id = t.product_id;
$$;
GRANT EXECUTE ON FUNCTION public.get_product_stock_summary(bigint[]) TO authenticated;

CREATE OR REPLACE FUNCTION public.reverse_sales_return(
  p_company_id uuid, p_return_id integer, p_reason text,
  p_user_email text DEFAULT 'system', p_reversal_date date DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $$
DECLARE
  v_ret invoices; v_inv invoices; v_set sales_return_settlements; v_user text; v_role text; v_date date;
  v_R numeric; v_freed numeric; v_pool numeric; v_left numeric; v_avail numeric; v_take numeric;
  v_m record; v_row record; v_je integer; v_debit numeric; v_credit numeric; v_pname text; v_onhand numeric;
  v_paid_new numeric; v_remaining numeric; v_status text; v_ar integer;
  v_w jsonb; v_base text; v_orig_base numeric; v_ret_now numeric; v_ret_prev numeric; v_this numeric; v_wht_cur numeric; v_wht_new numeric;
  v_wht_note text := NULL;
BEGIN
  PERFORM so_guard(p_company_id);
  v_user := COALESCE(NULLIF(p_user_email, ''), COALESCE(auth.uid()::text, 'system'));

  IF auth.uid() IS NOT NULL THEN
    SELECT ur.role INTO v_role FROM user_roles ur
     WHERE ur.user_id = auth.uid() AND ur.company_id = p_company_id AND COALESCE(ur.is_active, true) LIMIT 1;
    IF v_role IS NULL OR lower(v_role) NOT IN ('admin', 'accountant') THEN
      RAISE EXCEPTION 'Only an admin or accountant can reverse a sales return.';
    END IF;
  END IF;
  IF length(trim(COALESCE(p_reason, ''))) < 3 THEN RAISE EXCEPTION 'Please give a reason for reversing this return.'; END IF;

  SELECT * INTO v_ret FROM invoices
   WHERE id = p_return_id AND company_id = p_company_id AND type = 'sale_return' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Sales return not found.'; END IF;
  IF v_ret.deleted_at IS NOT NULL OR v_ret.reversed_at IS NOT NULL THEN
    RAISE EXCEPTION 'Return % is already reversed.', v_ret.invoice_no;
  END IF;
  v_date := COALESCE(p_reversal_date, CURRENT_DATE);
  IF v_date < v_ret.date THEN RAISE EXCEPTION 'Reversal date (%) cannot be before the return date (%).', v_date, v_ret.date; END IF;

  SELECT * INTO v_inv FROM invoices
   WHERE id = v_ret.original_invoice_id AND company_id = p_company_id AND type = 'sale' AND deleted_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'The invoice of this return is no longer active, so the return cannot be reversed.'; END IF;

  SELECT * INTO v_set FROM sales_return_settlements WHERE return_id = p_return_id AND company_id = p_company_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'The settlement record of return % is missing. Nothing was changed.', v_ret.invoice_no; END IF;
  v_R := v_set.return_value; v_freed := COALESCE(v_set.freed_to_advance, 0);

  -- 1. Goods that went back to stock must still be there
  FOR v_m IN SELECT product_id, SUM(qty) AS net FROM stock_moves
              WHERE company_id = p_company_id AND source_type = 'sale_return' AND source_id = p_return_id AND product_id IS NOT NULL
              GROUP BY product_id HAVING SUM(qty) > 0
  LOOP
    SELECT qty_on_hand, name INTO v_onhand, v_pname FROM products WHERE id = v_m.product_id AND company_id = p_company_id FOR UPDATE;
    IF COALESCE(v_onhand, 0) < v_m.net - 0.0005 THEN
      RAISE EXCEPTION 'Cannot reverse: "%" has only % in stock, but this return put % back. They have been sold or issued since.',
        COALESCE(v_pname, 'a product'), trim_scale(round(COALESCE(v_onhand, 0), 3)), trim_scale(round(v_m.net, 3));
    END IF;
  END LOOP;

  -- 2. The advance this return created must still be unused
  IF v_freed > 0 THEN
    v_pool := get_customer_advance(p_company_id, v_ret.party_id);
    IF v_pool < v_freed - 0.005 THEN
      RAISE EXCEPTION 'Cannot reverse: this return turned % into customer advance, but only % of advance is available now. It was used or refunded. Reverse that receipt or refund first.',
        v_freed, v_pool;
    END IF;
  END IF;

  -- 3. Counter journal entry: the same lines with debit and credit swapped
  SELECT COALESCE(SUM(debit), 0), COALESCE(SUM(credit), 0) INTO v_debit, v_credit FROM journal_lines
   WHERE company_id = p_company_id AND source_type = 'sale_return' AND source_id = p_return_id;
  IF v_debit = 0 AND v_credit = 0 THEN RAISE EXCEPTION 'The journal of return % was not found. Nothing was changed.', v_ret.invoice_no; END IF;
  INSERT INTO journal_entries (company_id, entry_no, date, description)
  VALUES (p_company_id, 'JE-SRETREV-' || v_ret.invoice_no, v_date, 'Reversal of Sales Return ' || v_ret.invoice_no || ' (Invoice ' || v_inv.invoice_no || ')')
  RETURNING id INTO v_je;
  INSERT INTO journal_lines (entry_id, company_id, account_id, debit, credit, location_id, activity_id, project_id, donor_id, source_type, source_id)
  SELECT v_je, p_company_id, jl.account_id, jl.credit, jl.debit, jl.location_id, jl.activity_id, jl.project_id, jl.donor_id, 'sale_return_reversal', p_return_id
    FROM journal_lines jl
   WHERE jl.company_id = p_company_id AND jl.source_type = 'sale_return' AND jl.source_id = p_return_id;
  WITH bu AS (SELECT account_id, SUM(debit - credit) AS delta FROM journal_lines WHERE entry_id = v_je GROUP BY account_id)
  UPDATE accounts SET balance = COALESCE(balance, 0) + bu.delta FROM bu
   WHERE accounts.id = bu.account_id AND accounts.company_id = p_company_id;

  -- 4. Stock: every movement of the return is mirrored with the opposite sign (additions first)
  FOR v_m IN SELECT * FROM stock_moves
              WHERE company_id = p_company_id AND source_type = 'sale_return' AND source_id = p_return_id
              ORDER BY qty ASC, id
  LOOP
    INSERT INTO stock_moves (company_id, product_id, move_type, qty, unit_price, date, ref, reason, source_type, source_id)
    VALUES (p_company_id, v_m.product_id, v_m.move_type, -v_m.qty, v_m.unit_price, v_date, v_ret.invoice_no,
            'Reversal of Sales Return ' || v_ret.invoice_no, 'sale_return', p_return_id);
  END LOOP;
  PERFORM recalculate_product_avg_cost(pid, p_company_id)
  FROM (SELECT DISTINCT product_id AS pid FROM stock_moves WHERE company_id = p_company_id AND source_type = 'sale_return'
          AND source_id = p_return_id AND product_id IS NOT NULL) s;

  -- 5. Give the advance back to the invoice (same method as Apply Advance: oldest receipts with free balance first)
  IF v_freed > 0 THEN
    v_left := v_freed;
    FOR v_row IN
      SELECT r.id,
             r.amount
             + COALESCE((SELECT SUM(w.amount) FROM receipt_withholding w WHERE w.receipt_id = r.id), 0)
             - COALESCE((SELECT SUM(ra.amount) FROM receipt_allocations ra WHERE ra.receipt_id = r.id), 0)
             - COALESCE((SELECT SUM(oa.amount) FROM customer_opening_allocations oa WHERE oa.receipt_id = r.id), 0) AS unalloc
        FROM receipts r
       WHERE r.company_id = p_company_id AND r.party_id = v_ret.party_id
         AND r.status IN ('posted', 'edited') AND r.income_account_id IS NULL
       ORDER BY r.date, r.id
    LOOP
      EXIT WHEN v_left <= 0;
      v_avail := ROUND(v_row.unalloc, 2);
      CONTINUE WHEN v_avail <= 0;
      v_take := LEAST(v_avail, v_left);
      UPDATE receipt_allocations SET amount = amount + v_take
       WHERE receipt_id = v_row.id AND invoice_id = v_inv.id AND company_id = p_company_id;
      IF NOT FOUND THEN
        INSERT INTO receipt_allocations (receipt_id, invoice_id, amount, company_id) VALUES (v_row.id, v_inv.id, v_take, p_company_id);
      END IF;
      v_left := ROUND(v_left - v_take, 2);
    END LOOP;
    IF v_left > 0.005 THEN RAISE EXCEPTION 'Could not give the advance back to the invoice. Nothing was changed.'; END IF;
  END IF;

  -- 6. Mark the return reversed (kept for the record, hidden from reports like a deleted document)
  UPDATE invoices SET deleted_at = now(), reversed_at = now(), reversed_by = v_user, reversal_reason = trim(p_reason),
                      reversal_entry_id = v_je, updated_by = v_user
   WHERE id = p_return_id AND company_id = p_company_id;
  UPDATE sales_return_settlements SET reversed_at = now() WHERE id = v_set.id;

  -- 7. The invoice and the customer
  v_paid_new := ROUND(COALESCE(v_inv.paid, 0) - v_R + v_freed, 2);
  IF v_paid_new < -0.005 THEN RAISE EXCEPTION 'The invoice payments no longer match this return (paid would be %). Nothing was changed.', v_paid_new; END IF;
  v_paid_new := GREATEST(v_paid_new, 0);
  SELECT COALESCE(SUM(ii.qty - sr_returned_qty(ii.id)), 0) INTO v_remaining
    FROM invoice_items ii WHERE ii.invoice_id = v_inv.id AND ii.company_id = p_company_id;
  v_status := CASE
    WHEN v_remaining <= 0.0005 THEN 'Returned'
    WHEN v_inv.total - v_paid_new <= 0 THEN 'Paid'
    WHEN v_paid_new > 0 THEN 'Partial'
    ELSE 'Unpaid' END;
  UPDATE invoices SET paid = v_paid_new, returned_amount = GREATEST(COALESCE(returned_amount, 0) - v_R, 0), status = v_status, updated_by = v_user
   WHERE id = v_inv.id AND company_id = p_company_id;
  IF v_inv.party_id IS NOT NULL THEN
    UPDATE customers SET balance = COALESCE(balance, 0) + v_R WHERE id = v_inv.party_id AND company_id = p_company_id;
  END IF;

  -- 8. WHT estimate grows back in proportion (tax already withheld on receipts is untouched)
  BEGIN
    SELECT to_jsonb(iw) INTO v_w FROM invoice_withholding iw WHERE iw.invoice_id = v_inv.id AND iw.company_id = p_company_id;
    IF v_w IS NOT NULL AND COALESCE((v_w->>'wht_amount')::numeric, 0) > 0 AND NULLIF(v_w->>'wht_tax_code_id', '') IS NOT NULL THEN
      v_wht_cur := (v_w->>'wht_amount')::numeric;
      SELECT COALESCE(wht_base, 'gross') INTO v_base FROM tax_codes WHERE id = (v_w->>'wht_tax_code_id')::uuid;
      v_base := CASE WHEN lower(COALESCE(v_base, 'gross')) = 'net' THEN 'net' ELSE 'gross' END;
      v_orig_base := CASE WHEN v_base = 'net' THEN v_inv.total - COALESCE(v_inv.total_tax, 0) ELSE v_inv.total END;
      SELECT COALESCE(SUM(CASE WHEN v_base = 'net' THEN ri.total - COALESCE(ri.tax_amount, 0) ELSE ri.total END), 0) INTO v_ret_now
        FROM invoice_items ri JOIN invoices r ON r.id = ri.invoice_id
       WHERE r.original_invoice_id = v_inv.id AND r.type = 'sale_return' AND r.deleted_at IS NULL AND r.company_id = p_company_id;
      SELECT COALESCE(SUM(CASE WHEN v_base = 'net' THEN ri.total - COALESCE(ri.tax_amount, 0) ELSE ri.total END), 0) INTO v_this
        FROM invoice_items ri WHERE ri.invoice_id = p_return_id AND ri.company_id = p_company_id;
      v_ret_prev := v_ret_now + v_this;
      IF v_orig_base - v_ret_prev > 0 THEN
        v_wht_new := ROUND(v_wht_cur * GREATEST(v_orig_base - v_ret_now, 0) / (v_orig_base - v_ret_prev), 2);
        PERFORM set_invoice_withholding(p_company_id, v_inv.id, (v_w->>'wht_tax_code_id')::uuid, NULLIF(v_w->>'wht_rate', '')::numeric, v_wht_new);
        v_wht_note := 'WHT estimate ' || v_wht_cur || ' -> ' || v_wht_new;
      END IF;
    END IF;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'WHT estimate of invoice % was not adjusted: %', v_inv.id, SQLERRM;
    v_wht_note := 'WHT estimate not adjusted';
  END;

  RETURN jsonb_build_object('success', true, 'return_id', p_return_id, 'return_no', v_ret.invoice_no, 'invoice_id', v_inv.id,
    'invoice_no', v_inv.invoice_no, 'invoice_status', v_status, 'journal_entry_id', v_je, 'return_value', v_R,
    'advance_restored', v_freed, 'wht_note', v_wht_note);
END;
$$;
GRANT EXECUTE ON FUNCTION public.reverse_sales_return(uuid, integer, text, text, date) TO authenticated;

SELECT 'stage 3d' AS kind, count(*)::text AS n FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname = 'reverse_sales_return';
