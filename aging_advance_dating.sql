-- =====================================================================
-- AGING - dated advances + speed (AR and AP)
-- 1) Each open advance (customer receipt / vendor payment) now shows as its own "Unapplied Advance" line,
--    dated by the real receipt / payment date, so it falls in the right age column (was: always today).
-- 2) Advances for ALL customers / vendors are now worked out in one pass (was: one search per customer).
-- Totals per customer / vendor do not change. Foreign-currency advances are split in proportion.
-- Safe: takes a backup of the 4 live functions first (table aging_fn_backup_20261212), patches the live text
--       (nothing else in them changes), then compares old and new for EVERY company. Any difference = it
--       stops and nothing is changed. Safe to run twice. Undo: aging_advance_dating_rollback.sql
-- Run time: up to a minute or two (it checks every company).
-- =====================================================================

-- ---------- 1. Backup of the live functions (kept from the first run only) ----------
CREATE TABLE IF NOT EXISTS public.aging_fn_backup_20261212 (
  fn text PRIMARY KEY, def text NOT NULL, saved_at timestamptz NOT NULL DEFAULT now());

INSERT INTO public.aging_fn_backup_20261212 (fn, def)
SELECT p.proname, pg_get_functiondef(p.oid)
FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND p.proname IN ('get_ap_aging_asof','get_ar_aging_asof','get_ap_aging_asof_fc','get_ar_aging_asof_fc')
ON CONFLICT (fn) DO NOTHING;

DO $$
BEGIN
  IF (SELECT count(*) FROM public.aging_fn_backup_20261212) <> 4 THEN
    RAISE EXCEPTION 'Stopped: expected the 4 aging functions to be backed up, found %.',
      (SELECT count(*) FROM public.aging_fn_backup_20261212);
  END IF;
END $$;

