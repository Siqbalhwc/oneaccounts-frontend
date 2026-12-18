-- Undo of update_invoice_details.sql (removes only the new function; no data is touched)
DROP FUNCTION IF EXISTS public.update_invoice_details(uuid, integer, text, text, text, text);
SELECT count(*)::text AS remaining FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname = 'update_invoice_details';
