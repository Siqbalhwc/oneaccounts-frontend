-- Undo Stage 2. Afterwards run sales_order_stage1c.sql again (restores the Stage 1C versions of the replaced functions).
-- The two link columns and the request log are left in place on purpose (they may already hold links); they do nothing by themselves.
DROP TRIGGER IF EXISTS trg_so_direct_invoice_guard ON public.invoices;
DROP TRIGGER IF EXISTS trg_so_invoice_item_lock_del ON public.invoice_items;
DROP TRIGGER IF EXISTS trg_so_invoice_item_lock_upd ON public.invoice_items;
DROP FUNCTION IF EXISTS public.trg_so_direct_invoice_guard();
DROP FUNCTION IF EXISTS public.trg_so_invoice_item_lock();
DROP FUNCTION IF EXISTS public.create_so_invoice_transaction(uuid, integer, integer, date, date, jsonb, text, text, text, boolean, jsonb, boolean, text, text, numeric, text, uuid);
DROP FUNCTION IF EXISTS public.list_sales_orders(uuid, integer, integer);
DROP FUNCTION IF EXISTS public.so_has_live_invoices(integer);
-- list_sales_orders(uuid), get_sales_order, so_reserved_qty, so_check_stock, set_sales_order_status, update_sales_order
-- are restored by re-running sales_order_stage1.sql and then sales_order_stage1c.sql.