-- ---------- 2. Vendor advances: one line per open payment, one pass for all vendors ----------
CREATE OR REPLACE FUNCTION public.supplier_advance_lines_asof(p_company_id uuid, p_as_of_date date)
RETURNS TABLE(supplier_id bigint, line_id bigint, pay_date date, amt numeric)
LANGUAGE sql STABLE
SET search_path TO 'public'
AS $fn$
  WITH pay AS (
    SELECT p.id AS payment_id, p.party_id AS pid,
           COALESCE(p.payment_date, p.date, p_as_of_date) AS pdate,
           SUM(jl.debit - jl.credit) AS net
    FROM journal_lines jl
    JOIN accounts a ON a.id = jl.account_id
    JOIN journal_entries je ON je.id = jl.entry_id
    JOIN payments p ON p.id = jl.source_id AND p.company_id = p_company_id
    WHERE a.code = '2000' AND jl.company_id = p_company_id AND je.date <= p_as_of_date
      AND jl.source_type IN ('payment', 'payment_reversal')
    GROUP BY p.id, p.party_id, COALESCE(p.payment_date, p.date, p_as_of_date)
  ),
  used AS (
    SELECT x.payment_id, SUM(x.amt) AS amt
    FROM (
      SELECT pa.payment_id, pa.allocated_amount AS amt FROM payment_allocations pa
      UNION ALL
      SELECT sa.payment_id, sa.amount FROM supplier_opening_allocations sa WHERE sa.company_id = p_company_id
    ) x
    WHERE x.payment_id IN (SELECT payment_id FROM pay)
    GROUP BY x.payment_id
  ),
  open_pay AS (
    SELECT pay.payment_id, pay.pid, pay.pdate, GREATEST(0, pay.net - COALESCE(u.amt, 0)) AS room
    FROM pay LEFT JOIN used u ON u.payment_id = pay.payment_id
  ),
  refunded AS (
    SELECT ar.party_id AS pid, SUM(jl.credit - jl.debit) AS amt
    FROM journal_lines jl
    JOIN accounts a ON a.id = jl.account_id
    JOIN journal_entries je ON je.id = jl.entry_id
    JOIN advance_refunds ar ON ar.id = jl.source_id AND ar.party_type = 'supplier' AND ar.company_id = p_company_id
    WHERE a.code = '2000' AND jl.company_id = p_company_id AND je.date <= p_as_of_date
      AND jl.source_type IN ('supplier_refund', 'supplier_refund_reversal')
    GROUP BY ar.party_id
  ),
  alloc_bills AS (
    SELECT i.party_id AS pid, SUM(pa.allocated_amount) AS amt
    FROM payment_allocations pa
    JOIN invoices i ON i.id = pa.invoice_id
    LEFT JOIN payments p ON p.id = pa.payment_id
    WHERE i.company_id = p_company_id
      AND (p.id IS NULL OR COALESCE(p.payment_date, p.date) <= p_as_of_date)
    GROUP BY i.party_id
  ),
  alloc_open AS (
    SELECT sa.supplier_id AS pid, SUM(sa.amount) AS amt
    FROM supplier_opening_allocations sa
    LEFT JOIN payments p ON p.id = sa.payment_id
    WHERE sa.company_id = p_company_id
      AND COALESCE(p.payment_date, p.date, sa.created_at::date) <= p_as_of_date
    GROUP BY sa.supplier_id
  ),
  tot AS (
    SELECT s.id AS pid,
           GREATEST(0, COALESCE((SELECT SUM(pay.net) FROM pay WHERE pay.pid = s.id), 0)
                       - COALESCE(rf.amt, 0) - COALESCE(ab.amt, 0) - COALESCE(ao.amt, 0)) AS adv
    FROM suppliers s
    LEFT JOIN refunded rf ON rf.pid = s.id
    LEFT JOIN alloc_bills ab ON ab.pid = s.id
    LEFT JOIN alloc_open ao ON ao.pid = s.id
    WHERE s.company_id = p_company_id AND s.deleted_at IS NULL
  ),
  cand AS (
    SELECT o.pid, o.payment_id, o.pdate, o.room,
           COALESCE(SUM(o.room) OVER (PARTITION BY o.pid ORDER BY o.pdate DESC, o.payment_id DESC
                                      ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING), 0) AS before_amt
    FROM open_pay o WHERE o.room > 0
  ),
  dated AS (
    SELECT t.pid, c.payment_id, c.pdate, LEAST(c.room, t.adv - c.before_amt) AS amt
    FROM tot t JOIN cand c ON c.pid = t.pid
    WHERE t.adv - c.before_amt > 0
  ),
  rest AS (
    SELECT t.pid, t.adv - COALESCE((SELECT SUM(d.amt) FROM dated d WHERE d.pid = t.pid), 0) AS amt
    FROM tot t WHERE t.adv > 0
  )
  SELECT d.pid::bigint, (-(d.payment_id + 3000000))::bigint, d.pdate, d.amt FROM dated d
  UNION ALL
  SELECT r.pid::bigint, (-(r.pid + 1000000))::bigint, p_as_of_date, r.amt FROM rest r WHERE r.amt > 0
$fn$;

