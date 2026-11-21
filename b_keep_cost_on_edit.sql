-- OneAccounts Fix B: editing an invoice keeps the ORIGINAL saved cost of each product.
-- Only the cost handling changed (marked "FIX B"). Same signature, so no overload is created.
-- RUN ONLY AFTER re-saving the invoices that have a wrong saved cost (see step 2).

CREATE OR REPLACE FUNCTION public.update_invoice_transaction_pkr(p_invoice_id integer, p_company_id uuid, p_party_id integer, p_invoice_date date, p_due_date date, p_items jsonb, p_reference text DEFAULT ''::text, p_notes text DEFAULT ''::text, p_user_email text DEFAULT 'system'::text, p_tax_enabled boolean DEFAULT false, p_automation_config jsonb DEFAULT '{}'::jsonb, p_automation_allowed boolean DEFAULT false, p_business_type text DEFAULT ''::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
AS $function$
DECLARE
    v_old_invoice RECORD;
    v_old_je_ids INTEGER[];
    v_total NUMERIC := 0;
    v_total_tax NUMERIC := 0;
    v_total_cogs NUMERIC := 0;
    v_gross_total NUMERIC := 0;
    v_receivable_account_id INTEGER;
    v_je_id INTEGER;
    v_item JSONB;
    v_qty NUMERIC;
    v_unit_price NUMERIC;
    v_line_total NUMERIC;
    v_tax_amount NUMERIC;
    v_account_id INTEGER;
    v_activity_id INTEGER;
    v_location_id INTEGER;
    v_project_id INTEGER;
    v_donor_id INTEGER;
    v_debit_lines JSONB[];
    v_credit_lines JSONB[];
    v_fiscal_year INTEGER;
    v_budget_available NUMERIC;
    v_spent NUMERIC;
    v_budget NUMERIC;
    v_result JSONB;
    v_error_message TEXT;
    v_product_id INTEGER;
    v_available_stock NUMERIC;
    v_product_name TEXT;
    v_credit_item JSONB;
    v_cost_price NUMERIC;
    v_cogs_account_id INTEGER;
    v_inventory_account_id INTEGER;
    v_expense_enabled BOOLEAN;
    v_profit_enabled BOOLEAN;
    v_expense_rules JSONB;
    v_partners JSONB;
    v_total_automation_expense NUMERIC := 0;
    v_rule JSONB;
    v_rule_amount NUMERIC;
    v_payable_account_id INTEGER;
    v_net_profit NUMERIC;
    v_retained_earnings_id INTEGER;
    v_partner JSONB;
    v_partner_account_id INTEGER;
    v_partner_amount NUMERIC;
    v_allocated NUMERIC := 0;
    v_partner_idx INTEGER := 0;
    v_active_partner_count INTEGER;
    v_active_partners JSONB[];
    v_old_costs JSONB := '{}'::jsonb;   -- FIX B: original saved cost per product
    v_old_cost NUMERIC;                 -- FIX B
BEGIN
    v_fiscal_year := EXTRACT(YEAR FROM CURRENT_DATE)::INTEGER;

    SELECT * INTO v_old_invoice FROM invoices WHERE id = p_invoice_id AND company_id = p_company_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Invoice not found';
    END IF;

    IF v_old_invoice.status = 'Returned' THEN
        RAISE EXCEPTION 'Invoice % has been returned and can no longer be edited.', v_old_invoice.invoice_no;
    END IF;

    -- FIX B: remember the cost each product was sold at (quantity-weighted), before the lines are deleted.
    -- A saved cost of 0 or less means "cost was unknown", so it is not kept (current cost is used instead).
    SELECT COALESCE(jsonb_object_agg(c.product_id::text, c.avg_cost), '{}'::jsonb) INTO v_old_costs
    FROM (
        SELECT product_id, ROUND(SUM(qty * cost_snapshot) / NULLIF(SUM(qty), 0), 2) AS avg_cost
        FROM invoice_items
        WHERE invoice_id = p_invoice_id AND company_id = p_company_id
          AND product_id IS NOT NULL AND qty > 0 AND COALESCE(cost_snapshot, 0) > 0
        GROUP BY product_id
    ) c
    WHERE c.avg_cost IS NOT NULL;

    SELECT ARRAY_AGG(DISTINCT entry_id) INTO v_old_je_ids
    FROM journal_lines
    WHERE source_type = 'sale_invoice' AND source_id = p_invoice_id AND company_id = p_company_id;

    UPDATE accounts a
    SET balance = a.balance - jl.net
    FROM (
        SELECT account_id, SUM(debit - credit) AS net
        FROM journal_lines
        WHERE source_type = 'sale_invoice' AND source_id = p_invoice_id AND company_id = p_company_id
        GROUP BY account_id
    ) jl
    WHERE a.id = jl.account_id AND a.company_id = p_company_id;

    DELETE FROM journal_lines WHERE source_type = 'sale_invoice' AND source_id = p_invoice_id AND company_id = p_company_id;
    IF v_old_je_ids IS NOT NULL THEN
        DELETE FROM journal_entries WHERE id = ANY(v_old_je_ids) AND company_id = p_company_id;
    END IF;

    IF v_old_invoice.party_id IS NOT NULL THEN
        UPDATE customers SET balance = COALESCE(balance,0) - v_old_invoice.total
        WHERE id = v_old_invoice.party_id AND company_id = p_company_id;
    END IF;

    DELETE FROM stock_moves WHERE source_type = 'invoice' AND source_id = p_invoice_id AND company_id = p_company_id;
    DELETE FROM invoice_items WHERE invoice_id = p_invoice_id AND company_id = p_company_id;

    SELECT id INTO v_receivable_account_id FROM accounts WHERE code = '1100' AND company_id = p_company_id;
    IF v_receivable_account_id IS NULL THEN
        SELECT id INTO v_receivable_account_id FROM accounts WHERE type = 'Asset' AND company_id = p_company_id LIMIT 1;
    END IF;
    IF v_receivable_account_id IS NULL THEN
        INSERT INTO accounts (code, name, type, company_id, balance)
        VALUES ('1100', 'Accounts Receivable', 'Asset', p_company_id, 0)
        RETURNING id INTO v_receivable_account_id;
    END IF;

    SELECT id INTO v_cogs_account_id FROM accounts WHERE code = '5000' AND company_id = p_company_id;
    SELECT id INTO v_inventory_account_id FROM accounts WHERE code = '1200' AND company_id = p_company_id;

    -- Hook: business-type-specific pre-transaction validation (e.g. NGO budgets).
    PERFORM validate_transaction_budget(p_company_id, p_business_type, p_items, v_fiscal_year);

    FOR v_item IN SELECT * FROM jsonb_array_elements(p_items)
    LOOP
        v_product_id := COALESCE((v_item->>'product_id')::INTEGER, NULL);
        IF v_product_id IS NOT NULL THEN
            v_qty := COALESCE((v_item->>'qty')::NUMERIC, 0);
            SELECT qty_on_hand, name INTO v_available_stock, v_product_name
            FROM products WHERE id = v_product_id AND company_id = p_company_id AND deleted_at IS NULL;
            IF v_available_stock IS NULL THEN
                RAISE EXCEPTION 'Product ID % not found or inactive', v_product_id;
            END IF;
            IF v_qty > v_available_stock THEN
                RAISE EXCEPTION 'Insufficient stock for """"%"""". Available: %, requested: %.', v_product_name, v_available_stock, v_qty;
            END IF;
        END IF;
    END LOOP;

    UPDATE invoices
    SET party_id = p_party_id, date = p_invoice_date, due_date = p_due_date,
        reference = p_reference, notes = p_notes, updated_by = public.get_acting_user_label(p_user_email)
    WHERE id = p_invoice_id AND company_id = p_company_id;

    FOR v_item IN SELECT * FROM jsonb_array_elements(p_items)
    LOOP
        v_qty := COALESCE((v_item->>'qty')::NUMERIC, 0);
        v_unit_price := COALESCE((v_item->>'unit_price')::NUMERIC, 0);
        v_line_total := ROUND(v_qty * v_unit_price, 2);                                  -- ROUNDING POLICY
        v_tax_amount := ROUND(COALESCE((v_item->>'tax_amount')::NUMERIC, 0), 2);         -- ROUNDING POLICY
        v_account_id := COALESCE((v_item->>'account_id')::INTEGER, NULL);
        v_location_id := COALESCE((v_item->>'location_id')::INTEGER, NULL);
        v_activity_id := COALESCE((v_item->>'activity_id')::INTEGER, NULL);
        v_project_id := COALESCE((v_item->>'project_id')::INTEGER, NULL);
        v_donor_id := COALESCE((v_item->>'donor_id')::INTEGER, NULL);
        v_product_id := COALESCE((v_item->>'product_id')::INTEGER, NULL);

        -- FIX B: a product that was already on this invoice keeps the cost it was sold at.
        -- A new product, a changed product, or a line whose old cost was unknown takes the current cost.
        v_cost_price := 0;
        IF v_product_id IS NOT NULL THEN
            v_old_cost := NULLIF(v_old_costs ->> v_product_id::text, '')::NUMERIC;
            IF v_old_cost IS NOT NULL AND v_old_cost > 0 THEN
                v_cost_price := v_old_cost;
            ELSE
                SELECT cost_price INTO v_cost_price FROM products WHERE id = v_product_id AND company_id = p_company_id;
                v_cost_price := COALESCE(v_cost_price, 0);
            END IF;
        END IF;

        IF v_account_id IS NULL THEN
            SELECT id INTO v_account_id FROM accounts WHERE code = '4000' AND company_id = p_company_id;
            IF v_account_id IS NULL THEN
                SELECT id INTO v_account_id FROM accounts WHERE type = 'Revenue' AND company_id = p_company_id LIMIT 1;
            END IF;
        END IF;
        IF v_account_id IS NULL THEN
            RAISE EXCEPTION 'No revenue account found for item: %', (v_item->>'description');
        END IF;

        v_total := v_total + v_line_total;
        v_total_tax := v_total_tax + COALESCE(v_tax_amount, 0);

        INSERT INTO invoice_items (invoice_id, product_id, description, qty, unit_price, total, account_id, location_id, activity_id, company_id, tax_code_id, tax_code_snapshot, tax_name_snapshot, tax_rate, tax_amount, project_id, donor_id, cost_snapshot)
        VALUES (p_invoice_id, v_product_id, COALESCE(v_item->>'description', ''), v_qty, v_unit_price, v_line_total + COALESCE(v_tax_amount, 0), v_account_id, v_location_id, v_activity_id, p_company_id, COALESCE((v_item->>'tax_code_id')::UUID, NULL), v_item->>'tax_code_snapshot', v_item->>'tax_name_snapshot', COALESCE((v_item->>'tax_rate')::NUMERIC, 0), COALESCE(v_tax_amount, 0), v_project_id, v_donor_id, v_cost_price);

        v_credit_lines := array_append(v_credit_lines, jsonb_build_object('account_id', v_account_id, 'debit', 0, 'credit', v_line_total, 'location_id', v_location_id, 'activity_id', v_activity_id, 'project_id', v_project_id, 'donor_id', v_donor_id));

        IF p_tax_enabled AND COALESCE(v_tax_amount, 0) > 0 THEN
            DECLARE v_tax_account_id INTEGER;
            BEGIN
                SELECT tax_account_id INTO v_tax_account_id FROM tax_codes WHERE id = (v_item->>'tax_code_id')::UUID AND company_id = p_company_id;
                IF v_tax_account_id IS NOT NULL THEN
                    v_credit_lines := array_append(v_credit_lines, jsonb_build_object('account_id', v_tax_account_id, 'debit', 0, 'credit', v_tax_amount, 'location_id', v_location_id, 'activity_id', v_activity_id, 'project_id', v_project_id, 'donor_id', v_donor_id));
                END IF;
            END;
        END IF;

        IF v_product_id IS NOT NULL AND v_cogs_account_id IS NOT NULL AND v_inventory_account_id IS NOT NULL THEN
            IF v_cost_price > 0 AND v_qty > 0 THEN
                DECLARE v_cogs_amount NUMERIC := ROUND(v_qty * v_cost_price, 2);          -- ROUNDING POLICY
                BEGIN
                    v_total_cogs := v_total_cogs + v_cogs_amount;
                    v_debit_lines := array_append(v_debit_lines, jsonb_build_object('account_id', v_cogs_account_id, 'debit', v_cogs_amount, 'credit', 0, 'location_id', v_location_id, 'activity_id', v_activity_id, 'project_id', v_project_id, 'donor_id', v_donor_id));
                    v_credit_lines := array_append(v_credit_lines, jsonb_build_object('account_id', v_inventory_account_id, 'debit', 0, 'credit', v_cogs_amount, 'location_id', v_location_id, 'activity_id', v_activity_id, 'project_id', v_project_id, 'donor_id', v_donor_id));
                END;
            END IF;
        END IF;
    END LOOP;

    INSERT INTO stock_moves (company_id, product_id, move_type, qty, date, ref, reason, source_type, source_id)
    SELECT p_company_id, COALESCE((item->>'product_id')::INTEGER, NULL), 'sale', -COALESCE((item->>'qty')::NUMERIC, 0), p_invoice_date, v_old_invoice.invoice_no, 'Invoice ' || v_old_invoice.invoice_no || ' (edited)', 'invoice', p_invoice_id
    FROM jsonb_array_elements(p_items) AS item
    WHERE (item->>'product_id') IS NOT NULL;

    IF p_automation_allowed THEN
        v_expense_enabled := (p_automation_config->>'expenseEnabled')::boolean;
        v_profit_enabled  := (p_automation_config->>'profitEnabled')::boolean;
        v_expense_rules   := p_automation_config->'expenseRules';
        v_partners        := p_automation_config->'partners';

        IF v_expense_enabled AND v_expense_rules IS NOT NULL AND jsonb_array_length(v_expense_rules) > 0 THEN
            FOR v_rule IN SELECT * FROM jsonb_array_elements(v_expense_rules)
            LOOP
                v_rule_amount := ROUND((v_total * (v_rule->>'rate')::NUMERIC) / 100, 2);    -- ROUNDING POLICY
                IF v_rule_amount > 0 AND (v_rule->>'account_id')::INTEGER IS NOT NULL THEN
                    v_total_automation_expense := v_total_automation_expense + v_rule_amount;
                    v_debit_lines := array_append(v_debit_lines, jsonb_build_object('account_id', (v_rule->>'account_id')::INTEGER, 'debit', v_rule_amount, 'credit', 0, 'location_id', NULL, 'activity_id', NULL, 'project_id', NULL, 'donor_id', NULL));
                END IF;
            END LOOP;
            IF v_total_automation_expense > 0 THEN
                SELECT id INTO v_payable_account_id FROM accounts WHERE code = '2100' AND company_id = p_company_id;
                IF v_payable_account_id IS NULL THEN
                    SELECT id INTO v_payable_account_id FROM accounts WHERE code = '2001' AND company_id = p_company_id;
                END IF;
                IF v_payable_account_id IS NULL THEN
                    INSERT INTO accounts (code, name, type, company_id, balance) VALUES ('2100', 'Expenses Payable', 'Liability', p_company_id, 0) RETURNING id INTO v_payable_account_id;
                END IF;
                v_credit_lines := array_append(v_credit_lines, jsonb_build_object('account_id', v_payable_account_id, 'debit', 0, 'credit', v_total_automation_expense, 'location_id', NULL, 'activity_id', NULL, 'project_id', NULL, 'donor_id', NULL));
            END IF;
        END IF;

        IF v_profit_enabled AND v_partners IS NOT NULL AND jsonb_array_length(v_partners) > 0 THEN
            v_net_profit := v_total - v_total_automation_expense - v_total_cogs;
            IF v_net_profit > 0 THEN
                SELECT id INTO v_retained_earnings_id FROM accounts WHERE code = '3000' AND company_id = p_company_id;
                IF v_retained_earnings_id IS NOT NULL THEN
                    v_debit_lines := array_append(v_debit_lines, jsonb_build_object('account_id', v_retained_earnings_id, 'debit', v_net_profit, 'credit', 0, 'location_id', NULL, 'activity_id', NULL, 'project_id', NULL, 'donor_id', NULL));
                    v_active_partners := ARRAY[]::JSONB[];
                    FOR v_partner IN SELECT * FROM jsonb_array_elements(v_partners)
                    LOOP
                        IF (v_partner->>'account_id')::INTEGER IS NOT NULL AND (v_partner->>'percentage')::NUMERIC > 0 THEN
                            v_active_partners := array_append(v_active_partners, v_partner);
                        END IF;
                    END LOOP;
                    v_active_partner_count := array_length(v_active_partners, 1);
                    IF v_active_partner_count > 0 THEN
                        v_allocated := 0;
                        FOR v_partner_idx IN 1..v_active_partner_count
                        LOOP
                            v_partner := v_active_partners[v_partner_idx];
                            v_partner_account_id := (v_partner->>'account_id')::INTEGER;
                            v_partner_amount := ROUND((v_net_profit * (v_partner->>'percentage')::NUMERIC) / 100, 2);
                            IF v_partner_idx = v_active_partner_count THEN
                                v_partner_amount := v_net_profit - v_allocated;
                            ELSE
                                v_allocated := v_allocated + v_partner_amount;
                            END IF;
                            IF v_partner_amount > 0 THEN
                                v_credit_lines := array_append(v_credit_lines, jsonb_build_object('account_id', v_partner_account_id, 'debit', 0, 'credit', v_partner_amount, 'location_id', NULL, 'activity_id', NULL, 'project_id', NULL, 'donor_id', NULL));
                            END IF;
                        END LOOP;
                    END IF;
                END IF;
            END IF;
        END IF;
    END IF;

    v_gross_total := v_total + v_total_tax;
    UPDATE invoices SET total = v_gross_total, total_tax = v_total_tax WHERE id = p_invoice_id;
    UPDATE customers SET balance = COALESCE(balance, 0) + v_gross_total WHERE id = p_party_id AND company_id = p_company_id;

    v_debit_lines := array_append(v_debit_lines, jsonb_build_object('account_id', v_receivable_account_id, 'debit', v_gross_total, 'credit', 0, 'location_id', NULL, 'activity_id', NULL, 'project_id', NULL, 'donor_id', NULL));
    FOR v_credit_item IN SELECT * FROM unnest(v_credit_lines)
    LOOP
        v_debit_lines := array_append(v_debit_lines, v_credit_item);
    END LOOP;

    INSERT INTO journal_entries (company_id, entry_no, date, description)
    VALUES (p_company_id, 'JE-INV-' || v_old_invoice.invoice_no, p_invoice_date, 'Sales Invoice ' || v_old_invoice.invoice_no)
    RETURNING id INTO v_je_id;

    INSERT INTO journal_lines (entry_id, company_id, account_id, debit, credit, location_id, activity_id, project_id, donor_id, source_type, source_id)
    SELECT v_je_id, p_company_id, (line->>'account_id')::INTEGER, (line->>'debit')::NUMERIC, (line->>'credit')::NUMERIC, COALESCE((line->>'location_id')::INTEGER, NULL), COALESCE((line->>'activity_id')::INTEGER, NULL), COALESCE((line->>'project_id')::INTEGER, NULL), COALESCE((line->>'donor_id')::INTEGER, NULL), 'sale_invoice', p_invoice_id
    FROM unnest(v_debit_lines) AS line;

    WITH balance_updates AS (
        SELECT account_id, SUM(debit - credit) AS delta FROM journal_lines WHERE entry_id = v_je_id GROUP BY account_id
    )
    UPDATE accounts SET balance = balance + delta FROM balance_updates
    WHERE accounts.id = balance_updates.account_id AND accounts.company_id = p_company_id;

    v_result := jsonb_build_object('success', true, 'invoice_id', p_invoice_id, 'invoice_no', v_old_invoice.invoice_no, 'journal_entry_id', v_je_id, 'total', v_gross_total, 'total_tax', v_total_tax);
    RETURN v_result;

EXCEPTION
    WHEN OTHERS THEN
        GET STACKED DIAGNOSTICS v_error_message = MESSAGE_TEXT;
        RAISE EXCEPTION 'Failed to update invoice: %', v_error_message;
END;
$function$;
