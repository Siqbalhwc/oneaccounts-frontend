-- =====================================================================
-- OneAccounts - Multi-Currency Stage 4B-1: USD (foreign) BANK ACCOUNTS
-- Policy (agreed): spot-rate accounting. The ledger stays in PKR; the USD amount sits beside it on the bank line.
-- A USD bank accepts only USD receipts, payments and transfers; PKR <-> USD moves through Bank Transfer.
-- The PKR book value of a USD bank vs the USD balance at today's rate is shown read-only (Stage 5 will post the revaluation).
-- Safe to run twice. Run once in the Supabase SQL Editor.
-- =====================================================================
BEGIN;

-- ---------- 0. columns for transfers (reverse + foreign amount) ----------
ALTER TABLE public.bank_transfers
  ADD COLUMN IF NOT EXISTS currency_code      text,
  ADD COLUMN IF NOT EXISTS amount_fc          numeric,
  ADD COLUMN IF NOT EXISTS exchange_rate      numeric,
  ADD COLUMN IF NOT EXISTS reversed_at        timestamptz,
  ADD COLUMN IF NOT EXISTS reversal_entry_id  integer;

-- ---------- 1. a bank account can only become a foreign-currency account while it is clean ----------
CREATE OR REPLACE FUNCTION public.mc_guard_bank_currency() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF COALESCE(NEW.currency_code, 'PKR') = 'PKR' THEN
    IF TG_OP = 'UPDATE' AND COALESCE(OLD.currency_code, 'PKR') <> 'PKR'
       AND EXISTS (SELECT 1 FROM journal_lines jl WHERE jl.company_id = NEW.company_id AND jl.account_id = NEW.account_id) THEN
      RAISE EXCEPTION 'This bank account already has % entries, so it cannot be changed back to PKR.', OLD.currency_code;
    END IF;
    RETURN NEW;
  END IF;
  IF NOT mc_feature_on(NEW.company_id) THEN
    RAISE EXCEPTION 'Multi-Currency is not switched on for this company.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM currencies c WHERE c.company_id = NEW.company_id AND c.code = NEW.currency_code AND c.is_active) THEN
    RAISE EXCEPTION 'Currency % is not switched on for this company.', NEW.currency_code;
  END IF;
  IF TG_OP = 'INSERT' OR NEW.currency_code IS DISTINCT FROM OLD.currency_code OR NEW.account_id IS DISTINCT FROM OLD.account_id THEN
    IF EXISTS (SELECT 1 FROM journal_lines jl WHERE jl.company_id = NEW.company_id AND jl.account_id = NEW.account_id) THEN
      RAISE EXCEPTION 'The ledger account of this bank already has PKR entries, so it cannot become a % account. Create a new ledger account (a new 10xx account in the Chart of Accounts) for it.', NEW.currency_code;
    END IF;
    IF EXISTS (SELECT 1 FROM bank_accounts b WHERE b.company_id = NEW.company_id AND b.account_id = NEW.account_id AND b.id IS DISTINCT FROM NEW.id) THEN
      RAISE EXCEPTION 'This ledger account is already linked to another bank account. A % bank account needs a ledger account of its own.', NEW.currency_code;
    END IF;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS mc_guard_bank_currency ON public.bank_accounts;
CREATE TRIGGER mc_guard_bank_currency BEFORE INSERT OR UPDATE OF currency_code, account_id ON public.bank_accounts
  FOR EACH ROW EXECUTE FUNCTION public.mc_guard_bank_currency();

-- ---------- 2. every line on a foreign bank's ledger account must carry its foreign amount ----------
-- (also blocks PKR receipts / payments / cash sales / manual journals from touching a USD bank by mistake)
CREATE OR REPLACE FUNCTION public.mc_guard_bank_lines() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE v_ccy text; v_name text;
BEGIN
  IF COALESCE(NEW.debit, 0) = COALESCE(NEW.credit, 0) THEN RETURN NEW; END IF;
  SELECT b.currency_code, b.bank_name INTO v_ccy, v_name
    FROM bank_accounts b
   WHERE b.account_id = NEW.account_id AND b.company_id = NEW.company_id AND COALESCE(b.currency_code, 'PKR') <> 'PKR'
   LIMIT 1;
  IF v_ccy IS NULL THEN RETURN NEW; END IF;
  IF NEW.currency_code IS DISTINCT FROM v_ccy OR NEW.amount_currency IS NULL OR NEW.amount_currency = 0
     OR (COALESCE(NEW.debit,0) > COALESCE(NEW.credit,0)) <> (NEW.amount_currency > 0) THEN
    RAISE EXCEPTION 'The bank account "%" holds % only. Every entry on it must be in % (use a % receipt or payment, or Bank Transfer).',
      v_name, v_ccy, v_ccy, v_ccy;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS mc_guard_bank_lines ON public.journal_lines;
CREATE TRIGGER mc_guard_bank_lines BEFORE INSERT OR UPDATE OF account_id, debit, credit, amount_currency, currency_code ON public.journal_lines
  FOR EACH ROW EXECUTE FUNCTION public.mc_guard_bank_lines();

-- ---------- 3. foreign receipt: may now go into a bank of the SAME currency ----------
CREATE OR REPLACE FUNCTION public.mc_receipt_post_fc(p_company_id uuid, p_party_id integer, p_receipt_id integer, p_date date, p_code text, p_amount_fc numeric, p_rate numeric, p_cash_pkr numeric, p_bank_account_id integer, p_allocations jsonb, p_opening_fc numeric, p_reference text, p_notes text, p_user_email text)
 RETURNS jsonb
 LANGUAGE plpgsql
