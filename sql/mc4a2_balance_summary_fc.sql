-- =====================================================================
-- OneAccounts - Multi-Currency Stage 4A-2: account balance box (Opening / Current / Total) in foreign currency
-- READ-ONLY. New functions only; get_document_balance_summary, get_receipt_balance_summary and
-- get_payment_balance_summary are NOT changed. Each new function mirrors its PKR twin exactly,
-- but adds up the foreign amounts (invoices.total_fc and journal_lines.amount_currency).
-- Returns NULL for a PKR document (the screens then use the PKR function as before).
-- Run once in the Supabase SQL Editor. Safe to run twice.
-- =====================================================================
BEGIN;

-- ---------- invoice / bill ----------
CREATE OR REPLACE FUNCTION public.get_document_balance_summary_fc(p_company_id uuid, p_invoice_id integer)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
    v_doc RECORD; v_is_sale boolean; v_ctrl_id integer; v_doc_created timestamptz;
    v_net numeric := 0; v_party_open numeric := 0; v_has_tagged boolean := false; v_opening numeric; v_role text;
BEGIN
    v_role := COALESCE(NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role', '');
    IF v_role = 'authenticated' AND p_company_id IS DISTINCT FROM public.current_company_id() THEN
        RETURN NULL;
    END IF;

    SELECT id, party_id, type, date, total_fc, currency_code INTO v_doc
      FROM invoices
     WHERE id = p_invoice_id AND company_id = p_company_id AND type IN ('sale','purchase') AND deleted_at IS NULL;
    IF NOT FOUND OR v_doc.party_id IS NULL THEN RETURN NULL; END IF;
    IF v_doc.currency_code IS NULL OR v_doc.currency_code = 'PKR' THEN RETURN NULL; END IF;

    v_is_sale := (v_doc.type = 'sale');
    SELECT id INTO v_ctrl_id FROM accounts
     WHERE company_id = p_company_id AND code = CASE WHEN v_is_sale THEN '1100' ELSE '2000' END LIMIT 1;

    SELECT MIN(je.created_at) INTO v_doc_created
      FROM journal_lines jl JOIN journal_entries je ON je.id = jl.entry_id
     WHERE jl.company_id = p_company_id AND jl.account_id = v_ctrl_id
       AND jl.source_type = CASE WHEN v_is_sale THEN 'sale_invoice' ELSE 'purchase_bill' END
       AND jl.source_id = p_invoice_id;
    v_doc_created := COALESCE(v_doc_created, v_doc.date::timestamptz);

    IF v_is_sale THEN
        SELECT COALESCE(SUM(x.debit - x.credit), 0) INTO v_net FROM (
            SELECT i.date AS d,
                   COALESCE((SELECT MIN(je.created_at) FROM journal_lines jl JOIN journal_entries je ON je.id = jl.entry_id
                              WHERE jl.company_id = p_company_id AND jl.account_id = v_ctrl_id
                                AND jl.source_type = CASE WHEN i.type = 'sale' THEN 'sale_invoice' ELSE 'sale_return' END
                                AND jl.source_id = i.id), i.date::timestamptz) AS c,
                   CASE WHEN i.type = 'sale' THEN COALESCE(i.total_fc, 0) ELSE 0 END AS debit,
                   CASE WHEN i.type = 'sale_return' THEN COALESCE(i.total_fc, 0) ELSE 0 END AS credit
              FROM invoices i
             WHERE i.company_id = p_company_id AND i.party_id = v_doc.party_id AND i.type IN ('sale','sale_return')
               AND i.deleted_at IS NULL AND i.id <> p_invoice_id
            UNION ALL
            SELECT je.date, je.created_at, GREATEST(COALESCE(jl.amount_currency, 0), 0), GREATEST(-COALESCE(jl.amount_currency, 0), 0)
              FROM journal_lines jl JOIN journal_entries je ON je.id = jl.entry_id
             WHERE jl.company_id = p_company_id AND jl.account_id = v_ctrl_id
               AND jl.source_type IN ('receipt','receipt_reversal')
               AND jl.source_id IN (SELECT r.id FROM receipts r WHERE r.party_id = v_doc.party_id AND r.company_id = p_company_id)
            UNION ALL
            SELECT je.date, je.created_at, GREATEST(COALESCE(jl.amount_currency, 0), 0), GREATEST(-COALESCE(jl.amount_currency, 0), 0)
              FROM journal_lines jl JOIN journal_entries je ON je.id = jl.entry_id
             WHERE jl.company_id = p_company_id AND jl.account_id = v_ctrl_id
               AND jl.source_type IN ('customer_opening','opening_balance') AND jl.source_id = v_doc.party_id
        ) x
        WHERE x.d < v_doc.date OR (x.d = v_doc.date AND x.c < v_doc_created);

        SELECT EXISTS (SELECT 1 FROM journal_lines jl WHERE jl.company_id = p_company_id AND jl.account_id = v_ctrl_id
                        AND jl.source_type IN ('customer_opening','opening_balance') AND jl.source_id = v_doc.party_id) INTO v_has_tagged;
        IF NOT v_has_tagged THEN
            SELECT COALESCE(opening_fc, 0) INTO v_party_open FROM customers WHERE id = v_doc.party_id AND company_id = p_company_id;
        END IF;
        v_opening := v_net + COALESCE(v_party_open, 0);
    ELSE
        SELECT COALESCE(SUM(x.debit - x.credit), 0) INTO v_net FROM (
            SELECT i.date AS d,
                   COALESCE((SELECT MIN(je.created_at) FROM journal_lines jl JOIN journal_entries je ON je.id = jl.entry_id
                              WHERE jl.company_id = p_company_id AND jl.account_id = v_ctrl_id
                                AND jl.source_type = CASE WHEN i.type = 'purchase' THEN 'purchase_bill' ELSE 'purchase_return' END
                                AND jl.source_id = i.id), i.date::timestamptz) AS c,
                   CASE WHEN i.type = 'purchase_return' THEN COALESCE(i.total_fc, 0) ELSE 0 END AS debit,
                   CASE WHEN i.type = 'purchase' THEN COALESCE(i.total_fc, 0) ELSE 0 END AS credit
              FROM invoices i
             WHERE i.company_id = p_company_id AND i.party_id = v_doc.party_id AND i.type IN ('purchase','purchase_return')
               AND i.deleted_at IS NULL AND i.id <> p_invoice_id
            UNION ALL
            SELECT je.date, je.created_at, GREATEST(COALESCE(jl.amount_currency, 0), 0), GREATEST(-COALESCE(jl.amount_currency, 0), 0)
              FROM journal_lines jl JOIN journal_entries je ON je.id = jl.entry_id
             WHERE jl.company_id = p_company_id AND jl.account_id = v_ctrl_id
               AND jl.source_type IN ('payment','payment_reversal')
               AND jl.source_id IN (SELECT p.id FROM payments p WHERE p.party_id = v_doc.party_id AND p.company_id = p_company_id)
            UNION ALL
            SELECT je.date, je.created_at, GREATEST(COALESCE(jl.amount_currency, 0), 0), GREATEST(-COALESCE(jl.amount_currency, 0), 0)
              FROM journal_lines jl JOIN journal_entries je ON je.id = jl.entry_id
             WHERE jl.company_id = p_company_id AND jl.account_id = v_ctrl_id
               AND jl.source_type = 'supplier_opening' AND jl.source_id = v_doc.party_id
        ) x
        WHERE x.d < v_doc.date OR (x.d = v_doc.date AND x.c < v_doc_created);

        SELECT EXISTS (SELECT 1 FROM journal_lines jl WHERE jl.company_id = p_company_id AND jl.account_id = v_ctrl_id
                        AND jl.source_type = 'supplier_opening' AND jl.source_id = v_doc.party_id) INTO v_has_tagged;
        IF NOT v_has_tagged THEN
            SELECT COALESCE(opening_fc, 0) INTO v_party_open FROM suppliers WHERE id = v_doc.party_id AND company_id = p_company_id;
        END IF;
        v_opening := (-v_net) + COALESCE(v_party_open, 0);
    END IF;

    RETURN jsonb_build_object(
        'party_type',      CASE WHEN v_is_sale THEN 'customer' ELSE 'supplier' END,
        'currency_code',   v_doc.currency_code,
        'opening_balance', ROUND(v_opening, 2),
        'document_amount', ROUND(COALESCE(v_doc.total_fc, 0), 2),
        'total',           ROUND(v_opening + COALESCE(v_doc.total_fc, 0), 2)
    );
END;
$function$;

-- ---------- receipt ----------
CREATE OR REPLACE FUNCTION public.get_receipt_balance_summary_fc(p_company_id uuid, p_receipt_id bigint)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
    v_rec RECORD; v_ctrl_id integer; v_rec_created timestamptz; v_net numeric := 0; v_party_open numeric := 0;
    v_has_tagged boolean := false; v_opening numeric; v_document numeric := 0; v_has_own_journal boolean := false; v_role text;
BEGIN
    v_role := COALESCE(NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role', '');
    IF v_role = 'authenticated' AND p_company_id IS DISTINCT FROM public.current_company_id() THEN
        RETURN NULL;
    END IF;

    SELECT id, party_id, date, amount_fc, currency_code INTO v_rec FROM receipts WHERE id = p_receipt_id AND company_id = p_company_id;
    IF NOT FOUND OR v_rec.party_id IS NULL THEN RETURN NULL; END IF;
    IF v_rec.currency_code IS NULL OR v_rec.currency_code = 'PKR' THEN RETURN NULL; END IF;

    SELECT id INTO v_ctrl_id FROM accounts WHERE company_id = p_company_id AND code = '1100' LIMIT 1;

    SELECT EXISTS (SELECT 1 FROM journal_lines jl WHERE jl.company_id = p_company_id AND jl.account_id = v_ctrl_id
                    AND jl.source_type IN ('receipt','receipt_reversal') AND jl.source_id = p_receipt_id) INTO v_has_own_journal;
    IF v_has_own_journal THEN
        -- credit minus debit on AR, in foreign currency (amount_currency is debit minus credit)
        SELECT COALESCE(-SUM(COALESCE(jl.amount_currency, 0)), 0) INTO v_document
          FROM journal_lines jl
         WHERE jl.company_id = p_company_id AND jl.account_id = v_ctrl_id
           AND jl.source_type IN ('receipt','receipt_reversal') AND jl.source_id = p_receipt_id;
    ELSE
        v_document := COALESCE(v_rec.amount_fc, 0);
    END IF;

    SELECT MIN(je.created_at) INTO v_rec_created
      FROM journal_lines jl JOIN journal_entries je ON je.id = jl.entry_id
     WHERE jl.company_id = p_company_id AND jl.account_id = v_ctrl_id AND jl.source_type = 'receipt' AND jl.source_id = p_receipt_id;
    v_rec_created := COALESCE(v_rec_created, v_rec.date::timestamptz);

    SELECT COALESCE(SUM(x.debit - x.credit), 0) INTO v_net FROM (
        SELECT i.date AS d,
               COALESCE((SELECT MIN(je.created_at) FROM journal_lines jl JOIN journal_entries je ON je.id = jl.entry_id
                          WHERE jl.company_id = p_company_id AND jl.account_id = v_ctrl_id
                            AND jl.source_type = CASE WHEN i.type = 'sale' THEN 'sale_invoice' ELSE 'sale_return' END
                            AND jl.source_id = i.id), i.date::timestamptz) AS c,
               CASE WHEN i.type = 'sale' THEN COALESCE(i.total_fc, 0) ELSE 0 END AS debit,
               CASE WHEN i.type = 'sale_return' THEN COALESCE(i.total_fc, 0) ELSE 0 END AS credit
          FROM invoices i
         WHERE i.company_id = p_company_id AND i.party_id = v_rec.party_id AND i.type IN ('sale','sale_return') AND i.deleted_at IS NULL
        UNION ALL
        SELECT je.date, je.created_at, GREATEST(COALESCE(jl.amount_currency, 0), 0), GREATEST(-COALESCE(jl.amount_currency, 0), 0)
          FROM journal_lines jl JOIN journal_entries je ON je.id = jl.entry_id
         WHERE jl.company_id = p_company_id AND jl.account_id = v_ctrl_id
           AND jl.source_type IN ('receipt','receipt_reversal')
           AND jl.source_id IN (SELECT r.id FROM receipts r WHERE r.party_id = v_rec.party_id AND r.company_id = p_company_id AND r.id <> p_receipt_id)
        UNION ALL
        SELECT je.date, je.created_at, GREATEST(COALESCE(jl.amount_currency, 0), 0), GREATEST(-COALESCE(jl.amount_currency, 0), 0)
          FROM journal_lines jl JOIN journal_entries je ON je.id = jl.entry_id
         WHERE jl.company_id = p_company_id AND jl.account_id = v_ctrl_id
           AND jl.source_type IN ('customer_opening','opening_balance') AND jl.source_id = v_rec.party_id
    ) x
    WHERE x.d < v_rec.date OR (x.d = v_rec.date AND x.c < v_rec_created);

    SELECT EXISTS (SELECT 1 FROM journal_lines jl WHERE jl.company_id = p_company_id AND jl.account_id = v_ctrl_id
                    AND jl.source_type IN ('customer_opening','opening_balance') AND jl.source_id = v_rec.party_id) INTO v_has_tagged;
    IF NOT v_has_tagged THEN
        SELECT COALESCE(opening_fc, 0) INTO v_party_open FROM customers WHERE id = v_rec.party_id AND company_id = p_company_id;
    END IF;
    v_opening := v_net + COALESCE(v_party_open, 0);

    RETURN jsonb_build_object(
        'party_type', 'customer', 'currency_code', v_rec.currency_code,
        'opening_balance', ROUND(v_opening, 2), 'document_amount', ROUND(v_document, 2),
        'total', ROUND(v_opening - v_document, 2));
END;
$function$;

-- ---------- vendor payment ----------
CREATE OR REPLACE FUNCTION public.get_payment_balance_summary_fc(p_company_id uuid, p_payment_id integer)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
    v_pay RECORD; v_ctrl_id integer; v_pay_created timestamptz; v_net numeric := 0; v_party_open numeric := 0;
    v_has_tagged boolean := false; v_opening numeric; v_document numeric := 0; v_has_own_journal boolean := false; v_role text;
BEGIN
    v_role := COALESCE(NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role', '');
    IF v_role = 'authenticated' AND p_company_id IS DISTINCT FROM public.current_company_id() THEN
        RETURN NULL;
    END IF;

    SELECT id, party_id, payment_date, amount_fc, currency_code INTO v_pay
      FROM payments WHERE id = p_payment_id AND company_id = p_company_id AND party_type = 'supplier';
    IF NOT FOUND OR v_pay.party_id IS NULL THEN RETURN NULL; END IF;
    IF v_pay.currency_code IS NULL OR v_pay.currency_code = 'PKR' THEN RETURN NULL; END IF;

    SELECT id INTO v_ctrl_id FROM accounts WHERE company_id = p_company_id AND code = '2000' LIMIT 1;

    SELECT EXISTS (SELECT 1 FROM journal_lines jl WHERE jl.company_id = p_company_id AND jl.account_id = v_ctrl_id
                    AND jl.source_type IN ('payment','payment_reversal') AND jl.source_id = p_payment_id) INTO v_has_own_journal;
    IF v_has_own_journal THEN
        -- debit minus credit on AP in foreign currency (= amount_currency)
        SELECT COALESCE(SUM(COALESCE(jl.amount_currency, 0)), 0) INTO v_document
          FROM journal_lines jl
         WHERE jl.company_id = p_company_id AND jl.account_id = v_ctrl_id
           AND jl.source_type IN ('payment','payment_reversal') AND jl.source_id = p_payment_id;
    ELSE
        v_document := COALESCE(v_pay.amount_fc, 0);
    END IF;

    SELECT MIN(je.created_at) INTO v_pay_created
      FROM journal_lines jl JOIN journal_entries je ON je.id = jl.entry_id
     WHERE jl.company_id = p_company_id AND jl.account_id = v_ctrl_id AND jl.source_type = 'payment' AND jl.source_id = p_payment_id;
    v_pay_created := COALESCE(v_pay_created, v_pay.payment_date::timestamptz);

    SELECT COALESCE(SUM(x.debit - x.credit), 0) INTO v_net FROM (
        SELECT i.date AS d,
               COALESCE((SELECT MIN(je.created_at) FROM journal_lines jl JOIN journal_entries je ON je.id = jl.entry_id
                          WHERE jl.company_id = p_company_id AND jl.account_id = v_ctrl_id
                            AND jl.source_type = CASE WHEN i.type = 'purchase' THEN 'purchase_bill' ELSE 'purchase_return' END
                            AND jl.source_id = i.id), i.date::timestamptz) AS c,
               CASE WHEN i.type = 'purchase_return' THEN COALESCE(i.total_fc, 0) ELSE 0 END AS debit,
               CASE WHEN i.type = 'purchase' THEN COALESCE(i.total_fc, 0) ELSE 0 END AS credit
          FROM invoices i
         WHERE i.company_id = p_company_id AND i.party_id = v_pay.party_id AND i.type IN ('purchase','purchase_return') AND i.deleted_at IS NULL
        UNION ALL
        SELECT je.date, je.created_at, GREATEST(COALESCE(jl.amount_currency, 0), 0), GREATEST(-COALESCE(jl.amount_currency, 0), 0)
          FROM journal_lines jl JOIN journal_entries je ON je.id = jl.entry_id
         WHERE jl.company_id = p_company_id AND jl.account_id = v_ctrl_id
           AND jl.source_type IN ('payment','payment_reversal')
           AND jl.source_id IN (SELECT p.id FROM payments p WHERE p.party_id = v_pay.party_id AND p.company_id = p_company_id AND p.id <> p_payment_id)
        UNION ALL
        SELECT je.date, je.created_at, GREATEST(COALESCE(jl.amount_currency, 0), 0), GREATEST(-COALESCE(jl.amount_currency, 0), 0)
          FROM journal_lines jl JOIN journal_entries je ON je.id = jl.entry_id
         WHERE jl.company_id = p_company_id AND jl.account_id = v_ctrl_id
           AND jl.source_type = 'supplier_opening' AND jl.source_id = v_pay.party_id
    ) x
    WHERE x.d < v_pay.payment_date OR (x.d = v_pay.payment_date AND x.c < v_pay_created);

    SELECT EXISTS (SELECT 1 FROM journal_lines jl WHERE jl.company_id = p_company_id AND jl.account_id = v_ctrl_id
                    AND jl.source_type = 'supplier_opening' AND jl.source_id = v_pay.party_id) INTO v_has_tagged;
    IF NOT v_has_tagged THEN
        SELECT COALESCE(opening_fc, 0) INTO v_party_open FROM suppliers WHERE id = v_pay.party_id AND company_id = p_company_id;
    END IF;
    v_opening := (-v_net) + COALESCE(v_party_open, 0);

    RETURN jsonb_build_object(
        'party_type', 'supplier', 'currency_code', v_pay.currency_code,
        'opening_balance', ROUND(v_opening, 2), 'document_amount', ROUND(v_document, 2),
        'total', ROUND(v_opening - v_document, 2));
END;
$function$;

COMMIT;