-- ---------- 3. Customer advances: one line per open receipt, one pass for all customers ----------
CREATE OR REPLACE FUNCTION public.customer_advance_lines_asof(p_company_id uuid, p_as_of_date date)
RETURNS TABLE(customer_id integer, line_id integer, pay_date date, amt numeric)
LANGUAGE sql STABLE
SET search_path TO 'public'
AS $fn$
  WITH rec AS (
    SELECT r.id AS receipt_id, r.party_id AS pid,
           COALESCE(r.date, p_as_of_date) AS rdate,
           SUM(jl.credit - jl.debit) AS net
    FROM journal_lines jl
    JOIN accounts a ON a.id = jl.account_id
    JOIN journal_entries je ON je.id = jl.entry_id
    JOIN receipts r ON r.id = jl.source_id AND r.company_id = p_company_id
    WHERE a.code = '1100' AND jl.company_id = p_company_id AND je.date <= p_as_of_date
      AND jl.source_type IN ('receipt', 'receipt_reversal')
    GROUP BY r.id, r.party_id, COALESCE(r.date, p_as_of_date)
  ),
  used AS (
    SELECT x.receipt_id, SUM(x.amt) AS amt
    FROM (
      SELECT ra.receipt_id, ra.amount AS amt FROM receipt_allocations ra
      UNION ALL
      SELECT oa.receipt_id, oa.amount FROM customer_opening_allocations oa WHERE oa.company_id = p_company_id
    ) x
    WHERE x.receipt_id IN (SELECT receipt_id FROM rec)
    GROUP BY x.receipt_id
  ),
  open_rec AS (
    SELECT rec.receipt_id, rec.pid, rec.rdate, GREATEST(0, rec.net - COALESCE(u.amt, 0)) AS room
    FROM rec LEFT JOIN used u ON u.receipt_id = rec.receipt_id
  ),
  refunded AS (
    SELECT ar.party_id AS pid, SUM(jl.debit - jl.credit) AS amt
    FROM journal_lines jl
    JOIN accounts a ON a.id = jl.account_id
    JOIN journal_entries je ON je.id = jl.entry_id
    JOIN advance_refunds ar ON ar.id = jl.source_id AND ar.party_type = 'customer' AND ar.company_id = p_company_id
    WHERE a.code = '1100' AND jl.company_id = p_company_id AND je.date <= p_as_of_date
      AND jl.source_type IN ('customer_refund', 'customer_refund_reversal')
    GROUP BY ar.party_id
  ),
  alloc_inv AS (
    SELECT i.party_id AS pid, SUM(ra.amount) AS amt
    FROM receipt_allocations ra
    JOIN invoices i ON i.id = ra.invoice_id
    LEFT JOIN receipts r ON r.id = ra.receipt_id
    WHERE i.company_id = p_company_id
      AND (r.date IS NULL OR r.date <= p_as_of_date)
    GROUP BY i.party_id
  ),
  alloc_open AS (
    SELECT oa.customer_id AS pid, SUM(oa.amount) AS amt
    FROM customer_opening_allocations oa
    LEFT JOIN receipts r ON r.id = oa.receipt_id
    WHERE oa.company_id = p_company_id
      AND COALESCE(r.date, oa.created_at::date) <= p_as_of_date
    GROUP BY oa.customer_id
  ),
  tot AS (
    SELECT c.id AS pid,
           GREATEST(0, COALESCE((SELECT SUM(rec.net) FROM rec WHERE rec.pid = c.id), 0)
                       - COALESCE(rf.amt, 0) - COALESCE(ai.amt, 0) - COALESCE(ao.amt, 0)) AS adv
    FROM customers c
    LEFT JOIN refunded rf ON rf.pid = c.id
    LEFT JOIN alloc_inv ai ON ai.pid = c.id
    LEFT JOIN alloc_open ao ON ao.pid = c.id
    WHERE c.company_id = p_company_id AND c.deleted_at IS NULL
  ),
  cand AS (
    SELECT o.pid, o.receipt_id, o.rdate, o.room,
           COALESCE(SUM(o.room) OVER (PARTITION BY o.pid ORDER BY o.rdate DESC, o.receipt_id DESC
                                      ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING), 0) AS before_amt
    FROM open_rec o WHERE o.room > 0
  ),
  dated AS (
    SELECT t.pid, c.receipt_id, c.rdate, LEAST(c.room, t.adv - c.before_amt) AS amt
    FROM tot t JOIN cand c ON c.pid = t.pid
    WHERE t.adv - c.before_amt > 0
  ),
  rest AS (
    SELECT t.pid, t.adv - COALESCE((SELECT SUM(d.amt) FROM dated d WHERE d.pid = t.pid), 0) AS amt
    FROM tot t WHERE t.adv > 0
  )
  SELECT d.pid::integer, (-(d.receipt_id + 3000000))::integer, d.rdate, d.amt FROM dated d
  UNION ALL
  SELECT r.pid::integer, (-(r.pid + 1000000))::integer, p_as_of_date, r.amt FROM rest r WHERE r.amt > 0
