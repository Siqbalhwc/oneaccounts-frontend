-- Undo Stage 3a: remove the line triggers and restore the Stage 2 header function.
-- (The new columns and the rows already written are left in place - harmless.)
DO $$
DECLARE r record; d text;
BEGIN
  FOR r IN SELECT c.relname AS tbl, t.tgname FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid
           WHERE t.tgname LIKE 'trg\_%\_lines' LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS %I ON public.%I', r.tgname, r.tbl);
  END LOOP;
  SELECT definition INTO d FROM public.audit_function_backup
   WHERE fn_name = 'log_data_changes_stage2' ORDER BY id LIMIT 1;
  IF d IS NULL THEN RAISE EXCEPTION 'No Stage 2 backup found - header function left as it is'; END IF;
  EXECUTE d;
  RAISE NOTICE 'Stage 3a undone';
END $$;
