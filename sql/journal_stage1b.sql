-- =====================================================================
-- OneAccounts - Journal Stage 1b
--   A. create_journal_entry hardened (same signature - it REPLACES the old one, no overload)
--   B. Journal attachments (own table + 4 functions, same idea as Receipt attachments)
-- Run once in the Supabase SQL Editor. Safe to run twice. Needs journal_edit_stage1.sql run first.
-- =====================================================================
BEGIN;

-- ---------------------------------------------------------------------
-- 0. Safety stop: if ANY other database function calls create_journal_entry, stop here
--    (the new permission check could affect it). Nothing is changed in that case.
-- ---------------------------------------------------------------------
DO $$
DECLARE v_names text;
BEGIN
  SELECT string_agg(p.proname, ', ') INTO v_names
    FROM pg_proc p
   WHERE p.pronamespace = 'public'::regnamespace
     AND p.proname NOT IN ('create_journal_entry', 'update_journal_entry')
     AND p.prosrc ILIKE '%create_journal_entry%';
  IF v_names IS NOT NULL THEN
    RAISE EXCEPTION 'STOP: these functions also call create_journal_entry: %. Send this message to Claude before continuing.', v_names;
  END IF;
END $$;

-- ---------------------------------------------------------------------
-- A. create_journal_entry - hardened
--    Added: caller must be an active admin/accountant of the company; accounts must belong to the
--    company; no negative amounts; a line is a debit OR a credit; at least 2 lines; debits = credits;
--    amounts rounded to 2 decimals. Everything else (numbering, foreign-amount rules, balances) is unchanged.
-- ---------------------------------------------------------------------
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
  v_count     integer := 0;
  v_sum_d     numeric := 0;
  v_sum_c     numeric := 0;
BEGIN
  -- 0. Who is asking
  IF auth.uid() IS NULL OR NOT EXISTS (
       SELECT 1 FROM user_roles ur
        WHERE ur.user_id = auth.uid() AND ur.company_id = p_company_id
          AND ur.is_active AND ur.role IN ('admin', 'accountant')) THEN
    RAISE EXCEPTION 'You do not have permission to post journal entries.';
  END IF;
  IF p_date IS NULL THEN
    RAISE EXCEPTION 'Date is required.';
  END IF;

  -- 1. Period validation
  PERFORM validate_posting(p_company_id, auth.uid(), p_date);

  -- 1b. Validate the lines before anything is written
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
    v_account_id := NULLIF(v_line->>'account_id', '')::integer;
    v_debit      := ROUND(COALESCE(NULLIF(v_line->>'debit', '')::numeric, 0), 2);
    v_credit     := ROUND(COALESCE(NULLIF(v_line->>'credit', '')::numeric, 0), 2);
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