$fn$;

GRANT EXECUTE ON FUNCTION public.supplier_advance_lines_asof(uuid, date) TO authenticated;
GRANT EXECUTE ON FUNCTION public.customer_advance_lines_asof(uuid, date) TO authenticated;

-- ---------- 4. Temporary copies of the OLD report functions, used only for the comparison ----------
DO $$
DECLARE d text;
BEGIN
  SELECT def INTO d FROM public.aging_fn_backup_20261212 WHERE fn = 'get_ap_aging_asof';
  EXECUTE replace(d, 'FUNCTION public.get_ap_aging_asof(', 'FUNCTION public.zz_old_ap_aging_asof(');
  SELECT def INTO d FROM public.aging_fn_backup_20261212 WHERE fn = 'get_ar_aging_asof';
  EXECUTE replace(d, 'FUNCTION public.get_ar_aging_asof(', 'FUNCTION public.zz_old_ar_aging_asof(');
END $$;

-- ---------- 5. Patch the LIVE text of the 4 report functions (every anchor must be found exactly once) ----------
CREATE OR REPLACE FUNCTION pg_temp.aging_rep(def text, old text, new text, fn text) RETURNS text
LANGUAGE plpgsql AS $f$
DECLARE n int;
BEGIN
  n := (length(def) - length(replace(def, old, ''))) / length(old);
  IF n <> 1 THEN
    RAISE EXCEPTION 'Stopped: in % expected 1 place to change but found % (looking for: %). Nothing was changed.', fn, n, left(old, 70);
  END IF;
  RETURN replace(def, old, new);
END $f$;

DO $$
DECLARE d text;
BEGIN
  -- AP report
  SELECT pg_get_functiondef(p.oid) INTO d FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
   WHERE n.nspname = 'public' AND p.proname = 'get_ap_aging_asof';
  IF position('supplier_advance_lines_asof' IN d) = 0 THEN
    d := pg_temp.aging_rep(d,
      'SELECT (-(s.id + 1000000))::BIGINT, ''Unapplied Advance'', p_as_of_date, p_as_of_date, 0::numeric,',
      'SELECT adv.line_id::BIGINT, ''Unapplied Advance'', adv.pay_date, adv.pay_date, 0::numeric,', 'get_ap_aging_asof');
    d := pg_temp.aging_rep(d,
      'CROSS JOIN LATERAL (SELECT get_supplier_advance_asof(p_company_id, s.id, p_as_of_date) AS amt) adv',
      'JOIN supplier_advance_lines_asof(p_company_id, p_as_of_date) adv ON adv.supplier_id = s.id', 'get_ap_aging_asof');
    EXECUTE d;
  END IF;

  -- AR report
  SELECT pg_get_functiondef(p.oid) INTO d FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
   WHERE n.nspname = 'public' AND p.proname = 'get_ar_aging_asof';
  IF position('customer_advance_lines_asof' IN d) = 0 THEN
    d := pg_temp.aging_rep(d,
      'SELECT -(c.id + 1000000), ''Unapplied Advance'', p_as_of_date, p_as_of_date, 0::numeric,',
      'SELECT adv.line_id, ''Unapplied Advance'', adv.pay_date, adv.pay_date, 0::numeric,', 'get_ar_aging_asof');
    d := pg_temp.aging_rep(d,
      'CROSS JOIN LATERAL (SELECT get_customer_advance_asof(p_company_id, c.id, p_as_of_date) AS amt) adv',
      'JOIN customer_advance_lines_asof(p_company_id, p_as_of_date) adv ON adv.customer_id = c.id', 'get_ar_aging_asof');
    EXECUTE d;
  END IF;

  -- AP report with foreign columns: split the foreign advance in proportion over the dated lines
  SELECT pg_get_functiondef(p.oid) INTO d FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
   WHERE n.nspname = 'public' AND p.proname = 'get_ap_aging_asof_fc';
  IF position('OVER (PARTITION BY a.supplier_id)' IN d) = 0 THEN
    d := pg_temp.aging_rep(d,
      'WHEN a.invoice_no = ''Unapplied Advance'' THEN mc_supplier_advance_fc(p_company_id, s.id::integer)',
      'WHEN a.invoice_no = ''Unapplied Advance'' THEN round(mc_supplier_advance_fc(p_company_id, s.id::integer) * a.paid / NULLIF(SUM(a.paid) FILTER (WHERE a.invoice_no = ''Unapplied Advance'') OVER (PARTITION BY a.supplier_id), 0), 2)',
      'get_ap_aging_asof_fc');
    EXECUTE d;
  END IF;

  -- AR report with foreign columns
  SELECT pg_get_functiondef(p.oid) INTO d FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
   WHERE n.nspname = 'public' AND p.proname = 'get_ar_aging_asof_fc';
  IF position('OVER (PARTITION BY a.customer_id)' IN d) = 0 THEN
    d := pg_temp.aging_rep(d,
      'WHEN a.invoice_no = ''Unapplied Advance'' THEN mc_customer_advance_fc(p_company_id, c.id)',
      'WHEN a.invoice_no = ''Unapplied Advance'' THEN round(mc_customer_advance_fc(p_company_id, c.id) * a.paid / NULLIF(SUM(a.paid) FILTER (WHERE a.invoice_no = ''Unapplied Advance'') OVER (PARTITION BY a.customer_id), 0), 2)',
      'get_ar_aging_asof_fc');
    EXECUTE d;
  END IF;
