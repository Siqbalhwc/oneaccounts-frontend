-- Undo Stage 3. The new columns/tables are left in place (they hold return history); they do nothing by themselves.
DROP TRIGGER IF EXISTS trg_so_returned_invoice_lock_del ON public.invoice_items;
DROP TRIGGER IF EXISTS trg_so_returned_invoice_lock_upd ON public.invoice_items;
DROP FUNCTION IF EXISTS public.trg_so_returned_invoice_lock();
DROP FUNCTION IF EXISTS public.link_sales_return_attachments(uuid, text, integer);
DROP FUNCTION IF EXISTS public.delete_sales_return_attachment(uuid, integer);
DROP FUNCTION IF EXISTS public.get_sales_return_attachments(uuid, integer);
DROP FUNCTION IF EXISTS public.insert_sales_return_attachment(uuid, integer, text, text, text, bigint, text);
DROP FUNCTION IF EXISTS public.create_sales_return_v2(uuid, integer, date, jsonb, text, text, uuid);
DROP FUNCTION IF EXISTS public.search_returnable_invoices(uuid, text);
DROP FUNCTION IF EXISTS public.get_sales_return_context(uuid, integer);
DROP FUNCTION IF EXISTS public.sr_invoice_has_automation(uuid, integer);
DROP FUNCTION IF EXISTS public.sr_returned_amounts(integer);
DROP FUNCTION IF EXISTS public.sr_returned_qty(integer);
