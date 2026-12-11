-- Puts the return function back as it was and removes the gate pass functions. The table and saved details are kept.
GRANT EXECUTE ON FUNCTION public.create_sales_return_v2(uuid, integer, date, jsonb, text, text, uuid) TO authenticated;
DROP FUNCTION IF EXISTS public.create_sales_return_gp(uuid, integer, date, jsonb, text, text, uuid, text, text, text, text);
DROP FUNCTION IF EXISTS public.set_return_gate_pass(uuid, integer, text, text, text, text, text);
DROP FUNCTION IF EXISTS public.verify_outward_gate_pass(uuid, integer, text, text, text, text, text);
DROP FUNCTION IF EXISTS public.gp_caller_role(uuid);
