-- =====================================================================
-- WHT Phase 1 (part 2 of 2): vendor payment create + edit with per-bill tax
-- Run AFTER part 1. Safe to run twice. Same function names and arguments as today.
-- New: each allocation may carry  wht (amount, 0 = exempt), wht_tax_code_id, wht_rate.
--      If an allocation has no "wht" key, the old behaviour (tax from the bill) is used.
-- =====================================================================
BEGIN;

CREATE OR REPLACE FUNCTION public.create_vendor_payment_pkr(p_company_id uuid, p_party_id integer, p_payment_date date, p_amount numeric, p_payment_method text, p_bank_account_id integer, p_allocations jsonb, p_reference text DEFAULT NULL::text, p_notes text DEFAULT NULL::text, p_user_email text DEFAULT 'system'::text, p_opening_allocation numeric DEFAULT 0)
 RETURNS jsonb
 LANGUAGE plpgsql
AS $function$
DECLARE
  v_pay_no text;
  v_payment_id integer;
  v_bank_gl_id integer;
  v_ap_account_id integer;
  v_alloc jsonb;
  v_invoice_id integer;
  v_alloc_amount numeric;
  v_gross_allocated numeric := 0;
  v_total_wht_deducted numeric := 0;
  v_bill record;
  v_wht record;
  v_wht_tax_account_id integer;
  v_wht_amount numeric;
  v_wht_code uuid;
  v_proportion numeric;
  v_bank_credit numeric;
  v_je_id integer;
  v_je_lines jsonb[];
  v_result jsonb;
  v_next_num integer;

  v_invoice_updates jsonb[] := '{}';
  v_alloc_inserts jsonb[] := '{}';
  v_open_total numeric;
  v_open_paid numeric;
