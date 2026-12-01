-- Undo Sales Orders Stage 0 + 1.  Drops ONLY the objects created by sales_order_stage1.sql.
DROP TRIGGER IF EXISTS trg_sales_orders_feature_on ON public.company_features;
DROP TRIGGER IF EXISTS trg_sales_orders_audit ON public.sales_orders;
DROP TRIGGER IF EXISTS trg_sales_order_items_lines ON public.sales_order_items;
DROP FUNCTION IF EXISTS public.trg_sales_orders_feature_on();
DROP FUNCTION IF EXISTS public.get_sales_order(uuid, integer);
DROP FUNCTION IF EXISTS public.list_sales_orders(uuid);
DROP FUNCTION IF EXISTS public.delete_sales_order(uuid, integer);
DROP FUNCTION IF EXISTS public.set_sales_order_status(uuid, integer, text);
DROP FUNCTION IF EXISTS public.update_sales_order(uuid, integer, integer, date, date, jsonb, text, text, text, boolean, uuid, numeric, numeric);
DROP FUNCTION IF EXISTS public.create_sales_order(uuid, integer, date, date, jsonb, text, text, text, boolean, uuid, numeric, numeric, uuid);
DROP FUNCTION IF EXISTS public.so_check_customer_wht(uuid, integer, uuid, numeric, numeric);
DROP FUNCTION IF EXISTS public.so_save_lines(uuid, integer, jsonb);
DROP FUNCTION IF EXISTS public.set_sales_order_settings(uuid, boolean, integer);
DROP FUNCTION IF EXISTS public.get_sales_order_settings(uuid);
DROP FUNCTION IF EXISTS public.sales_orders_setup(uuid);
DROP FUNCTION IF EXISTS public.so_guard(uuid);
DROP FUNCTION IF EXISTS public.so_feature_on(uuid);
DROP FUNCTION IF EXISTS public.link_sales_order_attachments(uuid, text, integer);
DROP FUNCTION IF EXISTS public.delete_sales_order_attachment(uuid, integer);
DROP FUNCTION IF EXISTS public.get_sales_order_attachments(uuid, integer);
DROP FUNCTION IF EXISTS public.insert_sales_order_attachment(uuid, integer, text, text, text, bigint, text);
DROP TABLE IF EXISTS public.sales_order_attachments;
DROP TABLE IF EXISTS public.sales_order_items;
DROP TABLE IF EXISTS public.sales_orders;
DROP TABLE IF EXISTS public.sales_order_settings;
-- The feature row and the "Recycle Scrap" account are left in place on purpose (an account may already have postings).
