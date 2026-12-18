-- =====================================================================
-- EDIT DETAILS for invoices created from a Sales Order (18 Dec 2026)
-- New function update_invoice_details: lets an ADMIN or ACCOUNTANT change only
--   - the invoice number, - the reference / PO number, - the notes.
-- It cannot touch amounts, items, customer, dates, stock quantities or balances.
-- Number change = same effect as the existing rename: invoice no, stock move reference, journal entry no + wording.
-- Number rules (same as manual numbers): max 40 characters, no control characters,
--   SI/ and PB/ are reserved for automatic numbering, must not be used by another invoice or journal entry.
-- The "Allow manual invoice number" company option is NOT required here.
-- Every change is recorded by the existing change history (trigger on invoices).
-- Stops with nothing changed if anything it needs is missing. Safe to run twice.
-- Undo: update_invoice_details_rollback.sql
-- =====================================================================
DO $pre$
DECLARE miss text := '';
BEGIN
  IF to_regprocedure('public.current_company_id()') IS NULL THEN miss := miss || ' current_company_id();'; END IF;
  IF to_regclass('public.stock_moves') IS NULL THEN miss := miss || ' stock_moves;'; END IF;
  IF to_regclass('public.journal_entries') IS NULL THEN miss := miss || ' journal_entries;'; END IF;
  IF to_regclass('public.user_roles') IS NULL THEN miss := miss || ' user_roles;'; END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='invoices' AND column_name='so_id') THEN miss := miss || ' invoices.so_id;'; END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='invoices' AND column_name='reversed_at') THEN miss := miss || ' invoices.reversed_at;'; END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='invoices' AND column_name='reference') THEN miss := miss || ' invoices.reference;'; END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='invoices' AND column_name='notes') THEN miss := miss || ' invoices.notes;'; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='authenticated') OR NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anon') THEN miss := miss || ' roles authenticated/anon;'; END IF;
  IF miss <> '' THEN RAISE EXCEPTION 'Stopped, nothing was changed. Missing:%', miss; END IF;
END $pre$;

CREATE OR REPLACE FUNCTION public.update_invoice_details(
  p_company_id uuid, p_invoice_id integer,
  p_invoice_no text DEFAULT NULL, p_reference text DEFAULT NULL, p_notes text DEFAULT NULL,
  p_user_email text DEFAULT 'system')
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $$
DECLARE
  v_inv invoices; v_role text; v_no text; v_old_no text; v_changed boolean := false;
  v_ref text; v_notes text;
BEGIN
  -- who may call: admin or accountant of this company (database tools without a login are allowed)
  IF auth.uid() IS NOT NULL THEN
    IF p_company_id IS DISTINCT FROM current_company_id() THEN RAISE EXCEPTION 'Access denied: company mismatch.'; END IF;
    SELECT lower(ur.role) INTO v_role FROM user_roles ur
     WHERE ur.user_id = auth.uid() AND ur.company_id = p_company_id AND COALESCE(ur.is_active, true) LIMIT 1;
    IF v_role IS NULL OR v_role NOT IN ('admin', 'accountant') THEN
      RAISE EXCEPTION 'Only an admin or accountant can edit invoice details.';
    END IF;
  END IF;

  SELECT * INTO v_inv FROM invoices WHERE id = p_invoice_id AND company_id = p_company_id AND deleted_at IS NULL FOR UPDATE;
  IF NOT FOUND OR v_inv.type <> 'sale' THEN RAISE EXCEPTION 'Invoice not found.'; END IF;
  IF v_inv.so_id IS NULL THEN RAISE EXCEPTION 'Details can be edited here only for invoices created from a Sales Order.'; END IF;
  IF v_inv.reversed_at IS NOT NULL THEN RAISE EXCEPTION 'This invoice was reversed and cannot be changed.'; END IF;

  v_old_no := v_inv.invoice_no;
  v_no := btrim(coalesce(p_invoice_no, ''));

  IF v_no <> '' AND v_no <> v_old_no THEN
    IF char_length(v_no) > 40 THEN RAISE EXCEPTION 'The number is too long (maximum 40 characters).'; END IF;
    IF v_no ~ '[[:cntrl:]]' THEN RAISE EXCEPTION 'The number contains characters that are not allowed.'; END IF;
    IF upper(v_no) ~ '^(SI|PB)/' THEN
      RAISE EXCEPTION 'Numbers starting with SI/ or PB/ are reserved for the automatic numbering. Please use a different number.';
    END IF;
    IF EXISTS (SELECT 1 FROM invoices WHERE company_id = p_company_id AND invoice_no = v_no)
       OR EXISTS (SELECT 1 FROM journal_entries WHERE company_id = p_company_id AND entry_no = 'JE-INV-' || v_no) THEN
      RAISE EXCEPTION 'The number "%" is already used by another invoice or bill of this company. Please type a different number.', v_no;
    END IF;

    UPDATE invoices SET invoice_no = v_no WHERE id = p_invoice_id AND company_id = p_company_id;

    UPDATE stock_moves
       SET ref = v_no,
           reason = 'Invoice ' || v_no || CASE WHEN reason LIKE '% (edited)' THEN ' (edited)' ELSE '' END
     WHERE company_id = p_company_id AND source_type = 'invoice' AND source_id = p_invoice_id AND ref = v_old_no;

    UPDATE journal_entries
       SET entry_no = 'JE-INV-' || v_no, description = replace(description, v_old_no, v_no)
     WHERE company_id = p_company_id AND entry_no = 'JE-INV-' || v_old_no;

    v_changed := true;
  END IF;

  IF p_reference IS NOT NULL THEN
    v_ref := NULLIF(btrim(p_reference), '');
    IF char_length(COALESCE(v_ref, '')) > 200 THEN RAISE EXCEPTION 'The reference is too long (maximum 200 characters).'; END IF;
    IF v_ref IS DISTINCT FROM v_inv.reference THEN
      UPDATE invoices SET reference = v_ref WHERE id = p_invoice_id AND company_id = p_company_id;
      v_changed := true;
    END IF;
  END IF;

  IF p_notes IS NOT NULL THEN
    v_notes := NULLIF(btrim(p_notes), '');
    IF char_length(COALESCE(v_notes, '')) > 2000 THEN RAISE EXCEPTION 'The notes are too long (maximum 2000 characters).'; END IF;
    IF v_notes IS DISTINCT FROM v_inv.notes THEN
      UPDATE invoices SET notes = v_notes WHERE id = p_invoice_id AND company_id = p_company_id;
      v_changed := true;
    END IF;
  END IF;

  RETURN jsonb_build_object('success', true, 'changed', v_changed,
         'invoice_no', COALESCE(NULLIF(v_no, ''), v_old_no), 'old_no', v_old_no);
END $$;

REVOKE ALL ON FUNCTION public.update_invoice_details(uuid, integer, text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_invoice_details(uuid, integer, text, text, text, text) TO authenticated;

-- CHECK (paste the result back to Claude)
SELECT p.proname::text AS function_name, p.prosecdef AS runs_as_owner,
       has_function_privilege('authenticated', p.oid, 'EXECUTE') AS browser_can_call,
       has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_can_call
FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = 'update_invoice_details';