BEGIN
  p_amount := ROUND(COALESCE(p_amount, 0), 2);                                      -- ROUNDING POLICY
  p_opening_allocation := ROUND(COALESCE(p_opening_allocation, 0), 2);              -- ROUNDING POLICY

  -- 1. Generate payment number
  SELECT COALESCE(MAX(SUBSTRING(payment_no FROM '/(\d+)$')::int), 0) + 1
  INTO v_next_num
  FROM payments
  WHERE company_id = p_company_id
    AND payment_no LIKE 'PAY/' || TO_CHAR(p_payment_date, 'YYYYMM') || '/%';

  v_pay_no := 'PAY/' || TO_CHAR(p_payment_date, 'YYYYMM') || '/' || LPAD(v_next_num::text, 4, '0');

  -- 2. Get bank GL account
  SELECT account_id INTO v_bank_gl_id
  FROM bank_accounts
  WHERE id = p_bank_account_id AND company_id = p_company_id;
  IF v_bank_gl_id IS NULL THEN
    SELECT id INTO v_bank_gl_id FROM accounts WHERE code = '1000' AND company_id = p_company_id;
  END IF;

  -- 3. Get AP account (2000)
  SELECT id INTO v_ap_account_id FROM accounts WHERE code = '2000' AND company_id = p_company_id;
  IF v_ap_account_id IS NULL THEN
    RAISE EXCEPTION 'Accounts Payable (2000) not found for company %', p_company_id;
  END IF;

  -- 4. Insert payment header
  INSERT INTO payments (
    company_id, payment_no, payment_type, party_type, party_id,
    payment_date, amount, payment_method, bank_account_id,
    reference, notes, created_by, updated_by, gross_amount
  ) VALUES (
    p_company_id, v_pay_no, 'supplier_payment', 'supplier', p_party_id,
    p_payment_date, p_amount, p_payment_method, p_bank_account_id,
    p_reference, p_notes, p_user_email, p_user_email, 0
  ) RETURNING id INTO v_payment_id;

  -- 5. Process allocations if any (bill payments)
  IF p_allocations IS NOT NULL AND jsonb_array_length(p_allocations) > 0 THEN
    FOR v_alloc IN SELECT * FROM jsonb_array_elements(p_allocations)
    LOOP
      v_invoice_id := (v_alloc->>'invoice_id')::integer;
      v_alloc_amount := ROUND((v_alloc->>'allocated_amount')::numeric, 2);          -- ROUNDING POLICY

      SELECT id, paid, total INTO v_bill
      FROM invoices
      WHERE id = v_invoice_id AND company_id = p_company_id AND type = 'purchase';

      IF NOT FOUND THEN
        RAISE EXCEPTION 'Bill ID % not found or not a purchase bill', v_invoice_id;
      END IF;

      v_gross_allocated := v_gross_allocated + v_alloc_amount;

      v_invoice_updates := array_append(v_invoice_updates, jsonb_build_object(
        'invoice_id', v_invoice_id,
        'amount', v_alloc_amount
      ));

      v_alloc_inserts := array_append(v_alloc_inserts, jsonb_build_object(
        'invoice_id', v_invoice_id,
        'amount', v_alloc_amount
      ));

      -- WHT handling
      IF (v_alloc ? 'wht') THEN
        -- tax sent by the payment screen (rate may be edited; 0 = exempt)
        v_wht_amount := ROUND(COALESCE(NULLIF(v_alloc->>'wht', '')::numeric, 0), 2);
        IF v_wht_amount < 0 THEN
          RAISE EXCEPTION 'Tax withheld cannot be negative.';
        END IF;
        IF v_wht_amount > v_alloc_amount THEN
          RAISE EXCEPTION 'Tax withheld (%) cannot be more than the amount settled (%).', v_wht_amount, v_alloc_amount;
        END IF;
        v_wht_code := COALESCE(
          NULLIF(v_alloc->>'wht_tax_code_id', '')::uuid,
          (SELECT bw.wht_tax_code_id FROM bill_withholding bw
            WHERE bw.bill_id = v_invoice_id AND bw.company_id = p_company_id));
        IF v_wht_amount > 0 THEN
          IF v_wht_code IS NULL THEN
            RAISE EXCEPTION 'Bill % has no WHT tax code. Choose the WHT code on the bill first.', v_invoice_id;
          END IF;
          SELECT tc.tax_account_id INTO v_wht_tax_account_id
          FROM tax_codes tc
          WHERE tc.id = v_wht_code AND tc.company_id = p_company_id AND tc.tax_category_code = 'wht';
          IF NOT FOUND THEN
            RAISE EXCEPTION 'The WHT tax code on bill % was not found.', v_invoice_id;
          END IF;
          IF v_wht_tax_account_id IS NULL THEN
            RAISE EXCEPTION 'Set the GL account for this WHT tax code in Tax Settings first.';
          END IF;
          IF NOT EXISTS (SELECT 1 FROM accounts a WHERE a.id = v_wht_tax_account_id AND a.company_id = p_company_id) THEN
            RAISE EXCEPTION 'The WHT payable account is not an account of this company.';
          END IF;

          INSERT INTO payment_withholding (company_id, payment_id, bill_id, wht_tax_code_id, account_id, amount, wht_rate)
          VALUES (p_company_id, v_payment_id, v_invoice_id, v_wht_code, v_wht_tax_account_id, v_wht_amount,
                  NULLIF(v_alloc->>'wht_rate', '')::numeric);

          v_total_wht_deducted := v_total_wht_deducted + v_wht_amount;
          v_je_lines := array_append(v_je_lines, jsonb_build_object(
            'account_id', v_wht_tax_account_id,
            'debit', 0,
            'credit', v_wht_amount
          ));
        ELSIF v_wht_code IS NOT NULL THEN
          -- exempt: keep a zero row so that editing this payment later remembers the exemption
          SELECT tc.tax_account_id INTO v_wht_tax_account_id
          FROM tax_codes tc
          WHERE tc.id = v_wht_code AND tc.company_id = p_company_id AND tc.tax_category_code = 'wht';
          IF FOUND AND v_wht_tax_account_id IS NOT NULL THEN
            INSERT INTO payment_withholding (company_id, payment_id, bill_id, wht_tax_code_id, account_id, amount, wht_rate)
            VALUES (p_company_id, v_payment_id, v_invoice_id, v_wht_code, v_wht_tax_account_id, 0,
                    NULLIF(v_alloc->>'wht_rate', '')::numeric);
          END IF;
        END IF;
      ELSE
        -- older callers: tax comes from the bill's saved WHT (unchanged behaviour)
        SELECT bw.wht_amount, bw.wht_tax_code_id, bw.wht_rate
        INTO v_wht
        FROM bill_withholding bw
        WHERE bw.bill_id = v_invoice_id AND bw.company_id = p_company_id;

        IF v_wht.wht_amount > 0 AND v_wht.wht_tax_code_id IS NOT NULL THEN
          SELECT tax_account_id INTO v_wht_tax_account_id
          FROM tax_codes
          WHERE id = v_wht.wht_tax_code_id AND company_id = p_company_id;

          IF v_wht_tax_account_id IS NOT NULL THEN
            IF ROUND(v_bill.total * COALESCE(v_wht.wht_rate, 0) / 100, 2) = v_wht.wht_amount THEN
              v_wht_amount := ROUND(v_alloc_amount * v_wht.wht_rate / 100, 2);          -- ROUNDING POLICY
            ELSE
              v_proportion := v_alloc_amount / v_bill.total;
              v_wht_amount := ROUND(v_wht.wht_amount * v_proportion, 2);                -- ROUNDING POLICY
            END IF;
            v_total_wht_deducted := v_total_wht_deducted + v_wht_amount;

            v_je_lines := array_append(v_je_lines, jsonb_build_object(
              'account_id', v_wht_tax_account_id,
              'debit', 0,
              'credit', v_wht_amount
            ));
          END IF;
        END IF;
      END IF;
    END LOOP;

    -- Batch update invoices
    WITH updates AS (
      SELECT (j->>'invoice_id')::integer AS invoice_id,
             (j->>'amount')::numeric AS amount
      FROM unnest(v_invoice_updates) j
    )
    UPDATE invoices i
    SET paid = i.paid + u.amount,
        status = CASE
                   WHEN i.paid + u.amount >= i.total THEN 'Paid'
                   WHEN i.paid + u.amount > 0 THEN 'Partial'
                   ELSE 'Unpaid'
                 END
    FROM updates u
    WHERE i.id = u.invoice_id AND i.company_id = p_company_id;

    -- Batch insert allocations
    INSERT INTO payment_allocations (payment_id, invoice_id, allocated_amount, company_id)
    SELECT v_payment_id, (j->>'invoice_id')::integer, (j->>'amount')::numeric, p_company_id
    FROM unnest(v_alloc_inserts) j;
  END IF;

  -- 5b. Opening balance allocation
  IF p_opening_allocation > 0 THEN
    v_open_total := get_supplier_opening_total(p_company_id, p_party_id);
    v_open_paid  := get_supplier_opening_paid(p_company_id, p_party_id);
    IF p_opening_allocation > (v_open_total - v_open_paid) THEN
      RAISE EXCEPTION 'Opening balance allocation (%) is more than the amount still due (%).',
        p_opening_allocation, (v_open_total - v_open_paid);
    END IF;
    INSERT INTO supplier_opening_allocations (payment_id, supplier_id, company_id, amount)
    VALUES (v_payment_id, p_party_id, p_company_id, p_opening_allocation);
    v_gross_allocated := v_gross_allocated + p_opening_allocation;
  END IF;

  -- ALLOCATION GUARD: bills + opening being settled (gross) must be covered by cash paid + tax withheld
  IF v_gross_allocated > p_amount + v_total_wht_deducted + 0.005 THEN
    RAISE EXCEPTION 'Bills/opening balance being settled (%) exceed the payment amount (%) plus tax withheld (%). Reduce the allocation or increase the payment amount.',
      v_gross_allocated, p_amount, v_total_wht_deducted;
  END IF;

  -- 6. Update supplier balance: subtract the FULL amount settled = cash paid + tax withheld
  UPDATE suppliers
  SET balance = COALESCE(balance, 0) - (p_amount + v_total_wht_deducted)
  WHERE id = p_party_id AND company_id = p_company_id;

  -- 7. Journal: Dr AP (cash + tax), Cr Bank (cash), Cr Tax Payable
  v_je_lines := array_prepend(jsonb_build_object(
    'account_id', v_ap_account_id,
    'debit', p_amount + v_total_wht_deducted,
    'credit', 0
  ), v_je_lines);

  v_bank_credit := p_amount;
  v_je_lines := array_append(v_je_lines, jsonb_build_object(
    'account_id', v_bank_gl_id,
    'debit', 0,
    'credit', v_bank_credit
  ));

  -- 8. Update payment gross_amount
  UPDATE payments SET gross_amount = v_gross_allocated WHERE id = v_payment_id AND company_id = p_company_id;

  -- 9. Insert journal entry and lines
  INSERT INTO journal_entries (company_id, entry_no, date, description)
  VALUES (p_company_id, 'JE-PAY-' || v_pay_no, p_payment_date, 'Payment - ' || v_pay_no)
  RETURNING id INTO v_je_id;

  INSERT INTO journal_lines (entry_id, company_id, account_id, debit, credit, source_type, source_id)
  SELECT v_je_id, p_company_id,
         (l->>'account_id')::integer,
         (l->>'debit')::numeric,
         (l->>'credit')::numeric,
         'payment', v_payment_id
  FROM unnest(v_je_lines) l;

  -- 10. Update account balances
  WITH balance_updates AS (
    SELECT account_id, SUM(debit - credit) AS delta
    FROM journal_lines
    WHERE entry_id = v_je_id
    GROUP BY account_id
  )
  UPDATE accounts SET balance = COALESCE(balance, 0) + delta
  FROM balance_updates
  WHERE accounts.id = balance_updates.account_id AND accounts.company_id = p_company_id;

  v_result := jsonb_build_object(
    'success', true,
    'payment_id', v_payment_id,
    'payment_no', v_pay_no,
    'gross_amount', v_gross_allocated,
    'wht_deducted', v_total_wht_deducted,
    'net_bank_credit', v_bank_credit
  );

  RETURN v_result;
