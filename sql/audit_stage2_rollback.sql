-- Puts the ORIGINAL log_data_changes() function back (from the backup taken by audit_stage2.sql).
-- The txid column is left in place (harmless).
DO $$
DECLARE d text;
BEGIN
  SELECT definition INTO d FROM public.audit_function_backup
  WHERE fn_name = 'log_data_changes' ORDER BY id LIMIT 1;
  IF d IS NULL THEN
    RAISE EXCEPTION 'No backup found - nothing was changed';
  END IF;
  EXECUTE d;
  RAISE NOTICE 'Original log_data_changes() restored';
END $$;
