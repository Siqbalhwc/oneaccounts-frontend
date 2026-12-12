-- =====================================================================
-- ONE-TIME REPAIR (Shahid Iqbal & Co): customers 142 and 274 - receipts that were used twice.
-- Customer 142: receipts 106 and 197 were also attached to invoice 631 (27,500 + 11,000). That money is moved onto receipts
--   250 and 271, which still have free balance. 3,510 stays free on receipt 271 (the customer's real advance).
-- Customer 274: receipt 260 was over by 1,400, which is moved onto receipt 268 (it holds exactly 1,400 unused).
-- Every invoice keeps exactly the same paid amount. Only the receipt behind the payment changes.
-- Run receipt_alloc_company_fix.sql first (already done). The script checks every row and stops without changing anything
-- if the data is not exactly as expected. A copy of the old rows is kept.
-- =====================================================================
CREATE TABLE IF NOT EXISTS public.receipt_allocations_backup_cust142_274 AS
  SELECT * FROM public.receipt_allocations WHERE receipt_id IN (106, 197, 260, 250, 271, 268);

CREATE OR REPLACE FUNCTION pg_temp.ra_free(rid integer) RETURNS numeric LANGUAGE sql AS $$
  SELECT r.amount + COALESCE((SELECT SUM(w.amount) FROM public.receipt_withholding w WHERE w.receipt_id = r.id), 0)
         - COALESCE((SELECT SUM(a.amount) FROM public.receipt_allocations a WHERE a.receipt_id = r.id), 0)
         - COALESCE((SELECT SUM(o.amount) FROM public.customer_opening_allocations o WHERE o.receipt_id = r.id), 0)
  FROM public.receipts r WHERE r.id = rid
$$;

CREATE OR REPLACE FUNCTION pg_temp.ra_move(from_row integer, to_receipt integer, amt numeric, co uuid) RETURNS void LANGUAGE plpgsql AS $$
DECLARE v_inv integer; v_amt numeric;
BEGIN
  SELECT invoice_id, amount INTO v_inv, v_amt FROM public.receipt_allocations WHERE id = from_row FOR UPDATE;
  IF v_inv IS NULL OR v_amt < amt THEN RAISE EXCEPTION 'Row % cannot give %. Nothing was changed.', from_row, amt; END IF;
  IF v_amt = amt THEN DELETE FROM public.receipt_allocations WHERE id = from_row;
  ELSE UPDATE public.receipt_allocations SET amount = amount - amt WHERE id = from_row; END IF;
  UPDATE public.receipt_allocations SET amount = amount + amt WHERE receipt_id = to_receipt AND invoice_id = v_inv;
  IF NOT FOUND THEN
    INSERT INTO public.receipt_allocations (receipt_id, invoice_id, amount, company_id) VALUES (to_receipt, v_inv, amt, co);
  END IF;
END $$;

DO $repair$
DECLARE
  co constant uuid := '4090a028-e4de-4051-b160-52fe2615eaae';
  ok boolean; b631 numeric; b612 numeric;
BEGIN
  SELECT count(*) = 5 AND bool_and((id = 123 AND receipt_id = 106 AND invoice_id = 315 AND amount = 27500)
                                OR (id = 284 AND receipt_id = 106 AND invoice_id = 631 AND amount = 27500)
                                OR (id = 207 AND receipt_id = 197 AND invoice_id = 499 AND amount = 11000)
                                OR (id = 285 AND receipt_id = 197 AND invoice_id = 631 AND amount = 11000)
                                OR (id = 271 AND receipt_id = 260 AND invoice_id = 612 AND amount = 132400))
    INTO ok FROM public.receipt_allocations WHERE id IN (123, 284, 207, 285, 271);
  IF NOT COALESCE(ok, false) THEN RAISE EXCEPTION 'The allocation rows are not as expected (already repaired, or changed). Nothing was changed.'; END IF;
  IF pg_temp.ra_free(106) <> -27500 OR pg_temp.ra_free(197) <> -11000 OR pg_temp.ra_free(260) <> -1400
     OR pg_temp.ra_free(250) <> 9350 OR pg_temp.ra_free(271) <> 32660 OR pg_temp.ra_free(268) <> 1400 THEN
    RAISE EXCEPTION 'The free balances of the receipts are not as expected. Nothing was changed.';
  END IF;

  SELECT COALESCE(SUM(amount), 0) INTO b631 FROM public.receipt_allocations WHERE invoice_id = 631;
  SELECT COALESCE(SUM(amount), 0) INTO b612 FROM public.receipt_allocations WHERE invoice_id = 612;

  PERFORM pg_temp.ra_move(284, 250, 9350, co);      -- invoice 631: 27,500 from receipt 106 -> 9,350 on 250 and 18,150 on 271
  PERFORM pg_temp.ra_move(284, 271, 18150, co);
  PERFORM pg_temp.ra_move(285, 271, 11000, co);     -- invoice 631: 11,000 from receipt 197 -> receipt 271
  PERFORM pg_temp.ra_move(271, 268, 1400, co);      -- invoice 612: 1,400 from receipt 260 -> receipt 268

  IF pg_temp.ra_free(106) <> 0 OR pg_temp.ra_free(197) <> 0 OR pg_temp.ra_free(260) <> 0
     OR pg_temp.ra_free(250) <> 0 OR pg_temp.ra_free(268) <> 0 OR pg_temp.ra_free(271) <> 3510
     OR (SELECT COALESCE(SUM(amount), 0) FROM public.receipt_allocations WHERE invoice_id = 631) <> b631
     OR (SELECT COALESCE(SUM(amount), 0) FROM public.receipt_allocations WHERE invoice_id = 612) <> b612 THEN
    RAISE EXCEPTION 'The result did not match what was expected. Everything was rolled back.';
  END IF;
END
$repair$;

SELECT r.id AS receipt, r.party_id, r.amount AS receipt_amount, pg_temp.ra_free(r.id) AS free_after
  FROM public.receipts r WHERE r.id IN (106, 197, 250, 271, 260, 268) ORDER BY r.party_id, r.id;
