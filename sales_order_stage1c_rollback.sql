-- Undo Stage 1C: removes the reservation check. Then run sales_order_stage1.sql again
-- (it restores the original Stage 1 versions of the four replaced functions).
DROP TRIGGER IF EXISTS trg_zz_so_reservation_guard ON public.stock_moves;
DROP FUNCTION IF EXISTS public.trg_so_reservation_guard();
DROP FUNCTION IF EXISTS public.get_sales_order_availability(uuid, integer[], integer);
DROP FUNCTION IF EXISTS public.so_check_stock(uuid, integer);
DROP FUNCTION IF EXISTS public.so_reserved_qty(uuid, integer, integer);
