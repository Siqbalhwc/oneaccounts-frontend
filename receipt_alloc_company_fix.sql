-- =====================================================================
-- RECEIPT ALLOCATIONS - fix rows that have no company (46 rows found)
-- Why it matters: the browser cannot see those rows, so Aging showed receipts as "unapplied advance" and Apply Advance
--   could use the same receipt a second time. Totals in the SQL Editor looked fine, which hid the problem.
-- This script: (1) keeps a copy of the affected rows, (2) fills the company from the receipt (only when the receipt and
--   the invoice agree), (3) makes every future allocation fill its own company automatically, (4) lists any receipt that
--   is allocated for more than its amount, so we can see if other customers have the same double use.
-- No amounts are changed. Safe to run twice.
-- =====================================================================
CREATE TABLE IF NOT EXISTS public.receipt_allocations_backup_20261212 AS
  SELECT * FROM public.receipt_allocations WHERE company_id IS NULL;

UPDATE public.receipt_allocations ra
   SET company_id = r.company_id
  FROM public.receipts r
 WHERE ra.receipt_id = r.id AND ra.company_id IS NULL
   AND EXISTS (SELECT 1 FROM public.invoices i WHERE i.id = ra.invoice_id AND i.company_id = r.company_id);

CREATE OR REPLACE FUNCTION public.trg_ra_fill_company()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $$
BEGIN
  IF NEW.company_id IS NULL THEN
    SELECT r.company_id INTO NEW.company_id FROM receipts r WHERE r.id = NEW.receipt_id;
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_ra_fill_company ON public.receipt_allocations;
CREATE TRIGGER trg_ra_fill_company BEFORE INSERT OR UPDATE ON public.receipt_allocations
  FOR EACH ROW EXECUTE FUNCTION public.trg_ra_fill_company();

SELECT 'rows still without company' AS what, NULL::uuid AS company_id, NULL::bigint AS receipt_id, NULL::bigint AS party_id,
       NULL::date AS receipt_date, NULL::numeric AS receipt_amount, count(*)::numeric AS allocated
  FROM public.receipt_allocations WHERE company_id IS NULL
UNION ALL
SELECT 'receipt allocated for more than its amount', r.company_id, r.id::bigint, r.party_id::bigint, r.date,
       r.amount + COALESCE(w.amt, 0), COALESCE(a.amt, 0) + COALESCE(o.amt, 0)
  FROM public.receipts r
  LEFT JOIN LATERAL (SELECT SUM(x.amount) AS amt FROM public.receipt_withholding x WHERE x.receipt_id = r.id) w ON TRUE
  LEFT JOIN LATERAL (SELECT SUM(x.amount) AS amt FROM public.receipt_allocations x WHERE x.receipt_id = r.id) a ON TRUE
  LEFT JOIN LATERAL (SELECT SUM(x.amount) AS amt FROM public.customer_opening_allocations x WHERE x.receipt_id = r.id) o ON TRUE
 WHERE r.status IN ('posted', 'edited')
   AND COALESCE(a.amt, 0) + COALESCE(o.amt, 0) > r.amount + COALESCE(w.amt, 0) + 0.005
 ORDER BY 1, 2, 4, 5;
