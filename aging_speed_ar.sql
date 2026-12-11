-- =====================================================================
-- AR AGING - speed fix
-- Problem: in the browser the report takes about 10 seconds (the browser limit is 8), so it was stopped and showed nothing.
--          In the SQL Editor the same report takes 1.5 seconds. The difference is row-level security being checked on every row.
-- Fix:     the two report functions now run with full access but first confirm the company belongs to the logged-in user
--          (same protection as before). The report calculations are unchanged, line for line.
-- Safe to run twice.  Undo: aging_speed_ar_rollback.sql
-- =====================================================================
CREATE OR REPLACE FUNCTION public.get_ar_aging_asof(p_company_id uuid, p_as_of_date date)
 RETURNS TABLE(invoice_id integer, invoice_no text, date date, due_date date, total numeric, paid numeric, party_id integer, customer_name text, customer_id integer)
 LANGUAGE plpgsql
 STABLE
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
#variable_conflict use_column
BEGIN
  IF auth.uid() IS NOT NULL AND p_company_id IS DISTINCT FROM current_company_id() THEN
    RAISE EXCEPTION 'Not allowed for this company.';
  END IF;
  RETURN QUERY
  SELECT i.id, i.invoice_no, i.date, i.due_date, i.total,
         COALESCE(i.paid, 0) - COALESCE(later.amt, 0),
         i.party_id, c.name, c.id
  FROM invoices i
  JOIN customers c ON c.id = i.party_id
  LEFT JOIN LATERAL (
    SELECT SUM(ra.amount) AS amt
    FROM receipt_allocations ra
    JOIN receipts r ON r.id = ra.receipt_id
    WHERE ra.invoice_id = i.id
      AND r.date > p_as_of_date
      AND NOT (COALESCE(r.status, '') ILIKE ANY (ARRAY['%revers%', '%cancel%', '%void%', '%delet%']))
  ) later ON TRUE
  WHERE i.company_id = p_company_id AND i.type = 'sale'
    AND i.date <= p_as_of_date
    AND (i.status != 'Returned'
         OR EXISTS (SELECT 1 FROM invoices rt
                    WHERE rt.original_invoice_id = i.id AND rt.type = 'sale_return'
                      AND rt.deleted_at IS NULL AND rt.date > p_as_of_date))
    AND i.deleted_at IS NULL AND c.deleted_at IS NULL

  UNION ALL

  SELECT -c.id, 'Opening Balance', ob_date.date, ob_date.date,
         get_customer_opening_total(p_company_id, c.id), op.amt,
         c.id, c.name, c.id
  FROM customers c
  CROSS JOIN LATERAL (
    SELECT COALESCE((SELECT MIN(je.date) FROM journal_lines jl JOIN journal_entries je ON je.id = jl.entry_id
       WHERE jl.source_type = 'customer_opening' AND jl.source_id = c.id), p_as_of_date) AS date
  ) ob_date
  CROSS JOIN LATERAL (
    SELECT COALESCE(SUM(oa.amount), 0) AS amt
    FROM customer_opening_allocations oa
    LEFT JOIN receipts r ON r.id = oa.receipt_id
    WHERE oa.company_id = p_company_id AND oa.customer_id = c.id
      AND COALESCE(r.date, oa.created_at::date) <= p_as_of_date
  ) op
  WHERE c.company_id = p_company_id AND c.deleted_at IS NULL
    AND ob_date.date <= p_as_of_date
    AND get_customer_opening_total(p_company_id, c.id) > op.amt

  UNION ALL

  SELECT -(c.id + 1000000), 'Unapplied Advance', p_as_of_date, p_as_of_date, 0::numeric,
         adv.amt, c.id, c.name, c.id
  FROM customers c
  CROSS JOIN LATERAL (SELECT get_customer_advance_asof(p_company_id, c.id, p_as_of_date) AS amt) adv
  WHERE c.company_id = p_company_id AND c.deleted_at IS NULL AND adv.amt > 0

  UNION ALL

  SELECT -(cs.id + 5000000), 'CS-' || cs.sale_no, cs.date, cs.date,
         cs.total - COALESCE(cs.discount_amount, 0),
         COALESCE(cs.amount_received, 0) + COALESCE(rt.ar_credit, 0),
         cs.party_id, c.name, c.id
  FROM cash_sales cs
  JOIN customers c ON c.id = cs.party_id
  LEFT JOIN LATERAL (
    SELECT SUM(x.ar_credit) AS ar_credit
    FROM cash_sale_returns x
    WHERE x.cash_sale_id = cs.id AND x.company_id = cs.company_id AND x.status = 'posted'
      AND x.return_date <= p_as_of_date
  ) rt ON TRUE
  WHERE cs.company_id = p_company_id
    AND cs.date <= p_as_of_date
    AND (cs.status != 'returned' OR cs.returned_at > p_as_of_date)
    AND cs.party_id IS NOT NULL
    AND c.deleted_at IS NULL
    AND (cs.total - COALESCE(cs.discount_amount, 0)) > COALESCE(cs.amount_received, 0) + COALESCE(rt.ar_credit, 0)

  UNION ALL

  SELECT -(c.id + 2000000), 'Customer/Vendor Offset', p_as_of_date, p_as_of_date, 0::numeric,
         off.amt, c.id, c.name, c.id
  FROM customers c
  CROSS JOIN LATERAL (
    SELECT COALESCE(SUM(o.amount), 0) AS amt
    FROM customer_vendor_offsets o
    WHERE o.company_id = p_company_id AND o.customer_id = c.id
      AND o.status = 'posted' AND o.date <= p_as_of_date
  ) off
  WHERE c.company_id = p_company_id AND c.deleted_at IS NULL AND off.amt > 0;
