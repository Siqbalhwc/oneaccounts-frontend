-- =====================================================================
-- Change History - Stage 1: speed
-- Problem found: reading the history of ONE record scanned all ~70,000 log rows (5.1 seconds).
-- Fix: two indexes. Nothing is changed or deleted. Safe to run twice.
-- =====================================================================
CREATE INDEX IF NOT EXISTS idx_dcl_record
  ON public.data_change_logs (company_id, table_name, record_id, id DESC);

CREATE INDEX IF NOT EXISTS idx_dcl_company_time
  ON public.data_change_logs (company_id, changed_at DESC);

ANALYZE public.data_change_logs;

-- Check: should now show "Index Scan using idx_dcl_record" and a time of a few milliseconds
EXPLAIN (ANALYZE, BUFFERS)
SELECT id FROM data_change_logs
WHERE company_id = '4090a028-e4de-4051-b160-52fe2615eaae'
  AND table_name = 'suppliers' AND record_id = '137'
ORDER BY id DESC LIMIT 30;