END $$;

-- ---------- 6. Check: old and new must agree for EVERY company (else everything above is undone) ----------
DO $$
DECLARE c record; d date; bad int; chk int := 0;
BEGIN
  FOR c IN SELECT id, name FROM public.companies LOOP
    -- 6a. advance per vendor / customer, today and 45 days ago
    FOREACH d IN ARRAY ARRAY[current_date, current_date - 45] LOOP
      SELECT count(*) INTO bad FROM (
        SELECT s.id, COALESCE(l.amt, 0) AS n, get_supplier_advance_asof(c.id, s.id, d) AS o
        FROM suppliers s
        LEFT JOIN (SELECT supplier_id, SUM(amt) AS amt FROM supplier_advance_lines_asof(c.id, d) GROUP BY supplier_id) l
               ON l.supplier_id = s.id
        WHERE s.company_id = c.id AND s.deleted_at IS NULL) x
      WHERE x.n <> x.o;
      IF bad > 0 THEN RAISE EXCEPTION 'Stopped: vendor advance differs for % vendor(s) in company % (date %). Nothing was changed.', bad, c.name, d; END IF;

      SELECT count(*) INTO bad FROM (
        SELECT cu.id, COALESCE(l.amt, 0) AS n, get_customer_advance_asof(c.id, cu.id, d) AS o
        FROM customers cu
        LEFT JOIN (SELECT customer_id, SUM(amt) AS amt FROM customer_advance_lines_asof(c.id, d) GROUP BY customer_id) l
               ON l.customer_id = cu.id
        WHERE cu.company_id = c.id AND cu.deleted_at IS NULL) x
      WHERE x.n <> x.o;
      IF bad > 0 THEN RAISE EXCEPTION 'Stopped: customer advance differs for % customer(s) in company % (date %). Nothing was changed.', bad, c.name, d; END IF;
      chk := chk + 1;
    END LOOP;

    -- 6b. whole report: every row except the advance lines is identical, and each party's net balance is identical
    SELECT count(*) INTO bad FROM (
      (SELECT invoice_id, invoice_no, date, due_date, total, paid, party_id FROM zz_old_ap_aging_asof(c.id, current_date) WHERE invoice_no <> 'Unapplied Advance'
       EXCEPT SELECT invoice_id, invoice_no, date, due_date, total, paid, party_id FROM get_ap_aging_asof(c.id, current_date) WHERE invoice_no <> 'Unapplied Advance')
      UNION ALL
      (SELECT invoice_id, invoice_no, date, due_date, total, paid, party_id FROM get_ap_aging_asof(c.id, current_date) WHERE invoice_no <> 'Unapplied Advance'
       EXCEPT SELECT invoice_id, invoice_no, date, due_date, total, paid, party_id FROM zz_old_ap_aging_asof(c.id, current_date) WHERE invoice_no <> 'Unapplied Advance')) x;
    IF bad > 0 THEN RAISE EXCEPTION 'Stopped: AP report rows differ in company % . Nothing was changed.', c.name; END IF;

    SELECT count(*) INTO bad FROM (
      SELECT COALESCE(o.sid, n.sid) AS sid, COALESCE(o.bal, 0) AS ob, COALESCE(n.bal, 0) AS nb
      FROM (SELECT supplier_id AS sid, SUM(total - paid) AS bal FROM zz_old_ap_aging_asof(c.id, current_date) GROUP BY supplier_id) o
      FULL JOIN (SELECT supplier_id AS sid, SUM(total - paid) AS bal FROM get_ap_aging_asof(c.id, current_date) GROUP BY supplier_id) n ON n.sid = o.sid) x
    WHERE x.ob <> x.nb;
    IF bad > 0 THEN RAISE EXCEPTION 'Stopped: AP balances differ for % vendor(s) in company %. Nothing was changed.', bad, c.name; END IF;

    SELECT count(*) INTO bad FROM (
      (SELECT invoice_id, invoice_no, date, due_date, total, paid, party_id FROM zz_old_ar_aging_asof(c.id, current_date) WHERE invoice_no <> 'Unapplied Advance'
       EXCEPT SELECT invoice_id, invoice_no, date, due_date, total, paid, party_id FROM get_ar_aging_asof(c.id, current_date) WHERE invoice_no <> 'Unapplied Advance')
      UNION ALL
      (SELECT invoice_id, invoice_no, date, due_date, total, paid, party_id FROM get_ar_aging_asof(c.id, current_date) WHERE invoice_no <> 'Unapplied Advance'
       EXCEPT SELECT invoice_id, invoice_no, date, due_date, total, paid, party_id FROM zz_old_ar_aging_asof(c.id, current_date) WHERE invoice_no <> 'Unapplied Advance')) x;
    IF bad > 0 THEN RAISE EXCEPTION 'Stopped: AR report rows differ in company % . Nothing was changed.', c.name; END IF;

    SELECT count(*) INTO bad FROM (
      SELECT COALESCE(o.cid, n.cid) AS cid, COALESCE(o.bal, 0) AS ob, COALESCE(n.bal, 0) AS nb
      FROM (SELECT customer_id AS cid, SUM(total - paid) AS bal FROM zz_old_ar_aging_asof(c.id, current_date) GROUP BY customer_id) o
      FULL JOIN (SELECT customer_id AS cid, SUM(total - paid) AS bal FROM get_ar_aging_asof(c.id, current_date) GROUP BY customer_id) n ON n.cid = o.cid) x
    WHERE x.ob <> x.nb;
    IF bad > 0 THEN RAISE EXCEPTION 'Stopped: AR balances differ for % customer(s) in company %. Nothing was changed.', bad, c.name; END IF;
  END LOOP;
  RAISE NOTICE 'All checks passed (% advance comparisons across all companies).', chk;
END $$;

-- ---------- 7. Remove the temporary comparison copies ----------
DROP FUNCTION public.zz_old_ap_aging_asof(uuid, date);
DROP FUNCTION public.zz_old_ar_aging_asof(uuid, date);

-- ---------- 8. Result (all four must say patched = true) ----------
SELECT p.proname AS function_name,
       (pg_get_functiondef(p.oid) ILIKE '%advance_lines_asof%' OR pg_get_functiondef(p.oid) ILIKE '%OVER (PARTITION BY a.%') AS patched
FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public' AND p.proname IN ('get_ap_aging_asof','get_ar_aging_asof','get_ap_aging_asof_fc','get_ar_aging_asof_fc')
ORDER BY 1;