EXCEPTION WHEN OTHERS THEN
  RAISE EXCEPTION 'Payment failed: %', SQLERRM;
END;
$function$;

CREATE OR REPLACE FUNCTION public.update_vendor_payment_pkr(p_payment_id integer, p_company_id uuid, p_party_id integer, p_payment_date date, p_amount numeric, p_payment_method text, p_bank_account_id integer, p_allocations jsonb, p_reference text DEFAULT NULL::text, p_notes text DEFAULT NULL::text, p_user_email text DEFAULT 'system'::text, p_reversal_date date DEFAULT CURRENT_DATE, p_opening_allocation numeric DEFAULT NULL::numeric)
 RETURNS jsonb
 LANGUAGE plpgsql
AS $function$
DECLARE
    v_old_payment RECORD;
    v_bank_gl_id INTEGER;
    v_ap_account_id INTEGER;
    v_alloc jsonb;
    v_invoice_id INTEGER;
    v_alloc_amount NUMERIC;
    v_gross_allocated NUMERIC := 0;
    v_total_wht_deducted NUMERIC := 0;
    v_bill record;
    v_wht record;
    v_wht_tax_account_id INTEGER;
    v_wht_amount NUMERIC;
    v_wht_code uuid;
    v_proportion NUMERIC;
    v_bank_credit NUMERIC;
    v_je_id INTEGER;
    v_je_lines jsonb[];
    v_result jsonb;
    v_rev_je_id INTEGER;
    v_rev_entry_no TEXT;
    v_reverse_amount NUMERIC;
    v_bank_credit_rev NUMERIC;
    v_wht_lines jsonb[];
    v_wht_total NUMERIC;
    v_latest_entry_id INTEGER;
    v_open_total NUMERIC;
    v_open_paid NUMERIC;
    v_kept_open NUMERIC := 0;
