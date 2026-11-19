-- =====================================================================
-- OneAccounts - Multi-Currency Stage 4B-2: manual journal lines on a USD (foreign) bank account
-- create_journal_entry keeps its signature. Each line may now carry two OPTIONAL keys:
--   "currency_code": "USD", "amount_fc": 1000     (the foreign amount; the line's debit/credit stay the PKR value)
-- A line without them behaves EXACTLY as before. A foreign amount is accepted only on a bank account of that currency.
-- Safe to run twice. Requires mc4b_foreign_banks.sql (4B-1) installed first.
-- =====================================================================
BEGIN;

CREATE OR REPLACE FUNCTION public.create_journal_entry(p_company_id uuid, p_date date, p_description text DEFAULT NULL::text, p_lines jsonb DEFAULT '[]'::jsonb)
 RETURNS TABLE(entry_id integer, entry_no text, error_msg text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_entry_no  text;
  v_entry_id  integer;
  v_prefix    text;
  v_max_num   integer;
  v_line      jsonb;
  v_account_id integer;
  v_debit     numeric;
  v_credit    numeric;
  v_narration text;
  v_location_id bigint;
  v_activity_id bigint;
  v_project_id bigint;
  v_donor_id  bigint;
  v_ccy       text;
  v_fc        numeric;
  v_ac        numeric;
BEGIN
  -- 1. Period validation
  PERFORM validate_posting(p_company_id, auth.uid(), p_date);

  -- 2. Generate entry number (now uses journal_entries.entry_no)
  v_prefix := 'JE-' || to_char(p_date, 'YYYYMMDD') || '-';
  SELECT COALESCE(MAX(NULLIF(regexp_replace(journal_entries.entry_no, '^JE-\d{8}-', ''), '')::integer), 0)
    INTO v_max_num
    FROM journal_entries
    WHERE journal_entries.company_id = p_company_id
      AND journal_entries.entry_no ILIKE v_prefix || '%';
  v_entry_no := v_prefix || lpad((v_max_num + 1)::text, 3, '0');

  -- 3. Insert header
  INSERT INTO journal_entries (company_id, entry_no, date, description)
  VALUES (p_company_id, v_entry_no, p_date, p_description)
  RETURNING id INTO v_entry_id;

  -- 4. Process lines
  FOR v_line IN SELECT * FROM jsonb_array_elements(p_lines)
  LOOP
    v_account_id := (v_line->>'account_id')::integer;
    v_debit      := COALESCE((v_line->>'debit')::numeric, 0);
    v_credit     := COALESCE((v_line->>'credit')::numeric, 0);
    v_narration  := v_line->>'narration';
    v_location_id:= NULLIF(v_line->>'location_id', '')::bigint;
    v_activity_id:= NULLIF(v_line->>'activity_id', '')::bigint;
    v_project_id := NULLIF(v_line->>'project_id', '')::bigint;
    v_donor_id   := NULLIF(v_line->>'donor_id', '')::bigint;

    IF v_account_id IS NULL OR (v_debit = 0 AND v_credit = 0) THEN
      CONTINUE;
    END IF;

    -- Stage 4B-2: optional foreign amount (only on a bank account of that currency)
    v_ccy := NULLIF(v_line->>'currency_code', '');
    v_fc  := NULLIF(v_line->>'amount_fc', '')::numeric;
    v_ac  := NULL;
    IF v_ccy IS NOT NULL AND v_ccy <> 'PKR' THEN
      IF v_fc IS NULL OR v_fc <= 0 THEN
        RAISE EXCEPTION 'Enter the % amount for this line.', v_ccy;
      END IF;
      IF v_debit > 0 AND v_credit > 0 THEN
        RAISE EXCEPTION 'A line with a % amount must be either a debit or a credit, not both.', v_ccy;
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
      p_company_id, v_entry_id, v_account_id, v_debit, v_credit, v_narration,
      v_location_id, v_activity_id, v_project_id, v_donor_id,
      'manual_journal', v_entry_id, v_ccy, v_ac
    );

    UPDATE accounts
    SET balance = balance + v_debit - v_credit
    WHERE id = v_account_id AND company_id = p_company_id;
  END LOOP;

  RETURN QUERY SELECT v_entry_id, v_entry_no, NULL::text;
EXCEPTION
  WHEN OTHERS THEN
    RETURN QUERY SELECT NULL::integer, NULL::text, SQLERRM;
END;
$function$;

-- friendlier wording of the safety net for a USD bank (mentions the journal line option)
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
    RAISE EXCEPTION 'The bank account "%" holds % only. Every entry on it must carry a % amount (use a % receipt, payment or Bank Transfer, or enter the % amount on the journal line).',
      v_name, v_ccy, v_ccy, v_ccy, v_ccy;
  END IF;
  RETURN NEW;
END $$;

COMMIT;
