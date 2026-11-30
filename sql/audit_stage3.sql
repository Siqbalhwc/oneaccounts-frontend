-- =====================================================================
-- Change History - Stage 3a: line-by-line history
--   * Logs every line of invoices/bills/returns, cash sales, cash purchases, purchase orders
--   * Ties each line to its document (parent_table / parent_id) and to the save (txid)
--   * Hides invoice bookkeeping fields (paid, profit, journal_posted ...) from the header history
-- Safe to run twice. Run audit_stage3_rollback.sql to undo.
-- =====================================================================

-- 0. Backup of the Stage 2 function (only the first time)
INSERT INTO public.audit_function_backup (fn_name, definition)
SELECT 'log_data_changes_stage2', pg_get_functiondef(p.oid)
FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public' AND p.proname = 'log_data_changes'
  AND pg_get_functiondef(p.oid) ILIKE '%txid_current%'
  AND pg_get_functiondef(p.oid) NOT ILIKE '%stage3%'
  AND NOT EXISTS (SELECT 1 FROM public.audit_function_backup WHERE fn_name = 'log_data_changes_stage2');

-- 1. New columns + index
ALTER TABLE public.data_change_logs ADD COLUMN IF NOT EXISTS parent_table text;
ALTER TABLE public.data_change_logs ADD COLUMN IF NOT EXISTS parent_id    text;
CREATE INDEX IF NOT EXISTS idx_dcl_parent
  ON public.data_change_logs (company_id, parent_table, parent_id, id DESC);

-- 2. Header trigger function: same as Stage 2 + invoice bookkeeping fields are ignored  -- stage3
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

  ELSE
    cid := NEW.company_id;  rid := NEW.id::text;

    sys_fields := ARRAY['updated_at','updated_by'] || CASE TG_TABLE_NAME
      WHEN 'customers' THEN ARRAY['balance']
      WHEN 'suppliers' THEN ARRAY['balance']
      WHEN 'accounts'  THEN ARRAY['balance']
      WHEN 'products'  THEN ARRAY['qty_on_hand']
      WHEN 'invoices'  THEN ARRAY['paid','paid_fc','amount_applied','journal_posted','profit','net_profit','cost_of_goods','expenses']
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
      RETURN NULL;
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

-- 3. Line trigger function. Arguments: parent table name, parent column name
CREATE OR REPLACE FUNCTION public.log_line_changes()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $fn$
DECLARE
  parent_tbl text := TG_ARGV[0];
  parent_col text := TG_ARGV[1];
  o jsonb;
  n jsonb;
  d  jsonb;
  pid text;
  cid uuid;
  rid text;
BEGIN
  IF TG_OP = 'DELETE' THEN
    o := to_jsonb(OLD); n := NULL; d := o;
  ELSIF TG_OP = 'INSERT' THEN
    o := NULL; n := to_jsonb(NEW); d := n;
  ELSE
    o := to_jsonb(OLD); n := to_jsonb(NEW); d := n;
    IF o = n THEN RETURN NULL; END IF;
  END IF;

  rid := d ->> 'id';
  pid := d ->> parent_col;
  cid := NULLIF(d ->> 'company_id', '')::uuid;
  IF cid IS NULL AND pid IS NOT NULL THEN   -- some line tables carry no company_id: take it from the document
    EXECUTE format('SELECT company_id FROM public.%I WHERE id::text = $1', parent_tbl) INTO cid USING pid;
  END IF;
  IF cid IS NULL THEN RETURN NULL; END IF;

  INSERT INTO data_change_logs (
    table_name, record_id, action, old_values, new_values, changed_by, company_id, txid, parent_table, parent_id
  ) VALUES (
    TG_TABLE_NAME, rid, TG_OP, o, n, auth.uid(), cid, txid_current(), parent_tbl, pid
  );
  RETURN NULL;
END;
$fn$;

-- 4. Attach to the line tables that exist
DO $$
DECLARE
  r record;
  attached text := '';
BEGIN
  FOR r IN SELECT * FROM (VALUES
      ('invoice_items',        'invoices',        'invoice_id'),
      ('cash_sale_items',      'cash_sales',      'cash_sale_id'),
      ('cash_purchase_items',  'cash_purchases',  'cash_purchase_id'),
      ('purchase_order_items', 'purchase_orders', 'po_id')
    ) AS t(line_tbl, parent_tbl, parent_col)
  LOOP
    IF EXISTS (SELECT 1 FROM information_schema.columns
               WHERE table_schema='public' AND table_name = r.line_tbl AND column_name = r.parent_col)
       AND EXISTS (SELECT 1 FROM information_schema.tables
               WHERE table_schema='public' AND table_name = r.parent_tbl) THEN
      EXECUTE format('DROP TRIGGER IF EXISTS trg_%s_lines ON public.%I', r.line_tbl, r.line_tbl);
      EXECUTE format('CREATE TRIGGER trg_%s_lines AFTER INSERT OR UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.log_line_changes(%L, %L)',
                     r.line_tbl, r.line_tbl, r.parent_tbl, r.parent_col);
      attached := attached || r.line_tbl || ' ';
    ELSE
      RAISE WARNING 'SKIPPED % (table or column % not found)', r.line_tbl, r.parent_col;
    END IF;
  END LOOP;
  RAISE NOTICE 'Line history attached to: %', attached;
END $$;

-- Check: should list 4 triggers
SELECT c.relname AS line_table, t.tgname
FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid
WHERE t.tgname LIKE 'trg\_%\_lines' ORDER BY 1;