-- ---------------------------------------------------------------------
-- B. Journal attachments
--    Own table (the general "attachments" table is guarded by the JWT company id, which is unreliable).
--    RLS is ON with no policy: the browser can only reach it through the functions below,
--    and every function checks that the caller really belongs to the company.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.journal_attachments (
  id               bigserial PRIMARY KEY,
  company_id       uuid        NOT NULL,
  journal_entry_id integer,
  temp_key         text,
  file_name        text        NOT NULL,
  file_url         text        NOT NULL,
  file_size        bigint,
  mime_type        text,
  uploaded_by      text,
  uploaded_by_id   uuid,
  uploaded_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS journal_attachments_entry_idx ON public.journal_attachments (company_id, journal_entry_id);
CREATE INDEX IF NOT EXISTS journal_attachments_temp_idx  ON public.journal_attachments (company_id, temp_key) WHERE temp_key IS NOT NULL;
ALTER TABLE public.journal_attachments ENABLE ROW LEVEL SECURITY;

-- helper: is the caller an active member of the company? (write = admin/accountant only)
CREATE OR REPLACE FUNCTION public.journal_attachment_access(p_company_id uuid, p_write boolean)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $$
  SELECT auth.uid() IS NOT NULL AND EXISTS (
    SELECT 1 FROM user_roles ur
     WHERE ur.user_id = auth.uid() AND ur.company_id = p_company_id AND ur.is_active
       AND (NOT p_write OR ur.role IN ('admin', 'accountant')));
$$;

-- helper: is this entry a manually posted journal (every line manual_journal)?
CREATE OR REPLACE FUNCTION public.journal_entry_is_manual(p_company_id uuid, p_entry_id integer)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $$
  SELECT EXISTS (SELECT 1 FROM journal_entries je
                  WHERE je.id = p_entry_id AND je.company_id = p_company_id AND je.deleted_at IS NULL)
     AND EXISTS (SELECT 1 FROM journal_lines jl
                  WHERE jl.entry_id = p_entry_id AND jl.company_id = p_company_id AND jl.deleted_at IS NULL)
     AND NOT EXISTS (SELECT 1 FROM journal_lines jl
                  WHERE jl.entry_id = p_entry_id AND jl.company_id = p_company_id AND jl.deleted_at IS NULL
                    AND jl.source_type IS DISTINCT FROM 'manual_journal');
$$;

CREATE OR REPLACE FUNCTION public.insert_journal_attachment(
  p_company_id uuid, p_journal_entry_id integer, p_temp_key text,
  p_file_name text, p_file_url text, p_file_size bigint, p_mime_type text DEFAULT NULL)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_row journal_attachments%ROWTYPE;
BEGIN
  IF NOT journal_attachment_access(p_company_id, true) THEN
    RAISE EXCEPTION 'You do not have permission to add attachments.';
  END IF;
  IF (p_journal_entry_id IS NULL) = (NULLIF(p_temp_key, '') IS NULL) THEN
    RAISE EXCEPTION 'Give either the journal entry or a temporary key.';
  END IF;
  IF p_journal_entry_id IS NOT NULL AND NOT journal_entry_is_manual(p_company_id, p_journal_entry_id) THEN
    RAISE EXCEPTION 'Attachments can only be added to manually posted journal entries.';
  END IF;
  IF COALESCE(btrim(p_file_name), '') = '' OR length(p_file_name) > 255 THEN
    RAISE EXCEPTION 'Invalid file name.';
  END IF;
  IF p_file_url IS NULL OR p_file_url !~* '^https://' THEN
    RAISE EXCEPTION 'Invalid file link.';
  END IF;

  INSERT INTO journal_attachments (company_id, journal_entry_id, temp_key, file_name, file_url, file_size, mime_type, uploaded_by, uploaded_by_id)
  VALUES (p_company_id, p_journal_entry_id, NULLIF(p_temp_key, ''), p_file_name, p_file_url, p_file_size, p_mime_type,
          (SELECT u.email FROM auth.users u WHERE u.id = auth.uid()), auth.uid())
  RETURNING * INTO v_row;
  RETURN to_jsonb(v_row);
END;
$function$;

CREATE OR REPLACE FUNCTION public.link_journal_attachments(p_company_id uuid, p_temp_key text, p_journal_entry_id integer)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_n integer;
BEGIN
  IF NOT journal_attachment_access(p_company_id, true) THEN
    RAISE EXCEPTION 'You do not have permission to add attachments.';
  END IF;
  IF NOT journal_entry_is_manual(p_company_id, p_journal_entry_id) THEN
    RAISE EXCEPTION 'Attachments can only be added to manually posted journal entries.';
  END IF;
  UPDATE journal_attachments
     SET journal_entry_id = p_journal_entry_id, temp_key = NULL
   WHERE company_id = p_company_id AND temp_key = p_temp_key AND NULLIF(p_temp_key, '') IS NOT NULL
     AND uploaded_by_id = auth.uid();
  GET DIAGNOSTICS v_n = ROW_COUNT;
  RETURN v_n;
END;
$function$;

CREATE OR REPLACE FUNCTION public.get_journal_attachments(p_company_id uuid, p_journal_entry_id integer)
 RETURNS SETOF journal_attachments
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT journal_attachment_access(p_company_id, false) THEN
    RAISE EXCEPTION 'You do not have permission to view attachments.';
  END IF;
  RETURN QUERY
    SELECT a.* FROM journal_attachments a
     WHERE a.company_id = p_company_id AND a.journal_entry_id = p_journal_entry_id
     ORDER BY a.uploaded_at, a.id;
END;
$function$;

-- returns the file link, so the screen can also remove the stored file
CREATE OR REPLACE FUNCTION public.delete_journal_attachment(p_company_id uuid, p_attachment_id bigint)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_row journal_attachments%ROWTYPE;
BEGIN
  IF NOT journal_attachment_access(p_company_id, true) THEN
    RAISE EXCEPTION 'You do not have permission to remove attachments.';
  END IF;
  SELECT * INTO v_row FROM journal_attachments WHERE id = p_attachment_id AND company_id = p_company_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Attachment not found.';
  END IF;
  IF v_row.journal_entry_id IS NOT NULL AND NOT journal_entry_is_manual(p_company_id, v_row.journal_entry_id) THEN
    RAISE EXCEPTION 'Attachments can only be removed from manually posted journal entries.';
  END IF;
  IF v_row.journal_entry_id IS NULL AND v_row.uploaded_by_id IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'Attachment not found.';
  END IF;
  DELETE FROM journal_attachments WHERE id = p_attachment_id AND company_id = p_company_id;
  RETURN v_row.file_url;
END;
$function$;

REVOKE ALL ON FUNCTION public.journal_attachment_access(uuid, boolean) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.journal_entry_is_manual(uuid, integer) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.insert_journal_attachment(uuid, integer, text, text, text, bigint, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.link_journal_attachments(uuid, text, integer) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_journal_attachments(uuid, integer) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.delete_journal_attachment(uuid, bigint) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.insert_journal_attachment(uuid, integer, text, text, text, bigint, text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.link_journal_attachments(uuid, text, integer) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.get_journal_attachments(uuid, integer) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.delete_journal_attachment(uuid, bigint) TO authenticated, service_role;

COMMIT;
