-- =====================================================================
-- OneAccounts - Journal Edit, Stage 1
-- Adds update_journal_entry(): edit a MANUAL journal entry (one posted from the Journal screen).
-- create_journal_entry is NOT changed. No table is changed. Safe to run twice.
--
-- What it does, in ONE transaction (all or nothing):
--   1. checks the caller is an active admin/accountant of this company
--   2. checks the entry belongs to the company and that EVERY line is source_type 'manual_journal'
--      (invoices, receipts, payments, offsets, opening entries ... are refused - edit those at their source)
--   3. period lock: checks the OLD date and the NEW date (validate_posting)
--   4. validates the new lines on the server: accounts belong to the company, no negative amounts,
--      a line is a debit OR a credit, at least 2 lines, total debit = total credit
--   5. undoes the old lines' effect on accounts.balance, deletes the old lines
--      (the old values are kept by the trg_journal_lines audit trigger in data_change_logs)
--   6. updates date / description, inserts the new lines, applies their effect on accounts.balance
-- The entry number is kept as it is. Foreign-currency bank lines keep working (same keys as create).
-- On any error NOTHING is changed and the message is returned in error_msg.
-- =====================================================================
BEGIN;

CREATE OR REPLACE FUNCTION public.update_journal_entry(
  p_company_id  uuid,
  p_entry_id    integer,
  p_date        date,
  p_description text  DEFAULT NULL::text,
  p_lines       jsonb DEFAULT '[]'::jsonb
)
 RETURNS TABLE(entry_id integer, entry_no text, error_msg text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_entry      journal_entries%ROWTYPE;
  v_old_total  integer;
  v_old_other  integer;
  v_line       jsonb;
  v_account_id integer;
  v_debit      numeric;
  v_credit     numeric;
  v_narration  text;
  v_location_id bigint;
  v_activity_id bigint;
  v_project_id bigint;
  v_donor_id   bigint;
  v_ccy        text;
  v_fc         numeric;
  v_ac         numeric;
  v_count      integer := 0;
  v_sum_d      numeric := 0;
  v_sum_c      numeric := 0;
BEGIN
  -- 1. who is asking
  IF auth.uid() IS NULL OR NOT EXISTS (
       SELECT 1 FROM user_roles ur
       WHERE ur.user_id = auth.uid() AND ur.company_id = p_company_id
         AND ur.is_active AND ur.role IN ('admin', 'accountant')) THEN
    RAISE EXCEPTION 'You do not have permission to edit journal entries.';
  END IF;

  IF p_date IS NULL THEN
    RAISE EXCEPTION 'Date is required.';
  END IF;

  -- 2. the entry: lock it, and make sure it is a manual journal
  SELECT * INTO v_entry FROM journal_entries
   WHERE id = p_entry_id AND company_id = p_company_id AND deleted_at IS NULL
   FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Journal entry not found.';
  END IF;

  SELECT COUNT(*), COUNT(*) FILTER (WHERE jl.source_type IS DISTINCT FROM 'manual_journal')
    INTO v_old_total, v_old_other
    FROM journal_lines jl
   WHERE jl.entry_id = p_entry_id AND jl.company_id = p_company_id AND jl.deleted_at IS NULL;

  IF v_old_total = 0 OR v_old_other > 0
     OR (v_entry.source_type IS NOT NULL AND v_entry.source_type <> 'manual_journal') THEN
    RAISE EXCEPTION 'Only entries posted manually from the Journal screen can be edited. Edit this entry from its source document.';
  END IF;

  -- 3. period lock: the old date AND the new date
  PERFORM validate_posting(p_company_id, auth.uid(), v_entry.date);
  PERFORM validate_posting(p_company_id, auth.uid(), p_date);

  -- 4. validate the new lines before touching anything
  FOR v_line IN SELECT * FROM jsonb_array_elements(COALESCE(p_lines, '[]'::jsonb))
  LOOP
    v_account_id := NULLIF(v_line->>'account_id', '')::integer;
    v_debit      := ROUND(COALESCE(NULLIF(v_line->>'debit', '')::numeric, 0), 2);
    v_credit     := ROUND(COALESCE(NULLIF(v_line->>'credit', '')::numeric, 0), 2);

    IF v_account_id IS NULL OR (v_debit = 0 AND v_credit = 0) THEN
      CONTINUE;
    END IF;
    IF v_debit < 0 OR v_credit < 0 THEN
      RAISE EXCEPTION 'Debit and credit amounts cannot be negative.';
    END IF;
    IF v_debit > 0 AND v_credit > 0 THEN
      RAISE EXCEPTION 'A line must be either a debit or a credit, not both.';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM accounts a WHERE a.id = v_account_id AND a.company_id = p_company_id) THEN
      RAISE EXCEPTION 'A selected account does not belong to this company.';
    END IF;
    v_count := v_count + 1;
    v_sum_d := v_sum_d + v_debit;
    v_sum_c := v_sum_c + v_credit;
  END LOOP;

  IF v_count < 2 THEN
    RAISE EXCEPTION 'A journal entry needs at least two lines with an amount.';
  END IF;
  IF v_sum_d <> v_sum_c OR v_sum_d <= 0 THEN
    RAISE EXCEPTION 'Debits must equal credits (debit %, credit %).', v_sum_d, v_sum_c;
  END IF;

  -- 5. undo the old lines on the account balances, then remove them
  UPDATE accounts a
     SET balance = a.balance - s.d + s.c
    FROM (SELECT jl.account_id, SUM(jl.debit) AS d, SUM(jl.credit) AS c
            FROM journal_lines jl
           WHERE jl.entry_id = p_entry_id AND jl.company_id = p_company_id AND jl.deleted_at IS NULL
           GROUP BY jl.account_id) s
   WHERE a.id = s.account_id AND a.company_id = p_company_id;

  DELETE FROM journal_lines jl
   WHERE jl.entry_id = p_entry_id AND jl.company_id = p_company_id AND jl.deleted_at IS NULL;

  -- 6. header, then the new lines (same rules as create_journal_entry)
  UPDATE journal_entries
     SET date = p_date, description = p_description, updated_at = now()
   WHERE id = p_entry_id AND company_id = p_company_id;

  FOR v_line IN SELECT * FROM jsonb_array_elements(p_lines)
  LOOP
    v_account_id  := NULLIF(v_line->>'account_id', '')::integer;
    v_debit       := ROUND(COALESCE(NULLIF(v_line->>'debit', '')::numeric, 0), 2);
    v_credit      := ROUND(COALESCE(NULLIF(v_line->>'credit', '')::numeric, 0), 2);
    v_narration   := NULLIF(v_line->>'narration', '');
    v_location_id := NULLIF(v_line->>'location_id', '')::bigint;
    v_activity_id := NULLIF(v_line->>'activity_id', '')::bigint;
    v_project_id  := NULLIF(v_line->>'project_id', '')::bigint;
    v_donor_id    := NULLIF(v_line->>'donor_id', '')::bigint;

    IF v_account_id IS NULL OR (v_debit = 0 AND v_credit = 0) THEN
      CONTINUE;
    END IF;

    -- optional foreign amount (only on a bank account of that currency) - identical to create
    v_ccy := NULLIF(v_line->>'currency_code', '');
    v_fc  := NULLIF(v_line->>'amount_fc', '')::numeric;
    v_ac  := NULL;
    IF v_ccy IS NOT NULL AND v_ccy <> 'PKR' THEN
      IF v_fc IS NULL OR v_fc <= 0 THEN
        RAISE EXCEPTION 'Enter the % amount for this line.', v_ccy;
      END IF;
      IF NOT EXISTS (SELECT 1 FROM bank_accounts b
                      WHERE b.company_id = p_company_id AND b.account_id = v_account_id AND b.currency_code = v_ccy) THEN
        RAISE EXCEPTION 'A % amount can only be given on a % bank account.', v_ccy, v_ccy;
      END IF;
      v_fc := ROUND(v_fc, 2);
      v_ac := CASE WHEN v_debit > 0 THEN v_fc ELSE -v_fc END;
    ELSE
      v_ccy := NULL;
    END IF;

    INSERT INTO journal_lines (
      company_id, entry_id, account_id, debit, credit, narration,
      location_id, activity_id, project_id, donor_id,
      source_type, source_id, currency_code, amount_currency
    ) VALUES (
      p_company_id, p_entry_id, v_account_id, v_debit, v_credit, v_narration,
      v_location_id, v_activity_id, v_project_id, v_donor_id,
      'manual_journal', p_entry_id, v_ccy, v_ac
    );

    UPDATE accounts
       SET balance = balance + v_debit - v_credit
     WHERE id = v_account_id AND company_id = p_company_id;
  END LOOP;

  RETURN QUERY SELECT v_entry.id, v_entry.entry_no, NULL::text;
EXCEPTION
  WHEN OTHERS THEN
    RETURN QUERY SELECT NULL::integer, NULL::text, SQLERRM;
END;
$function$;

REVOKE ALL ON FUNCTION public.update_journal_entry(uuid, integer, date, text, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_journal_entry(uuid, integer, date, text, jsonb) TO authenticated, service_role;

COMMIT;