AS $function$
DECLARE
  v_amount_fc numeric := ROUND(COALESCE(p_amount_fc,0), 2);
  v_open_fc numeric := ROUND(COALESCE(p_opening_fc,0), 2);
  v_cash numeric; v_rate numeric; v_guard numeric;
  v_bank_gl integer; v_bank_cur text; v_ar integer; v_gain integer; v_loss integer;
  v_alloc jsonb; v_inv record; v_a_fc numeric; v_rem_fc numeric; v_carry numeric;
  v_sum_fc numeric := 0; v_carry_total numeric := 0;
  v_adv_fc numeric; v_adv_pkr numeric; v_fx numeric;
  v_cust record; v_open_total numeric; v_open_paid numeric; v_open_paid_fc numeric; v_open_rem_fc numeric; v_open_carry numeric;
  v_no text; v_seq integer; v_id integer; v_je integer; v_entry_no text;
BEGIN
  PERFORM set_config('mc.allow_foreign_doc', 'on', true);
  IF v_amount_fc <= 0 THEN RAISE EXCEPTION 'Enter the % amount received.', p_code; END IF;
  IF p_cash_pkr IS NOT NULL AND p_cash_pkr > 0 THEN
    v_cash := ROUND(p_cash_pkr, 2); v_rate := ROUND(v_cash / v_amount_fc, 6);
  ELSIF p_rate IS NOT NULL AND p_rate > 0 THEN
    v_rate := ROUND(p_rate, 6); v_cash := ROUND(v_amount_fc * v_rate, 2);
  ELSE
    RAISE EXCEPTION 'Enter the % exchange rate, or the PKR amount actually received.', p_code;
  END IF;

  SELECT COALESCE(SUM(ROUND((e->>'amount')::numeric, 2)), 0) INTO v_guard
    FROM jsonb_array_elements(COALESCE(p_allocations,'[]'::jsonb)) e
   WHERE NULLIF(e->>'invoice_id','') IS NOT NULL AND (e->>'amount')::numeric > 0;
  IF v_guard + GREATEST(v_open_fc,0) > v_amount_fc + 0.005 THEN
    RAISE EXCEPTION 'Allocated amount cannot exceed the receipt amount (%). Reduce the allocation or increase the amount.', v_amount_fc;
  END IF;

  SELECT account_id, COALESCE(currency_code,'PKR') INTO v_bank_gl, v_bank_cur FROM bank_accounts WHERE id = p_bank_account_id AND company_id = p_company_id;
  IF v_bank_gl IS NULL THEN RAISE EXCEPTION 'Bank account ID % not found', p_bank_account_id; END IF;
  -- Stage 4B: a PKR bank, or a bank in the SAME currency as the receipt
  IF v_bank_cur <> 'PKR' AND v_bank_cur <> p_code THEN
    RAISE EXCEPTION 'This bank account holds %, but the receipt is in %. Choose a % or a PKR bank account.', v_bank_cur, p_code, p_code;
  END IF;
  SELECT id INTO v_ar FROM accounts WHERE code = '1100' AND company_id = p_company_id;
  IF v_ar IS NULL THEN RAISE EXCEPTION 'AR account (1100) not found'; END IF;
  SELECT gain_account_id, loss_account_id INTO v_gain, v_loss FROM mc_company_setup WHERE company_id = p_company_id;

  IF p_receipt_id IS NULL THEN
    v_seq := get_next_receipt_seq(p_company_id, p_date);
    v_no := 'REC/' || TO_CHAR(p_date,'YYYYMM') || '/' || LPAD(v_seq::text, 4, '0');
    INSERT INTO receipts (receipt_no, company_id, party_id, date, amount, bank_account_id, reference, notes,
                          created_by, updated_by, status, currency_code, exchange_rate, amount_fc)
    VALUES (v_no, p_company_id, p_party_id, p_date, v_cash, p_bank_account_id, p_reference, p_notes,
            p_user_email, p_user_email, 'posted', p_code, v_rate, v_amount_fc)
    RETURNING id INTO v_id;
    v_entry_no := 'JE-REC-' || v_no;
  ELSE
    v_id := p_receipt_id;
    SELECT receipt_no INTO v_no FROM receipts WHERE id = v_id AND company_id = p_company_id;
    UPDATE receipts SET party_id = p_party_id, date = p_date, amount = v_cash, bank_account_id = p_bank_account_id,
           reference = p_reference, notes = p_notes, status = 'edited', updated_by = public.get_acting_user_label(p_user_email),
           currency_code = p_code, exchange_rate = v_rate, amount_fc = v_amount_fc
     WHERE id = v_id AND company_id = p_company_id;
    v_entry_no := 'JE-EDIT-' || v_no || '-' || TO_CHAR(NOW(),'YYYYMMDDHH24MISS');
  END IF;

  -- allocate to invoices, each at ITS OWN booking rate; the last payment clears the invoice to the paisa
  FOR v_alloc IN SELECT * FROM jsonb_array_elements(COALESCE(p_allocations,'[]'::jsonb)) LOOP
    CONTINUE WHEN NULLIF(v_alloc->>'invoice_id','') IS NULL;
    v_a_fc := ROUND((v_alloc->>'amount')::numeric, 2);
    CONTINUE WHEN v_a_fc <= 0;
    SELECT id, total, COALESCE(paid,0) AS paid, total_fc, COALESCE(paid_fc,0) AS paid_fc, exchange_rate INTO v_inv
      FROM invoices
     WHERE id = (v_alloc->>'invoice_id')::integer AND company_id = p_company_id AND party_id = p_party_id
       AND type = 'sale' AND currency_code = p_code AND status IS DISTINCT FROM 'Returned' AND deleted_at IS NULL
     FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Invoice % is not an open % invoice of this customer.', (v_alloc->>'invoice_id'), p_code; END IF;
    v_rem_fc := ROUND(v_inv.total_fc - v_inv.paid_fc, 2);
    IF v_a_fc > v_rem_fc + 0.005 THEN
      RAISE EXCEPTION 'The amount allocated to an invoice (%) is more than what is still due on it (%).', v_a_fc, v_rem_fc;
    END IF;
    IF ABS(v_a_fc - v_rem_fc) <= 0.005 THEN
      v_a_fc := v_rem_fc; v_carry := ROUND(v_inv.total - v_inv.paid, 2);
    ELSE
      v_carry := ROUND(v_a_fc * v_inv.exchange_rate, 2);
    END IF;
    INSERT INTO receipt_allocations (receipt_id, invoice_id, amount, amount_fc, company_id)
    VALUES (v_id, v_inv.id, v_carry, v_a_fc, p_company_id);
    UPDATE invoices SET paid = COALESCE(paid,0) + v_carry, paid_fc = COALESCE(paid_fc,0) + v_a_fc,
                        status = mc_alloc_status(COALESCE(paid_fc,0) + v_a_fc, total_fc)
     WHERE id = v_inv.id AND company_id = p_company_id;
    v_sum_fc := v_sum_fc + v_a_fc; v_carry_total := v_carry_total + v_carry;
  END LOOP;

  -- opening balance (in the customer's currency, valued at the rate stored with it)
  IF v_open_fc > 0 THEN
    SELECT id, opening_fc, opening_rate INTO v_cust FROM customers WHERE id = p_party_id AND company_id = p_company_id FOR UPDATE;
    IF v_cust.opening_fc IS NULL OR v_cust.opening_fc <= 0 OR v_cust.opening_rate IS NULL THEN
      RAISE EXCEPTION 'This customer has no foreign-currency opening balance to pay.';
    END IF;
    SELECT COALESCE(SUM(amount_fc),0), COALESCE(SUM(amount),0) INTO v_open_paid_fc, v_open_paid
      FROM customer_opening_allocations WHERE customer_id = p_party_id AND company_id = p_company_id;
    v_open_rem_fc := ROUND(v_cust.opening_fc - v_open_paid_fc, 2);
    IF v_open_fc > v_open_rem_fc + 0.005 THEN
      RAISE EXCEPTION 'Opening balance allocation (%) is more than the amount still due (%).', v_open_fc, v_open_rem_fc;
    END IF;
    v_open_total := get_customer_opening_total(p_company_id, p_party_id);
    IF ABS(v_open_fc - v_open_rem_fc) <= 0.005 THEN
      v_open_fc := v_open_rem_fc; v_open_carry := ROUND(v_open_total - v_open_paid, 2);
    ELSE
      v_open_carry := ROUND(v_open_fc * v_cust.opening_rate, 2);
    END IF;
    INSERT INTO customer_opening_allocations (receipt_id, customer_id, company_id, amount, amount_fc)
    VALUES (v_id, p_party_id, p_company_id, v_open_carry, v_open_fc);
    v_sum_fc := v_sum_fc + v_open_fc; v_carry_total := v_carry_total + v_open_carry;
  END IF;

  -- advance (not allocated) is held at the PKR value of today; the rest produces the exchange gain / loss
  v_adv_fc := GREATEST(v_amount_fc - v_sum_fc, 0);
  IF v_adv_fc < 0.005 THEN v_adv_fc := 0; END IF;
  IF v_sum_fc = 0 THEN v_adv_pkr := v_cash; v_fx := 0;
  ELSIF v_adv_fc = 0 THEN v_adv_pkr := 0; v_fx := v_cash - v_carry_total;
  ELSE v_adv_pkr := ROUND(v_adv_fc * v_rate, 2); v_fx := (v_cash - v_adv_pkr) - v_carry_total;
  END IF;

  INSERT INTO journal_entries (company_id, entry_no, date, description)
  VALUES (p_company_id, v_entry_no, p_date, 'Receipt ' || v_no || CASE WHEN p_receipt_id IS NULL THEN '' ELSE ' (edited)' END)
  RETURNING id INTO v_je;
  -- Stage 4B: a bank in the receipt's currency carries the foreign amount (+ = money in)
  INSERT INTO journal_lines (entry_id, company_id, account_id, debit, credit, source_type, source_id, currency_code, amount_currency)
  VALUES (v_je, p_company_id, v_bank_gl, v_cash, 0, 'receipt', v_id,
          CASE WHEN v_bank_cur = p_code THEN p_code END, CASE WHEN v_bank_cur = p_code THEN v_amount_fc END);
  INSERT INTO journal_lines (entry_id, company_id, account_id, debit, credit, source_type, source_id, currency_code, amount_currency)
  VALUES (v_je, p_company_id, v_ar, 0, v_carry_total + v_adv_pkr, 'receipt', v_id, p_code, -v_amount_fc);
  IF v_fx > 0 THEN
    INSERT INTO journal_lines (entry_id, company_id, account_id, debit, credit, source_type, source_id)
    VALUES (v_je, p_company_id, v_gain, 0, v_fx, 'receipt', v_id);
  ELSIF v_fx < 0 THEN
    INSERT INTO journal_lines (entry_id, company_id, account_id, debit, credit, source_type, source_id)
    VALUES (v_je, p_company_id, v_loss, -v_fx, 0, 'receipt', v_id);
  END IF;

  IF (SELECT ROUND(SUM(debit) - SUM(credit), 2) FROM journal_lines WHERE entry_id = v_je) <> 0 THEN
    RAISE EXCEPTION 'The receipt entry does not balance. Nothing was saved.';
  END IF;
  WITH bu AS (SELECT account_id, SUM(debit - credit) AS delta FROM journal_lines WHERE entry_id = v_je GROUP BY account_id)
  UPDATE accounts SET balance = COALESCE(balance,0) + bu.delta
  FROM bu WHERE accounts.id = bu.account_id AND accounts.company_id = p_company_id;
  UPDATE customers SET balance = COALESCE(balance,0) - (v_carry_total + v_adv_pkr) WHERE id = p_party_id AND company_id = p_company_id;
  UPDATE receipts SET fx_gain_loss = v_fx WHERE id = v_id AND company_id = p_company_id;

  RETURN jsonb_build_object('success', true, 'receipt_id', v_id, 'receipt_no', v_no, 'journal_entry_id', v_je,
    'total_allocated', v_sum_fc, 'advance_amount', v_adv_fc, 'currency_code', p_code, 'amount_fc', v_amount_fc,
    'cash_pkr', v_cash, 'exchange_rate', v_rate, 'fx_gain_loss', v_fx);
END;
$function$;

-- ---------- 4. foreign vendor payment: may now be paid FROM a bank of the SAME currency ----------
CREATE OR REPLACE FUNCTION public.mc_payment_post_fc(p_company_id uuid, p_party_id integer, p_payment_id integer, p_date date, p_code text, p_amount_fc numeric, p_rate numeric, p_cash_pkr numeric, p_method text, p_bank_account_id integer, p_allocations jsonb, p_opening_fc numeric, p_reference text, p_notes text, p_user_email text)
 RETURNS jsonb
 LANGUAGE plpgsql
AS $function$
DECLARE
  v_amount_fc numeric := ROUND(COALESCE(p_amount_fc,0), 2);
  v_open_fc numeric := ROUND(COALESCE(p_opening_fc,0), 2);
  v_cash numeric; v_rate numeric; v_guard numeric;
  v_bank_gl integer; v_bank_cur text; v_ap integer; v_gain integer; v_loss integer;
  v_alloc jsonb; v_bill record; v_a_fc numeric; v_rem_fc numeric; v_carry numeric;
  v_sum_fc numeric := 0; v_carry_total numeric := 0;
  v_adv_fc numeric; v_adv_pkr numeric; v_fx numeric;
  v_sup record; v_open_total numeric; v_open_paid numeric; v_open_paid_fc numeric; v_open_rem_fc numeric; v_open_carry numeric;
  v_no text; v_next integer; v_id integer; v_je integer; v_entry_no text;
BEGIN
  PERFORM set_config('mc.allow_foreign_doc', 'on', true);
  IF v_amount_fc <= 0 THEN RAISE EXCEPTION 'Enter the % amount paid.', p_code; END IF;
  IF p_cash_pkr IS NOT NULL AND p_cash_pkr > 0 THEN
    v_cash := ROUND(p_cash_pkr, 2); v_rate := ROUND(v_cash / v_amount_fc, 6);
  ELSIF p_rate IS NOT NULL AND p_rate > 0 THEN
    v_rate := ROUND(p_rate, 6); v_cash := ROUND(v_amount_fc * v_rate, 2);
  ELSE
    RAISE EXCEPTION 'Enter the % exchange rate, or the PKR amount actually paid.', p_code;
  END IF;

  SELECT COALESCE(SUM(ROUND((e->>'allocated_amount')::numeric, 2)), 0) INTO v_guard
    FROM jsonb_array_elements(COALESCE(p_allocations,'[]'::jsonb)) e
   WHERE NULLIF(e->>'invoice_id','') IS NOT NULL AND (e->>'allocated_amount')::numeric > 0;
  IF v_guard + GREATEST(v_open_fc,0) > v_amount_fc + 0.005 THEN
    RAISE EXCEPTION 'Bills being settled exceed the payment amount (%). Reduce the allocation or increase the payment amount.', v_amount_fc;
  END IF;

  SELECT account_id, COALESCE(currency_code,'PKR') INTO v_bank_gl, v_bank_cur FROM bank_accounts WHERE id = p_bank_account_id AND company_id = p_company_id;
  IF v_bank_gl IS NULL THEN RAISE EXCEPTION 'Bank account ID % not found', p_bank_account_id; END IF;
  -- Stage 4B: a PKR bank, or a bank in the SAME currency as the payment
  IF v_bank_cur <> 'PKR' AND v_bank_cur <> p_code THEN
    RAISE EXCEPTION 'This bank account holds %, but the payment is in %. Choose a % or a PKR bank account.', v_bank_cur, p_code, p_code;
  END IF;
  SELECT id INTO v_ap FROM accounts WHERE code = '2000' AND company_id = p_company_id;
  IF v_ap IS NULL THEN RAISE EXCEPTION 'Accounts Payable (2000) not found for company %', p_company_id; END IF;
  SELECT gain_account_id, loss_account_id INTO v_gain, v_loss FROM mc_company_setup WHERE company_id = p_company_id;

  IF p_payment_id IS NULL THEN
    SELECT COALESCE(MAX(SUBSTRING(payment_no FROM '/(\d+)$')::int), 0) + 1 INTO v_next FROM payments
     WHERE company_id = p_company_id AND payment_no LIKE 'PAY/' || TO_CHAR(p_date,'YYYYMM') || '/%';
    v_no := 'PAY/' || TO_CHAR(p_date,'YYYYMM') || '/' || LPAD(v_next::text, 4, '0');
    INSERT INTO payments (company_id, payment_no, payment_type, party_type, party_id, payment_date, amount, payment_method,
                          bank_account_id, reference, notes, created_by, updated_by, gross_amount, currency_code, exchange_rate, amount_fc)
    VALUES (p_company_id, v_no, 'supplier_payment', 'supplier', p_party_id, p_date, v_cash, p_method,
            p_bank_account_id, p_reference, p_notes, p_user_email, p_user_email, 0, p_code, v_rate, v_amount_fc)
    RETURNING id INTO v_id;
    v_entry_no := 'JE-PAY-' || v_no;
  ELSE
    v_id := p_payment_id;
    SELECT payment_no INTO v_no FROM payments WHERE id = v_id AND company_id = p_company_id;
    UPDATE payments SET party_id = p_party_id, payment_date = p_date, amount = v_cash, payment_method = p_method,
           bank_account_id = p_bank_account_id, reference = p_reference, notes = p_notes, status = 'edited',
           updated_by = public.get_acting_user_label(p_user_email), gross_amount = 0,
           currency_code = p_code, exchange_rate = v_rate, amount_fc = v_amount_fc
     WHERE id = v_id AND company_id = p_company_id;
    v_entry_no := 'JE-EDIT-PAY-' || v_no || '-' || TO_CHAR(NOW(),'YYYYMMDDHH24MISS');
  END IF;

  FOR v_alloc IN SELECT * FROM jsonb_array_elements(COALESCE(p_allocations,'[]'::jsonb)) LOOP
    CONTINUE WHEN NULLIF(v_alloc->>'invoice_id','') IS NULL;
    v_a_fc := ROUND((v_alloc->>'allocated_amount')::numeric, 2);
    CONTINUE WHEN v_a_fc <= 0;
    SELECT id, total, COALESCE(paid,0) AS paid, total_fc, COALESCE(paid_fc,0) AS paid_fc, exchange_rate INTO v_bill
      FROM invoices
     WHERE id = (v_alloc->>'invoice_id')::integer AND company_id = p_company_id AND party_id = p_party_id
       AND type = 'purchase' AND currency_code = p_code AND status IS DISTINCT FROM 'Returned' AND deleted_at IS NULL
     FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Bill % is not an open % bill of this vendor.', (v_alloc->>'invoice_id'), p_code; END IF;
    v_rem_fc := ROUND(v_bill.total_fc - v_bill.paid_fc, 2);
    IF v_a_fc > v_rem_fc + 0.005 THEN
      RAISE EXCEPTION 'The amount allocated to a bill (%) is more than what is still due on it (%).', v_a_fc, v_rem_fc;
    END IF;
    IF ABS(v_a_fc - v_rem_fc) <= 0.005 THEN
      v_a_fc := v_rem_fc; v_carry := ROUND(v_bill.total - v_bill.paid, 2);
    ELSE
      v_carry := ROUND(v_a_fc * v_bill.exchange_rate, 2);
    END IF;
    INSERT INTO payment_allocations (payment_id, invoice_id, allocated_amount, allocated_amount_fc, company_id)
    VALUES (v_id, v_bill.id, v_carry, v_a_fc, p_company_id);
    UPDATE invoices SET paid = COALESCE(paid,0) + v_carry, paid_fc = COALESCE(paid_fc,0) + v_a_fc,
                        status = mc_alloc_status(COALESCE(paid_fc,0) + v_a_fc, total_fc)
     WHERE id = v_bill.id AND company_id = p_company_id;
    v_sum_fc := v_sum_fc + v_a_fc; v_carry_total := v_carry_total + v_carry;
  END LOOP;

  IF v_open_fc > 0 THEN
    SELECT id, opening_fc, opening_rate INTO v_sup FROM suppliers WHERE id = p_party_id AND company_id = p_company_id FOR UPDATE;
    IF v_sup.opening_fc IS NULL OR v_sup.opening_fc <= 0 OR v_sup.opening_rate IS NULL THEN
      RAISE EXCEPTION 'This vendor has no foreign-currency opening balance to pay.';
    END IF;
    SELECT COALESCE(SUM(amount_fc),0), COALESCE(SUM(amount),0) INTO v_open_paid_fc, v_open_paid
      FROM supplier_opening_allocations WHERE supplier_id = p_party_id AND company_id = p_company_id;
    v_open_rem_fc := ROUND(v_sup.opening_fc - v_open_paid_fc, 2);
    IF v_open_fc > v_open_rem_fc + 0.005 THEN
      RAISE EXCEPTION 'Opening balance allocation (%) is more than the amount still due (%).', v_open_fc, v_open_rem_fc;
    END IF;
    v_open_total := get_supplier_opening_total(p_company_id, p_party_id);
    IF ABS(v_open_fc - v_open_rem_fc) <= 0.005 THEN
      v_open_fc := v_open_rem_fc; v_open_carry := ROUND(v_open_total - v_open_paid, 2);
    ELSE
      v_open_carry := ROUND(v_open_fc * v_sup.opening_rate, 2);
    END IF;
    INSERT INTO supplier_opening_allocations (payment_id, supplier_id, company_id, amount, amount_fc)
    VALUES (v_id, p_party_id, p_company_id, v_open_carry, v_open_fc);
    v_sum_fc := v_sum_fc + v_open_fc; v_carry_total := v_carry_total + v_open_carry;
  END IF;

  -- fx here is a GAIN when we pay fewer rupees than the bills were booked at (positive), a LOSS when more
  v_adv_fc := GREATEST(v_amount_fc - v_sum_fc, 0);
  IF v_adv_fc < 0.005 THEN v_adv_fc := 0; END IF;
  IF v_sum_fc = 0 THEN v_adv_pkr := v_cash; v_fx := 0;
  ELSIF v_adv_fc = 0 THEN v_adv_pkr := 0; v_fx := v_carry_total - v_cash;
  ELSE v_adv_pkr := ROUND(v_adv_fc * v_rate, 2); v_fx := v_carry_total - (v_cash - v_adv_pkr);
  END IF;

  INSERT INTO journal_entries (company_id, entry_no, date, description)
  VALUES (p_company_id, v_entry_no, p_date, 'Payment ' || v_no || CASE WHEN p_payment_id IS NULL THEN '' ELSE ' (edited)' END)
  RETURNING id INTO v_je;
  INSERT INTO journal_lines (entry_id, company_id, account_id, debit, credit, source_type, source_id, currency_code, amount_currency)
  VALUES (v_je, p_company_id, v_ap, v_carry_total + v_adv_pkr, 0, 'payment', v_id, p_code, v_amount_fc);
  -- Stage 4B: a bank in the payment's currency carries the foreign amount (- = money out)
  INSERT INTO journal_lines (entry_id, company_id, account_id, debit, credit, source_type, source_id, currency_code, amount_currency)
  VALUES (v_je, p_company_id, v_bank_gl, 0, v_cash, 'payment', v_id,
          CASE WHEN v_bank_cur = p_code THEN p_code END, CASE WHEN v_bank_cur = p_code THEN -v_amount_fc END);
  IF v_fx > 0 THEN
    INSERT INTO journal_lines (entry_id, company_id, account_id, debit, credit, source_type, source_id)
    VALUES (v_je, p_company_id, v_gain, 0, v_fx, 'payment', v_id);
  ELSIF v_fx < 0 THEN
    INSERT INTO journal_lines (entry_id, company_id, account_id, debit, credit, source_type, source_id)
    VALUES (v_je, p_company_id, v_loss, -v_fx, 0, 'payment', v_id);
  END IF;

  IF (SELECT ROUND(SUM(debit) - SUM(credit), 2) FROM journal_lines WHERE entry_id = v_je) <> 0 THEN
    RAISE EXCEPTION 'The payment entry does not balance. Nothing was saved.';
  END IF;
  WITH bu AS (SELECT account_id, SUM(debit - credit) AS delta FROM journal_lines WHERE entry_id = v_je GROUP BY account_id)
  UPDATE accounts SET balance = COALESCE(balance,0) + bu.delta
  FROM bu WHERE accounts.id = bu.account_id AND accounts.company_id = p_company_id;
  UPDATE suppliers SET balance = COALESCE(balance,0) - (v_carry_total + v_adv_pkr) WHERE id = p_party_id AND company_id = p_company_id;
  UPDATE payments SET gross_amount = v_carry_total, fx_gain_loss = v_fx WHERE id = v_id AND company_id = p_company_id;

  RETURN jsonb_build_object('success', true, 'payment_id', v_id, 'payment_no', v_no, 'gross_amount', v_carry_total,
    'currency_code', p_code, 'amount_fc', v_amount_fc, 'cash_pkr', v_cash, 'exchange_rate', v_rate,
    'fx_gain_loss', v_fx, 'advance_amount', v_adv_fc, 'wht_deducted', 0, 'net_bank_credit', v_cash);
END;
$function$;

-- ---------- 5. opening balance of a USD bank account ----------
CREATE OR REPLACE FUNCTION public.mc_bank_opening_fc(p_company_id uuid, p_bank_account_id integer, p_date date,
                                                     p_amount_fc numeric, p_rate numeric, p_user_email text DEFAULT 'system')
RETURNS jsonb
LANGUAGE plpgsql
AS $function$
DECLARE v_gl integer; v_ccy text; v_name text; v_eq integer; v_pkr numeric; v_je integer; v_amt numeric := ROUND(COALESCE(p_amount_fc,0), 2);
BEGIN
  SELECT account_id, COALESCE(currency_code,'PKR'), bank_name INTO v_gl, v_ccy, v_name
    FROM bank_accounts WHERE id = p_bank_account_id AND company_id = p_company_id;
  IF v_gl IS NULL THEN RAISE EXCEPTION 'Bank account not found.'; END IF;
  IF v_ccy = 'PKR' THEN RAISE EXCEPTION 'This is a PKR bank account. Enter its opening balance the usual way.'; END IF;
  IF v_amt <= 0 THEN RAISE EXCEPTION 'Enter the opening balance in %.', v_ccy; END IF;
  IF p_rate IS NULL OR p_rate <= 0 THEN RAISE EXCEPTION 'Enter the % exchange rate for the opening balance.', v_ccy; END IF;
  IF EXISTS (SELECT 1 FROM journal_lines WHERE company_id = p_company_id AND source_type = 'bank_opening' AND source_id = p_bank_account_id) THEN
    RAISE EXCEPTION 'This bank account already has an opening balance entry.';
  END IF;
  SELECT id INTO v_eq FROM accounts WHERE company_id = p_company_id AND code = '3000';
  IF v_eq IS NULL THEN RAISE EXCEPTION 'Opening Balance Equity (3000) not found.'; END IF;
  v_pkr := ROUND(v_amt * ROUND(p_rate, 6), 2);

  INSERT INTO journal_entries (company_id, entry_no, date, description)
  VALUES (p_company_id, 'JE-BOP-' || p_bank_account_id, p_date, 'Opening balance - ' || v_name)
  RETURNING id INTO v_je;
  INSERT INTO journal_lines (entry_id, company_id, account_id, debit, credit, source_type, source_id, currency_code, amount_currency)
  VALUES (v_je, p_company_id, v_gl, v_pkr, 0, 'bank_opening', p_bank_account_id, v_ccy, v_amt);
  INSERT INTO journal_lines (entry_id, company_id, account_id, debit, credit, source_type, source_id)
  VALUES (v_je, p_company_id, v_eq, 0, v_pkr, 'bank_opening', p_bank_account_id);
  UPDATE accounts SET balance = COALESCE(balance,0) + v_pkr WHERE id = v_gl AND company_id = p_company_id;
  UPDATE accounts SET balance = COALESCE(balance,0) - v_pkr WHERE id = v_eq AND company_id = p_company_id;
  RETURN jsonb_build_object('success', true, 'journal_entry_id', v_je, 'amount_fc', v_amt, 'pkr_value', v_pkr, 'currency_code', v_ccy);
END;
$function$;

-- ---------- 6. Bank Transfer as ONE database transaction (PKR<->PKR, PKR<->USD, USD<->USD) ----------
-- p_from_gl / p_to_gl are LEDGER account ids (the website resolves a bank to its ledger account first).
-- p_amount = PKR value of the transfer; p_amount_fc = foreign amount (needed when a foreign bank is involved).
CREATE OR REPLACE FUNCTION public.create_bank_transfer_transaction(p_company_id uuid, p_from_gl integer, p_to_gl integer, p_date date,
        p_amount numeric, p_amount_fc numeric DEFAULT NULL, p_notes text DEFAULT NULL, p_user_email text DEFAULT 'system')
RETURNS jsonb
LANGUAGE plpgsql
AS $function$
DECLARE
  v_from record; v_to record; v_fc_from text; v_fc_to text; v_code text;
  v_amt numeric := ROUND(COALESCE(p_amount,0), 2); v_fc numeric := ROUND(COALESCE(p_amount_fc,0), 2);
  v_rate numeric; v_id integer; v_je integer;
BEGIN
  IF p_from_gl IS NULL OR p_to_gl IS NULL THEN RAISE EXCEPTION 'Missing from or to account.'; END IF;
  IF p_from_gl = p_to_gl THEN RAISE EXCEPTION 'The from and to accounts must be different.'; END IF;
  SELECT id, code, name INTO v_from FROM accounts WHERE id = p_from_gl AND company_id = p_company_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'From account not found.'; END IF;
  SELECT id, code, name INTO v_to FROM accounts WHERE id = p_to_gl AND company_id = p_company_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'To account not found.'; END IF;

  SELECT COALESCE(b.currency_code,'PKR') INTO v_fc_from FROM bank_accounts b WHERE b.account_id = p_from_gl AND b.company_id = p_company_id LIMIT 1;
  SELECT COALESCE(b.currency_code,'PKR') INTO v_fc_to   FROM bank_accounts b WHERE b.account_id = p_to_gl   AND b.company_id = p_company_id LIMIT 1;
  v_fc_from := COALESCE(v_fc_from, 'PKR'); v_fc_to := COALESCE(v_fc_to, 'PKR');

  IF v_fc_from <> 'PKR' AND v_fc_to <> 'PKR' AND v_fc_from <> v_fc_to THEN
    RAISE EXCEPTION 'Transfers between a % account and a % account are not supported yet. Move the money through a PKR account.', v_fc_from, v_fc_to;
  END IF;
  v_code := CASE WHEN v_fc_from <> 'PKR' THEN v_fc_from WHEN v_fc_to <> 'PKR' THEN v_fc_to END;

  IF v_code IS NULL THEN
    IF v_amt <= 0 THEN RAISE EXCEPTION 'Invalid amount.'; END IF;
    v_fc := NULL;
  ELSE
    IF v_fc <= 0 THEN RAISE EXCEPTION 'Enter the % amount of the transfer.', v_code; END IF;
    IF v_fc_from = v_fc_to THEN
      -- same foreign currency on both sides: PKR book value = amount x the rate of that day (or the PKR value given)
      IF v_amt <= 0 THEN
        v_rate := mc_get_rate(p_company_id, v_code, p_date);
        IF v_rate IS NULL OR v_rate <= 0 THEN
          RAISE EXCEPTION 'No % exchange rate for % is saved. Add it in Settings > Currencies, or enter the PKR value.', v_code, p_date;
        END IF;
        v_amt := ROUND(v_fc * v_rate, 2);
      END IF;
    ELSE
      IF v_amt <= 0 THEN RAISE EXCEPTION 'Enter the PKR amount of the transfer.'; END IF;
    END IF;
    v_rate := ROUND(v_amt / v_fc, 6);
  END IF;

  INSERT INTO bank_transfers (company_id, from_account_id, to_account_id, amount, transfer_date, notes, currency_code, amount_fc, exchange_rate)
  VALUES (p_company_id, p_from_gl, p_to_gl, v_amt, p_date, p_notes, v_code, v_fc, v_rate)
  RETURNING id INTO v_id;

  INSERT INTO journal_entries (company_id, entry_no, date, description)
  VALUES (p_company_id, 'JE-BT-' || v_id, p_date, 'Bank Transfer: ' || COALESCE(v_from.code, v_from.id::text) || ' -> ' || COALESCE(v_to.code, v_to.id::text))
  RETURNING id INTO v_je;
  -- debit the receiving account, credit the sending account; a foreign bank carries the foreign amount
  INSERT INTO journal_lines (entry_id, company_id, account_id, debit, credit, source_type, source_id, currency_code, amount_currency)
  VALUES (v_je, p_company_id, p_to_gl, v_amt, 0, 'bank_transfer', v_id,
          CASE WHEN v_fc_to <> 'PKR' THEN v_fc_to END, CASE WHEN v_fc_to <> 'PKR' THEN v_fc END);
  INSERT INTO journal_lines (entry_id, company_id, account_id, debit, credit, source_type, source_id, currency_code, amount_currency)
  VALUES (v_je, p_company_id, p_from_gl, 0, v_amt, 'bank_transfer', v_id,
          CASE WHEN v_fc_from <> 'PKR' THEN v_fc_from END, CASE WHEN v_fc_from <> 'PKR' THEN -v_fc END);

  UPDATE accounts SET balance = COALESCE(balance,0) + v_amt WHERE id = p_to_gl   AND company_id = p_company_id;
  UPDATE accounts SET balance = COALESCE(balance,0) - v_amt WHERE id = p_from_gl AND company_id = p_company_id;

  RETURN jsonb_build_object('success', true, 'transfer_id', v_id, 'journal_entry_id', v_je, 'amount', v_amt,
                            'currency_code', v_code, 'amount_fc', v_fc, 'exchange_rate', v_rate);
END;
$function$;

-- reverse = mirror the posting of the transfer exactly (never edit in place); edit = reverse + a new transfer
CREATE OR REPLACE FUNCTION public.reverse_bank_transfer_transaction(p_company_id uuid, p_transfer_id integer, p_date date DEFAULT CURRENT_DATE, p_user_email text DEFAULT 'system')
RETURNS jsonb
LANGUAGE plpgsql
AS $function$
DECLARE v_t record; v_entry integer; v_rev integer;
BEGIN
  SELECT * INTO v_t FROM bank_transfers WHERE id = p_transfer_id AND company_id = p_company_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Transfer not found.'; END IF;
  IF v_t.reversed_at IS NOT NULL THEN RAISE EXCEPTION 'This transfer is already reversed.'; END IF;
  SELECT MAX(entry_id) INTO v_entry FROM journal_lines
   WHERE company_id = p_company_id AND source_type = 'bank_transfer' AND source_id = p_transfer_id;
  IF v_entry IS NULL THEN RAISE EXCEPTION 'No posting found for this transfer.'; END IF;

  INSERT INTO journal_entries (company_id, entry_no, date, description)
  VALUES (p_company_id, 'JE-REV-BT-' || p_transfer_id, p_date, 'Reversal of Bank Transfer ' || p_transfer_id)
  RETURNING id INTO v_rev;
  INSERT INTO journal_lines (entry_id, company_id, account_id, debit, credit, source_type, source_id, currency_code, amount_currency)
  SELECT v_rev, p_company_id, account_id, credit, debit, 'bank_transfer_reversal', p_transfer_id, currency_code, -amount_currency
    FROM journal_lines WHERE entry_id = v_entry AND company_id = p_company_id AND source_type = 'bank_transfer';

  WITH bu AS (SELECT account_id, SUM(debit - credit) AS delta FROM journal_lines WHERE entry_id = v_rev GROUP BY account_id)
  UPDATE accounts SET balance = COALESCE(balance,0) + bu.delta
  FROM bu WHERE accounts.id = bu.account_id AND accounts.company_id = p_company_id;

  UPDATE bank_transfers SET reversed_at = now(), reversal_entry_id = v_rev WHERE id = p_transfer_id AND company_id = p_company_id;
  RETURN jsonb_build_object('success', true, 'reversal_entry_id', v_rev);
END;
$function$;

-- only the server (service role) posts transfers, like the other money-moving server routes
REVOKE ALL ON FUNCTION public.create_bank_transfer_transaction(uuid, integer, integer, date, numeric, numeric, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.reverse_bank_transfer_transaction(uuid, integer, date, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.mc_bank_opening_fc(uuid, integer, date, numeric, numeric, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_bank_transfer_transaction(uuid, integer, integer, date, numeric, numeric, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.reverse_bank_transfer_transaction(uuid, integer, date, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.mc_bank_opening_fc(uuid, integer, date, numeric, numeric, text) TO service_role;

-- ---------- 7. read-only USD balance report for foreign bank accounts ----------
CREATE OR REPLACE FUNCTION public.mc_bank_balances_fc(p_company_id uuid)
RETURNS TABLE(bank_account_id integer, account_id integer, currency_code text, balance_fc numeric,
              balance_pkr numeric, rate numeric, value_at_rate numeric, difference numeric)
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
#variable_conflict use_column
DECLARE v_role text;
BEGIN
  v_role := COALESCE(NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role', '');
  IF v_role = 'authenticated' AND p_company_id IS DISTINCT FROM public.current_company_id() THEN
    RETURN;
  END IF;
  RETURN QUERY
  SELECT b.id::integer, b.account_id::integer, b.currency_code::text,
         COALESCE(s.fc, 0), COALESCE(s.pkr, 0),
         mc_get_rate(p_company_id, b.currency_code, CURRENT_DATE),
         CASE WHEN mc_get_rate(p_company_id, b.currency_code, CURRENT_DATE) > 0
              THEN ROUND(COALESCE(s.fc, 0) * mc_get_rate(p_company_id, b.currency_code, CURRENT_DATE), 2) END,
         CASE WHEN mc_get_rate(p_company_id, b.currency_code, CURRENT_DATE) > 0
              THEN ROUND(COALESCE(s.fc, 0) * mc_get_rate(p_company_id, b.currency_code, CURRENT_DATE), 2) - COALESCE(s.pkr, 0) END
    FROM bank_accounts b
    LEFT JOIN LATERAL (SELECT SUM(jl.amount_currency) AS fc, SUM(jl.debit - jl.credit) AS pkr
                         FROM journal_lines jl WHERE jl.company_id = p_company_id AND jl.account_id = b.account_id) s ON TRUE
   WHERE b.company_id = p_company_id AND COALESCE(b.currency_code, 'PKR') <> 'PKR';
END;
$function$;

COMMIT;
