-- Undo of delivery C2: puts the saved function versions back.
BEGIN;
DO $do$
DECLARE r record;
BEGIN
  FOR r IN SELECT definition FROM public.fn_backup_c2 LOOP EXECUTE r.definition; END LOOP;
END $do$;
COMMIT;
