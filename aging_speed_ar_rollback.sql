-- Back to the previous way of running (checked row by row). Calculations are the same either way.
ALTER FUNCTION public.get_ar_aging_asof(uuid, date) SECURITY INVOKER;
ALTER FUNCTION public.get_ar_aging_asof_fc(uuid, date) SECURITY INVOKER;
