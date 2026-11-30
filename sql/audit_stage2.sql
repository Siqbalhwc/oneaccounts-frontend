-- =====================================================================
-- Change History - Stage 2: cleaner logging at the source
--   1. Skips updates that changed nothing real (balance / stock qty / timestamps only)
--   2. Stores ONLY the changed fields on an update (insert / delete still keep the full row)
--   3. Adds txid so rows of one save can be tied together (used in Stage 3 for line history)
-- Safe to run twice. The original function is backed up first (see audit_stage2_rollback.sql).
-- =====================================================================

-- 0. Backup of the current function (only the first time)
CREATE TABLE IF NOT EXISTS public.audit_function_backup (
  id         serial PRIMARY KEY,
  saved_at   timestamptz DEFAULT now(),
  fn_name    text,
  definition text
);
INSERT INTO public.audit_function_backup (fn_name, definition)
SELECT 'log_data_changes', pg_get_functiondef(p.oid)
FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public' AND p.proname = 'log_data_changes'
  AND pg_get_functiondef(p.oid) NOT ILIKE '%txid_current%'
  AND NOT EXISTS (SELECT 1 FROM public.audit_function_backup);

-- 1. New column (old rows stay empty - the screen falls back to time grouping for them)
ALTER TABLE public.data_change_logs ADD COLUMN IF NOT EXISTS txid bigint;

-- 2. The trigger function
CREATE OR REPLACE FUNCTION public.log_data_changes()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $fn$
DECLARE
  old_data   jsonb;
  new_data   jsonb;
  d_old      jsonb := '{}'::jsonb;
  d_new      jsonb := '{}'::jsonb;
  sys_fields text[];
  k          text;
  cid        uuid;
  rid        text;
BEGIN
  IF TG_OP = 'DELETE' THEN
    cid := OLD.company_id;  rid := OLD.id::text;
    old_data := to_jsonb(OLD);  new_data := NULL;

  ELSIF TG_OP = 'INSERT' THEN
    cid := NEW.company_id;  rid := NEW.id::text;
    old_data := NULL;  new_data := to_jsonb(NEW);

  ELSE -- UPDATE: keep only what a person would call a change
    cid := NEW.company_id;  rid := NEW.id::text;

    -- fields the system keeps up to date by itself (not a user edit)
    sys_fields := ARRAY['updated_at','updated_by'] || CASE TG_TABLE_NAME
      WHEN 'customers' THEN ARRAY['balance']
      WHEN 'suppliers' THEN ARRAY['balance']
      WHEN 'accounts'  THEN ARRAY['balance']
      WHEN 'products'  THEN ARRAY['qty_on_hand']
      ELSE ARRAY[]::text[]
    END;

    old_data := to_jsonb(OLD);
    new_data := to_jsonb(NEW);

    FOR k IN SELECT jsonb_object_keys(new_data) LOOP
      IF k = ANY (sys_fields) THEN CONTINUE; END IF;
      IF COALESCE(old_data -> k, 'null'::jsonb) <> COALESCE(new_data -> k, 'null'::jsonb) THEN
        d_old := d_old || jsonb_build_object(k, old_data -> k);
        d_new := d_new || jsonb_build_object(k, new_data -> k);
      END IF;
    END LOOP;

    IF d_new = '{}'::jsonb THEN
      RETURN NULL;              -- nothing a person changed: write no log row
    END IF;
    old_data := d_old;
    new_data := d_new;
  END IF;

  INSERT INTO data_change_logs (
    table_name, record_id, action, old_values, new_values, changed_by, company_id, txid
  ) VALUES (
    TG_TABLE_NAME, rid, TG_OP, old_data, new_data, auth.uid(), cid, txid_current()
  );

  RETURN NULL;
END;
$fn$;
