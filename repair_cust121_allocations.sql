-- =====================================================================
-- ONE-TIME REPAIR: Ahsan Polywood (Shahid Iqbal & Co, customer 121) - receipts 161 and 184 were used twice.
-- Run receipt_alloc_company_fix.sql FIRST.
-- What it does: the 60,500 that was wrongly taken from receipts 161 and 184 is attached to receipt 332, which still had
--   exactly 60,500 unused. Each invoice keeps exactly the same paid amount. Only the receipt behind the payment changes.
-- It checks the rows are exactly as expected and stops without changing anything if they are not. A copy of the old rows is kept.
-- =====================================================================
CREATE TABLE IF NOT EXISTS public.receipt_allocations_backup_cust121 AS
  SELECT * FROM public.receipt_allocations WHERE id IN (341, 342, 343, 344);

DO $repair$
DECLARE ok boolean;
BEGIN
  SELECT count(*) = 4 AND
         bool_and((id = 341 AND receipt_id = 161 AND invoice_id = 695 AND amount = 40000)
               OR (id = 342 AND receipt_id = 184 AND invoice_id = 695 AND amount = 2210)
               OR (id = 343 AND receipt_id = 184 AND invoice_id = 777 AND amount = 18290)
               OR (id = 344 AND receipt_id = 332 AND invoice_id = 777 AND amount = 39500))
    INTO ok FROM public.receipt_allocations WHERE id IN (341, 342, 343, 344);
  IF NOT COALESCE(ok, false) THEN
    RAISE EXCEPTION 'The allocation rows are not as expected (already repaired, or changed). Nothing was changed.';
  END IF;

  UPDATE public.receipt_allocations SET receipt_id = 332, amount = 42210 WHERE id = 341;   -- 40,000 + 2,210 for invoice 695
  UPDATE public.receipt_allocations SET amount = 57790 WHERE id = 344;                      -- 39,500 + 18,290 for invoice 777
  DELETE FROM public.receipt_allocations WHERE id IN (342, 343);

  IF (SELECT COALESCE(SUM(amount), 0) FROM public.receipt_allocations WHERE receipt_id = 332) <> 100000
     OR (SELECT COALESCE(SUM(amount), 0) FROM public.receipt_allocations WHERE invoice_id = 695 AND id = 341) <> 42210
     OR (SELECT COALESCE(SUM(amount), 0) FROM public.receipt_allocations WHERE invoice_id = 777 AND receipt_id = 332) <> 57790 THEN
    RAISE EXCEPTION 'The result did not match what was expected. Everything was rolled back.';
  END IF;
END
$repair$;

SELECT ra.receipt_id, ra.invoice_id, ra.amount, ra.company_id FROM public.receipt_allocations ra
 WHERE ra.receipt_id IN (161, 184, 332) ORDER BY ra.receipt_id, ra.invoice_id;