BEGIN
    p_amount := ROUND(COALESCE(p_amount, 0), 2);                                    -- ROUNDING POLICY
    IF p_opening_allocation IS NOT NULL THEN
        p_opening_allocation := ROUND(p_opening_allocation, 2);                     -- ROUNDING POLICY
    END IF;

    SELECT * INTO v_old_payment FROM payments
    WHERE id = p_payment_id AND company_id = p_company_id
      AND status IN ('posted','edited','COMPLETED');
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Payment not found or already reversed';
    END IF;

    PERFORM undo_vendor_payment_business_effects(p_payment_id, p_company_id);
    DELETE FROM payment_withholding WHERE payment_id = p_payment_id AND company_id = p_company_id;

    SELECT id INTO v_ap_account_id FROM accounts WHERE code = '2000' AND company_id = p_company_id;
    SELECT account_id INTO v_bank_gl_id
    FROM bank_accounts
    WHERE id = v_old_payment.bank_account_id AND company_id = p_company_id;

    v_latest_entry_id := get_payment_latest_entry_id(p_company_id, p_payment_id);

    SELECT array_agg(
        jsonb_build_object('account_id', jl.account_id, 'amount', jl.credit)
    ), COALESCE(SUM(jl.credit), 0)
    INTO v_wht_lines, v_wht_total
    FROM journal_lines jl
    WHERE jl.entry_id = v_latest_entry_id
      AND jl.company_id = p_company_id
      AND jl.account_id <> v_ap_account_id
      AND jl.account_id <> v_bank_gl_id;

    -- Old posting was: Dr AP (net + tax), Cr Bank (net), Cr Tax Payable. Mirror it exactly.
    v_reverse_amount := v_old_payment.amount + v_wht_total;
    v_bank_credit_rev := v_old_payment.amount;

    v_rev_entry_no := 'JE-REV-PAY-' || v_old_payment.payment_no || '-' || TO_CHAR(NOW(), 'YYYYMMDDHH24MISS');

    INSERT INTO journal_entries (company_id, entry_no, date, description)
    VALUES (p_company_id, v_rev_entry_no, p_reversal_date,
            'Reversal of Payment ' || v_old_payment.payment_no)
    RETURNING id INTO v_rev_je_id;

    INSERT INTO journal_lines (entry_id, company_id, account_id, debit, credit, source_type, source_id)
    VALUES (v_rev_je_id, p_company_id, v_ap_account_id, 0, v_reverse_amount, 'payment_reversal', p_payment_id);

    INSERT INTO journal_lines (entry_id, company_id, account_id, debit, credit, source_type, source_id)
    VALUES (v_rev_je_id, p_company_id, v_bank_gl_id, v_bank_credit_rev, 0, 'payment_reversal', p_payment_id);

    IF v_wht_lines IS NOT NULL THEN
        FOR i IN 1..array_length(v_wht_lines, 1) LOOP
            INSERT INTO journal_lines (entry_id, company_id, account_id, debit, credit, source_type, source_id)
            VALUES (v_rev_je_id, p_company_id,
                    (v_wht_lines[i]->>'account_id')::INTEGER,
                    (v_wht_lines[i]->>'amount')::NUMERIC, 0,
                    'payment_reversal', p_payment_id);
        END LOOP;
    END IF;

    WITH balance_updates AS (
        SELECT account_id, SUM(debit - credit) AS delta
        FROM journal_lines
        WHERE entry_id = v_rev_je_id
        GROUP BY account_id
    )
    UPDATE accounts
    SET balance = COALESCE(balance, 0) + delta
    FROM balance_updates
    WHERE accounts.id = balance_updates.account_id
      AND accounts.company_id = p_company_id;

    UPDATE payments
    SET party_id = p_party_id,
        payment_date = p_payment_date,
        amount = p_amount,
        payment_method = p_payment_method,
        bank_account_id = p_bank_account_id,
        reference = p_reference,
        notes = p_notes,
        status = 'edited',
        updated_by = public.get_acting_user_label(p_user_email),
        gross_amount = 0
    WHERE id = p_payment_id AND company_id = p_company_id;

    IF p_allocations IS NOT NULL AND jsonb_array_length(p_allocations) > 0 THEN
        DECLARE
            v_invoice_updates jsonb[] := '{}';
            v_alloc_inserts jsonb[] := '{}';
        BEGIN
            FOR v_alloc IN SELECT * FROM jsonb_array_elements(p_allocations)
            LOOP
                v_invoice_id := (v_alloc->>'invoice_id')::integer;
                v_alloc_amount := ROUND((v_alloc->>'allocated_amount')::numeric, 2);   -- ROUNDING POLICY

                SELECT id, paid, total INTO v_bill
                FROM invoices
                WHERE id = v_invoice_id AND company_id = p_company_id AND type = 'purchase';
                IF NOT FOUND THEN
                    RAISE EXCEPTION 'Bill ID % not found or not a purchase bill', v_invoice_id;
                END IF;

                v_gross_allocated := v_gross_allocated + v_alloc_amount;

                v_invoice_updates := array_append(v_invoice_updates, jsonb_build_object(
                    'invoice_id', v_invoice_id, 'amount', v_alloc_amount));
                v_alloc_inserts := array_append(v_alloc_inserts, jsonb_build_object(
                    'invoice_id', v_invoice_id, 'amount', v_alloc_amount));

                -- WHT handling
                IF (v_alloc ? 'wht') THEN
                    v_wht_amount := ROUND(COALESCE(NULLIF(v_alloc->>'wht', '')::numeric, 0), 2);
                    IF v_wht_amount < 0 THEN
                        RAISE EXCEPTION 'Tax withheld cannot be negative.';
                    END IF;
                    IF v_wht_amount > v_alloc_amount THEN
                        RAISE EXCEPTION 'Tax withheld (%) cannot be more than the amount settled (%).', v_wht_amount, v_alloc_amount;
                    END IF;
                    v_wht_code := COALESCE(
                        NULLIF(v_alloc->>'wht_tax_code_id', '')::uuid,
                        (SELECT bw.wht_tax_code_id FROM bill_withholding bw
                          WHERE bw.bill_id = v_invoice_id AND bw.company_id = p_company_id));
                    IF v_wht_amount > 0 THEN
                        IF v_wht_code IS NULL THEN
                            RAISE EXCEPTION 'Bill % has no WHT tax code. Choose the WHT code on the bill first.', v_invoice_id;
                        END IF;
                        SELECT tc.tax_account_id INTO v_wht_tax_account_id
                        FROM tax_codes tc
                        WHERE tc.id = v_wht_code AND tc.company_id = p_company_id AND tc.tax_category_code = 'wht';
                        IF NOT FOUND THEN
                            RAISE EXCEPTION 'The WHT tax code on bill % was not found.', v_invoice_id;
                        END IF;
                        IF v_wht_tax_account_id IS NULL THEN
                            RAISE EXCEPTION 'Set the GL account for this WHT tax code in Tax Settings first.';
                        END IF;
                        IF NOT EXISTS (SELECT 1 FROM accounts a WHERE a.id = v_wht_tax_account_id AND a.company_id = p_company_id) THEN
                            RAISE EXCEPTION 'The WHT payable account is not an account of this company.';
                        END IF;

                        INSERT INTO payment_withholding (company_id, payment_id, bill_id, wht_tax_code_id, account_id, amount, wht_rate)
                        VALUES (p_company_id, p_payment_id, v_invoice_id, v_wht_code, v_wht_tax_account_id, v_wht_amount,
                                NULLIF(v_alloc->>'wht_rate', '')::numeric);

                        v_total_wht_deducted := v_total_wht_deducted + v_wht_amount;
                        v_je_lines := array_append(v_je_lines, jsonb_build_object(
                            'account_id', v_wht_tax_account_id, 'debit', 0, 'credit', v_wht_amount));
                    ELSIF v_wht_code IS NOT NULL THEN
                        SELECT tc.tax_account_id INTO v_wht_tax_account_id
                        FROM tax_codes tc
                        WHERE tc.id = v_wht_code AND tc.company_id = p_company_id AND tc.tax_category_code = 'wht';
                        IF FOUND AND v_wht_tax_account_id IS NOT NULL THEN
                            INSERT INTO payment_withholding (company_id, payment_id, bill_id, wht_tax_code_id, account_id, amount, wht_rate)
                            VALUES (p_company_id, p_payment_id, v_invoice_id, v_wht_code, v_wht_tax_account_id, 0,
                                    NULLIF(v_alloc->>'wht_rate', '')::numeric);
                        END IF;
                    END IF;
                ELSE
                    SELECT bw.wht_amount, bw.wht_tax_code_id, bw.wht_rate INTO v_wht
                    FROM bill_withholding bw
                    WHERE bw.bill_id = v_invoice_id AND bw.company_id = p_company_id;

                    IF v_wht.wht_amount > 0 AND v_wht.wht_tax_code_id IS NOT NULL THEN
                        SELECT tax_account_id INTO v_wht_tax_account_id
                        FROM tax_codes
                        WHERE id = v_wht.wht_tax_code_id AND company_id = p_company_id;

                        IF v_wht_tax_account_id IS NOT NULL THEN
                            IF ROUND(v_bill.total * COALESCE(v_wht.wht_rate, 0) / 100, 2) = v_wht.wht_amount THEN
                                v_wht_amount := ROUND(v_alloc_amount * v_wht.wht_rate / 100, 2);      -- ROUNDING POLICY
                            ELSE
                                v_proportion := v_alloc_amount / v_bill.total;
                                v_wht_amount := ROUND(v_wht.wht_amount * v_proportion, 2);            -- ROUNDING POLICY
                            END IF;
                            v_total_wht_deducted := v_total_wht_deducted + v_wht_amount;
                            v_je_lines := array_append(v_je_lines, jsonb_build_object(
                                'account_id', v_wht_tax_account_id, 'debit', 0, 'credit', v_wht_amount));
                        END IF;
                    END IF;
                END IF;
            END LOOP;

            WITH updates AS (
                SELECT (j->>'invoice_id')::integer AS invoice_id,
                       (j->>'amount')::numeric AS amount
                FROM unnest(v_invoice_updates) j
            )
            UPDATE invoices i
            SET paid = i.paid + u.amount,
                status = CASE
                           WHEN i.paid + u.amount >= i.total THEN 'Paid'
                           WHEN i.paid + u.amount > 0 THEN 'Partial'
                           ELSE 'Unpaid'
                         END
            FROM updates u
            WHERE i.id = u.invoice_id AND i.company_id = p_company_id;

            INSERT INTO payment_allocations (payment_id, invoice_id, allocated_amount, company_id)
            SELECT p_payment_id, (j->>'invoice_id')::integer, (j->>'amount')::numeric, p_company_id
            FROM unnest(v_alloc_inserts) j;
        END;
    END IF;

    -- ===== opening-balance allocation =====
    IF p_opening_allocation IS NOT NULL THEN
        DELETE FROM supplier_opening_allocations
        WHERE payment_id = p_payment_id AND company_id = p_company_id;

        IF p_opening_allocation > 0 THEN
            v_open_total := get_supplier_opening_total(p_company_id, p_party_id);
            v_open_paid  := get_supplier_opening_paid(p_company_id, p_party_id);
            IF p_opening_allocation > (v_open_total - v_open_paid) THEN
                RAISE EXCEPTION 'Opening balance allocation (%) is more than the amount still due (%).',
                    p_opening_allocation, (v_open_total - v_open_paid);
            END IF;

            INSERT INTO supplier_opening_allocations (payment_id, supplier_id, company_id, amount)
            VALUES (p_payment_id, p_party_id, p_company_id, p_opening_allocation);

            v_gross_allocated := v_gross_allocated + p_opening_allocation;
        END IF;
    ELSE
        IF v_old_payment.party_id IS DISTINCT FROM p_party_id THEN
            DELETE FROM supplier_opening_allocations
            WHERE payment_id = p_payment_id AND company_id = p_company_id;
        ELSE
            SELECT COALESCE(SUM(amount), 0) INTO v_kept_open
            FROM supplier_opening_allocations
            WHERE payment_id = p_payment_id AND company_id = p_company_id;
            v_gross_allocated := v_gross_allocated + v_kept_open;
        END IF;
    END IF;
    -- ===== END opening-balance allocation =====

    -- ALLOCATION GUARD
    IF v_gross_allocated > p_amount + v_total_wht_deducted + 0.005 THEN
        RAISE EXCEPTION 'Bills/opening balance being settled (%) exceed the payment amount (%) plus tax withheld (%). Reduce the allocation or increase the payment amount.',
            v_gross_allocated, p_amount, v_total_wht_deducted;
    END IF;

    UPDATE suppliers
    SET balance = COALESCE(balance, 0) - (p_amount + v_total_wht_deducted)
    WHERE id = p_party_id AND company_id = p_company_id;

    SELECT account_id INTO v_bank_gl_id
    FROM bank_accounts
    WHERE id = p_bank_account_id AND company_id = p_company_id;
    IF v_bank_gl_id IS NULL THEN
        SELECT id INTO v_bank_gl_id FROM accounts WHERE code = '1000' AND company_id = p_company_id;
    END IF;

    v_je_lines := array_prepend(jsonb_build_object(
        'account_id', v_ap_account_id, 'debit', p_amount + v_total_wht_deducted, 'credit', 0), v_je_lines);

    v_bank_credit := p_amount;
    v_je_lines := array_append(v_je_lines, jsonb_build_object(
        'account_id', v_bank_gl_id, 'debit', 0, 'credit', v_bank_credit));

    UPDATE payments SET gross_amount = v_gross_allocated WHERE id = p_payment_id AND company_id = p_company_id;

    INSERT INTO journal_entries (company_id, entry_no, date, description)
    VALUES (p_company_id,
            'JE-EDIT-PAY-' || v_old_payment.payment_no || '-' || TO_CHAR(NOW(), 'YYYYMMDDHH24MISS'),
            p_payment_date,
            'Payment ' || v_old_payment.payment_no || ' (edited)')
    RETURNING id INTO v_je_id;

    INSERT INTO journal_lines (entry_id, company_id, account_id, debit, credit, source_type, source_id)
    SELECT v_je_id, p_company_id,
           (l->>'account_id')::integer,
           (l->>'debit')::numeric,
           (l->>'credit')::numeric,
           'payment', p_payment_id
    FROM unnest(v_je_lines) l;

    WITH balance_updates AS (
        SELECT account_id, SUM(debit - credit) AS delta
        FROM journal_lines
        WHERE entry_id = v_je_id
        GROUP BY account_id
    )
    UPDATE accounts SET balance = COALESCE(balance, 0) + delta
    FROM balance_updates
    WHERE accounts.id = balance_updates.account_id AND accounts.company_id = p_company_id;

    v_result := jsonb_build_object(
        'success', true,
        'payment_id', p_payment_id,
        'payment_no', v_old_payment.payment_no,
        'gross_amount', v_gross_allocated,
        'wht_deducted', v_total_wht_deducted,
        'net_bank_credit', v_bank_credit
    );
    RETURN v_result;
EXCEPTION WHEN OTHERS THEN
    RAISE EXCEPTION 'Payment update failed: %', SQLERRM;
END;
$function$;

COMMIT;

-- Check (expect 2 rows, both true):
SELECT proname, pg_get_functiondef(oid) LIKE '%payment_withholding%' AS has_new_logic
FROM pg_proc
WHERE proname IN ('create_vendor_payment_pkr','update_vendor_payment_pkr') AND pronamespace = 'public'::regnamespace;
