-- =====================================================================
-- OneAccounts - Multi-Currency Stage 4A-1: foreign Customer / Vendor Ledger and AR / AP Aging
-- READ-ONLY: nothing is posted, no existing function or table is changed.
-- New functions only. They CALL the proven PKR functions and add the foreign (USD...) figures beside them.
-- Run once in the Supabase SQL Editor. Safe to run twice.
-- =====================================================================
BEGIN;

-- ---------- 1. foreign amount of ONE ledger row (signed: debit minus credit, same as amount_currency) ----------
CREATE OR REPLACE FUNCTION public.mc_row_fc(p_company uuid, p_row_key text)
RETURNS numeric
LANGUAGE sql STABLE
SET search_path TO 'public', 'pg_temp'
AS $$
  SELECT CASE
    WHEN p_row_key ~ '^inv-[0-9]+$'  THEN  COALESCE((SELECT i.total_fc FROM invoices i WHERE i.id = split_part(p_row_key,'-',2)::bigint AND i.company_id = p_company), 0)
    WHEN p_row_key ~ '^ret-[0-9]+$'  THEN -COALESCE((SELECT i.total_fc FROM invoices i WHERE i.id = split_part(p_row_key,'-',2)::bigint AND i.company_id = p_company), 0)
    WHEN p_row_key ~ '^bill-[0-9]+$' THEN -COALESCE((SELECT i.total_fc FROM invoices i WHERE i.id = split_part(p_row_key,'-',2)::bigint AND i.company_id = p_company), 0)
    WHEN p_row_key ~ '^pret-[0-9]+$' THEN  COALESCE((SELECT i.total_fc FROM invoices i WHERE i.id = split_part(p_row_key,'-',2)::bigint AND i.company_id = p_company), 0)
    WHEN p_row_key ~ '^(rec|op|cs|csbal|crf|cvo|pay|ob|srf|cp|cprev|cpr|cpb)-[0-9]+$'
      THEN COALESCE((SELECT jl.amount_currency FROM journal_lines jl WHERE jl.id = split_part(p_row_key,'-',2)::bigint AND jl.company_id = p_company), 0)
    ELSE 0
  END
$$;

-- ---------- 2. Customer ledger with foreign columns ----------
CREATE OR REPLACE FUNCTION public.customer_ledger_fc(p_company_id uuid, p_customer_id integer, p_start date, p_end date)
RETURNS TABLE(seq integer, row_key text, entry_id integer, entry_no text, line_date date, created_at timestamptz,
              description text, debit numeric, credit numeric, running_balance numeric, is_opening boolean,
              doc_kind text, doc_id bigint, currency_code text, debit_fc numeric, credit_fc numeric, running_balance_fc numeric)
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
#variable_conflict use_column
DECLARE
  v_ccy       text;
  v_open_fc   numeric;
  v_ar_count  int;
  v_ar        int;
  v_tagged    boolean;
  v_before_fc numeric := 0;
BEGIN
  SELECT c.currency_code, COALESCE(c.opening_fc, 0) INTO v_ccy, v_open_fc
  FROM customers c WHERE c.id = p_customer_id AND c.company_id = p_company_id;
  IF NOT FOUND THEN RETURN; END IF;

  -- PKR customer: exactly the old ledger, foreign columns empty
  IF v_ccy IS NULL OR v_ccy = 'PKR' THEN
    RETURN QUERY
    SELECT b.seq, b.row_key, b.entry_id, b.entry_no, b.line_date, b.created_at, b.description, b.debit, b.credit,
           b.running_balance, b.is_opening, b.doc_kind, b.doc_id, 'PKR'::text, NULL::numeric, NULL::numeric, NULL::numeric
    FROM customer_ledger(p_company_id, p_customer_id, p_start, p_end) b ORDER BY b.seq;
    RETURN;
  END IF;

  SELECT count(*), min(a.id) INTO v_ar_count, v_ar FROM accounts a WHERE a.company_id = p_company_id AND a.code = '1100';
  IF v_ar_count <> 1 THEN v_ar := NULL; END IF;
  SELECT EXISTS (SELECT 1 FROM journal_lines jl WHERE jl.company_id = p_company_id AND jl.account_id = v_ar
                  AND jl.source_type IN ('customer_opening','opening_balance') AND jl.source_id = p_customer_id) INTO v_tagged;

  -- foreign balance brought forward = every row before the start date (+ the untagged opening column)
  IF p_start IS NOT NULL AND p_start > date '0001-01-02' THEN
    SELECT COALESCE(sum(mc_row_fc(p_company_id, b.row_key)), 0) INTO v_before_fc
    FROM customer_ledger(p_company_id, p_customer_id, NULL, p_start - 1) b WHERE NOT b.is_opening;
  END IF;
  IF NOT v_tagged THEN v_before_fc := v_before_fc + v_open_fc; END IF;

  RETURN QUERY
  WITH b AS (SELECT * FROM customer_ledger(p_company_id, p_customer_id, p_start, p_end)),
       f AS (SELECT b.*, CASE WHEN b.is_opening THEN v_before_fc ELSE mc_row_fc(p_company_id, b.row_key) END AS s FROM b)
  SELECT f.seq, f.row_key, f.entry_id, f.entry_no, f.line_date, f.created_at, f.description, f.debit, f.credit,
         f.running_balance, f.is_opening, f.doc_kind, f.doc_id, v_ccy,
         GREATEST(f.s, 0), GREATEST(-f.s, 0),
         sum(f.s) OVER (ORDER BY f.seq ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW)
  FROM f ORDER BY f.seq;