END;
$function$;

CREATE OR REPLACE FUNCTION public.get_ar_aging_asof_fc(p_company_id uuid, p_as_of_date date)
 RETURNS TABLE(invoice_id integer, invoice_no text, date date, due_date date, total numeric, paid numeric, party_id integer, customer_name text, customer_id integer, currency_code text, total_fc numeric, paid_fc numeric)
 LANGUAGE plpgsql
 STABLE
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
#variable_conflict use_column
BEGIN
  IF auth.uid() IS NOT NULL AND p_company_id IS DISTINCT FROM current_company_id() THEN
    RAISE EXCEPTION 'Not allowed for this company.';
  END IF;
  RETURN QUERY
  SELECT a.invoice_id, a.invoice_no, a.date, a.due_date, a.total, a.paid, a.party_id, a.customer_name, a.customer_id,
         COALESCE(c.currency_code, 'PKR')::text,
         CASE WHEN COALESCE(c.currency_code, 'PKR') = 'PKR' THEN NULL::numeric
              WHEN a.invoice_no = 'Opening Balance'  THEN COALESCE(c.opening_fc, 0)
              WHEN a.invoice_no = 'Unapplied Advance' THEN 0::numeric
              WHEN a.invoice_id > 0 THEN COALESCE(i.total_fc, 0)
              ELSE NULL::numeric END,
         CASE WHEN COALESCE(c.currency_code, 'PKR') = 'PKR' THEN NULL::numeric
              WHEN a.invoice_no = 'Opening Balance'
                THEN CASE WHEN a.paid >= a.total THEN COALESCE(c.opening_fc, 0)
                          WHEN COALESCE(c.opening_rate, 0) > 0 THEN round(a.paid / c.opening_rate, 2) ELSE 0 END
              WHEN a.invoice_no = 'Unapplied Advance' THEN mc_customer_advance_fc(p_company_id, c.id)
              WHEN a.invoice_id > 0 THEN COALESCE(i.paid_fc, 0) - COALESCE(lf.amt, 0)
              ELSE NULL::numeric END
  FROM get_ar_aging_asof(p_company_id, p_as_of_date) a
  LEFT JOIN customers c ON c.id = a.customer_id AND c.company_id = p_company_id
  LEFT JOIN invoices i  ON a.invoice_id > 0 AND i.id = a.invoice_id AND i.company_id = p_company_id
  LEFT JOIN LATERAL (
    SELECT SUM(ra.amount_fc) AS amt
    FROM receipt_allocations ra
    JOIN receipts r ON r.id = ra.receipt_id
    WHERE a.invoice_id > 0 AND ra.invoice_id = a.invoice_id
      AND r.date > p_as_of_date
      AND NOT (COALESCE(r.status, '') ILIKE ANY (ARRAY['%revers%', '%cancel%', '%void%', '%delet%']))
  ) lf ON TRUE
  ORDER BY a.due_date;
END;
$function$;

GRANT EXECUTE ON FUNCTION public.get_ar_aging_asof(uuid, date) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_ar_aging_asof_fc(uuid, date) TO authenticated;
SELECT 'aging speed' AS kind, count(*)::text AS n FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname IN ('get_ar_aging_asof','get_ar_aging_asof_fc') AND prosecdef;