END;
$$;

-- ---------- 3. Supplier ledger with foreign columns ----------
CREATE OR REPLACE FUNCTION public.supplier_ledger_fc(p_company_id uuid, p_supplier_id integer, p_start date, p_end date)
RETURNS TABLE(seq integer, row_key text, entry_id integer, entry_no text, line_date date, created_at timestamptz,
              description text, debit numeric, credit numeric, running_balance numeric, is_opening boolean,
              doc_kind text, doc_id bigint, currency_code text, debit_fc numeric, credit_fc numeric, running_balance_fc numeric)
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
#variable_conflict use_column
DECLARE
  v_ccy       text;
  v_open_fc   numeric;
  v_ap_count  int;
  v_ap        int;
  v_tagged    boolean;
  v_before_fc numeric := 0;
BEGIN
  SELECT s.currency_code, COALESCE(s.opening_fc, 0) INTO v_ccy, v_open_fc
  FROM suppliers s WHERE s.id = p_supplier_id AND s.company_id = p_company_id;
  IF NOT FOUND THEN RETURN; END IF;

  IF v_ccy IS NULL OR v_ccy = 'PKR' THEN
    RETURN QUERY
    SELECT b.seq, b.row_key, b.entry_id, b.entry_no, b.line_date, b.created_at, b.description, b.debit, b.credit,
           b.running_balance, b.is_opening, b.doc_kind, b.doc_id, 'PKR'::text, NULL::numeric, NULL::numeric, NULL::numeric
    FROM supplier_ledger(p_company_id, p_supplier_id, p_start, p_end) b ORDER BY b.seq;
    RETURN;
  END IF;

  SELECT count(*), min(a.id) INTO v_ap_count, v_ap FROM accounts a WHERE a.company_id = p_company_id AND a.code = '2000';
  IF v_ap_count <> 1 THEN v_ap := NULL; END IF;
  SELECT EXISTS (SELECT 1 FROM journal_lines jl WHERE jl.company_id = p_company_id AND jl.account_id = v_ap
                  AND jl.source_type = 'supplier_opening' AND jl.source_id = p_supplier_id) INTO v_tagged;

  IF p_start IS NOT NULL AND p_start > date '0001-01-02' THEN
    SELECT COALESCE(sum(mc_row_fc(p_company_id, b.row_key)), 0) INTO v_before_fc
    FROM supplier_ledger(p_company_id, p_supplier_id, NULL, p_start - 1) b WHERE NOT b.is_opening;
  END IF;
  -- the supplier's own opening column is money we owe (a credit), so it is SUBTRACTED (same as the PKR ledger)
  IF NOT v_tagged THEN v_before_fc := v_before_fc - v_open_fc; END IF;

  RETURN QUERY
  WITH b AS (SELECT * FROM supplier_ledger(p_company_id, p_supplier_id, p_start, p_end)),
       f AS (SELECT b.*, CASE WHEN b.is_opening THEN v_before_fc ELSE mc_row_fc(p_company_id, b.row_key) END AS s FROM b)
  SELECT f.seq, f.row_key, f.entry_id, f.entry_no, f.line_date, f.created_at, f.description, f.debit, f.credit,
         f.running_balance, f.is_opening, f.doc_kind, f.doc_id, v_ccy,
         GREATEST(f.s, 0), GREATEST(-f.s, 0),
         sum(f.s) OVER (ORDER BY f.seq ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW)
  FROM f ORDER BY f.seq;
END;
$$;

-- the two ledger functions read any company: only the server (service role) may call them, like the server routes do
REVOKE ALL ON FUNCTION public.customer_ledger_fc(uuid, integer, date, date) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.supplier_ledger_fc(uuid, integer, date, date) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.customer_ledger_fc(uuid, integer, date, date) TO service_role;
GRANT EXECUTE ON FUNCTION public.supplier_ledger_fc(uuid, integer, date, date) TO service_role;

-- ---------- 4. Unapplied advance of a foreign customer / supplier, in foreign currency ----------
CREATE OR REPLACE FUNCTION public.mc_customer_advance_fc(p_company uuid, p_customer integer)
RETURNS numeric LANGUAGE sql STABLE SET search_path TO 'public', 'pg_temp'
AS $$
  SELECT COALESCE(sum(r.amount_fc
           - COALESCE((SELECT sum(ra.amount_fc) FROM receipt_allocations ra WHERE ra.receipt_id = r.id), 0)
           - COALESCE((SELECT sum(oa.amount_fc) FROM customer_opening_allocations oa WHERE oa.receipt_id = r.id AND oa.company_id = p_company), 0)), 0)
  FROM receipts r
  WHERE r.company_id = p_company AND r.party_id = p_customer
    AND r.currency_code IS NOT NULL AND r.currency_code <> 'PKR'
    AND COALESCE(r.status, '') <> 'reversed'
$$;

CREATE OR REPLACE FUNCTION public.mc_supplier_advance_fc(p_company uuid, p_supplier integer)
RETURNS numeric LANGUAGE sql STABLE SET search_path TO 'public', 'pg_temp'
AS $$
  SELECT COALESCE(sum(p.amount_fc
           - COALESCE((SELECT sum(pa.allocated_amount_fc) FROM payment_allocations pa WHERE pa.payment_id = p.id), 0)
           - COALESCE((SELECT sum(oa.amount_fc) FROM supplier_opening_allocations oa WHERE oa.payment_id = p.id AND oa.company_id = p_company), 0)), 0)
  FROM payments p
  WHERE p.company_id = p_company AND p.party_id = p_supplier
    AND p.currency_code IS NOT NULL AND p.currency_code <> 'PKR'
    AND COALESCE(p.status, '') <> 'reversed'
$$;

-- ---------- 5. AR Aging with foreign columns (browser-callable like get_ar_aging; RLS applies) ----------
CREATE OR REPLACE FUNCTION public.get_ar_aging_fc(p_company_id uuid, p_as_of_date date)
RETURNS TABLE(invoice_id integer, invoice_no text, date date, due_date date, total numeric, paid numeric,
              party_id integer, customer_name text, customer_id integer,
              currency_code text, total_fc numeric, paid_fc numeric)
LANGUAGE plpgsql
AS $$
#variable_conflict use_column
BEGIN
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
              WHEN a.invoice_id > 0 THEN COALESCE(i.paid_fc, 0)
              ELSE NULL::numeric END
  FROM get_ar_aging(p_company_id, p_as_of_date) a
  LEFT JOIN customers c ON c.id = a.customer_id AND c.company_id = p_company_id
  LEFT JOIN invoices i  ON a.invoice_id > 0 AND i.id = a.invoice_id AND i.company_id = p_company_id
  ORDER BY a.due_date;
END;
$$;

-- ---------- 6. AP Aging with foreign columns ----------
CREATE OR REPLACE FUNCTION public.get_ap_aging_fc(p_company_id uuid, p_as_of_date date)
RETURNS TABLE(invoice_id bigint, invoice_no text, date date, due_date date, total numeric, paid numeric,
              party_id bigint, supplier_name text, supplier_id bigint,
              currency_code text, total_fc numeric, paid_fc numeric)
LANGUAGE plpgsql
AS $$
#variable_conflict use_column
BEGIN
  RETURN QUERY
  SELECT a.invoice_id, a.invoice_no, a.date, a.due_date, a.total, a.paid, a.party_id, a.supplier_name, a.supplier_id,
         COALESCE(s.currency_code, 'PKR')::text,
         CASE WHEN COALESCE(s.currency_code, 'PKR') = 'PKR' THEN NULL::numeric
              WHEN a.invoice_no = 'Opening Balance'  THEN COALESCE(s.opening_fc, 0)
              WHEN a.invoice_no = 'Unapplied Advance' THEN 0::numeric
              WHEN a.invoice_id > 0 THEN COALESCE(i.total_fc, 0)
              ELSE NULL::numeric END,
         CASE WHEN COALESCE(s.currency_code, 'PKR') = 'PKR' THEN NULL::numeric
              WHEN a.invoice_no = 'Opening Balance'
                THEN CASE WHEN a.paid >= a.total THEN COALESCE(s.opening_fc, 0)
                          WHEN COALESCE(s.opening_rate, 0) > 0 THEN round(a.paid / s.opening_rate, 2) ELSE 0 END
              WHEN a.invoice_no = 'Unapplied Advance' THEN mc_supplier_advance_fc(p_company_id, s.id::integer)
              WHEN a.invoice_id > 0 THEN COALESCE(i.paid_fc, 0)
              ELSE NULL::numeric END
  FROM get_ap_aging(p_company_id, p_as_of_date) a
  LEFT JOIN suppliers s ON s.id = a.supplier_id AND s.company_id = p_company_id
  LEFT JOIN invoices i  ON a.invoice_id > 0 AND i.id = a.invoice_id AND i.company_id = p_company_id
  ORDER BY a.due_date;
END;
$$;

COMMIT;
