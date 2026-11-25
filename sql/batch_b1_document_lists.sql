-- =====================================================================
-- OneAccounts - BATCH B1: server-side lists for Sales Invoices and Bills
--   doc_list_base          shared filter (company, type, search words, dates)
--   get_doc_list_page      one page of rows + total count
--   get_doc_list_summary   status counts, overdue count, totals (not affected by page)
-- p_type: 'sale' (Invoices, party = customer) or 'purchase' (Bills, party = supplier)
-- SECURITY INVOKER (row level security applies); company = current_company_id().
-- Read-only. Safe to run twice.
-- Rollback: DROP FUNCTION statements at the bottom.
-- =====================================================================

CREATE OR REPLACE FUNCTION public.doc_list_base(
  p_type     text,
  p_patterns text[],
  p_from     date,
  p_to       date
)
RETURNS TABLE(id bigint, invoice_no text, date date, total numeric, status text, due_date date,
              party_name text, party_phone text, party_code text)
LANGUAGE sql STABLE
SET search_path = public
AS $$
  SELECT i.id::bigint, i.invoice_no::text, i.date::date, i.total::numeric, i.status::text, i.due_date::date,
         p.name::text, p.phone::text, p.code::text
    FROM invoices i
    LEFT JOIN LATERAL (
      SELECT c.name, c.phone, c.code FROM customers c
       WHERE p_type IN ('sale','sale_return') AND c.id = i.party_id AND c.company_id = i.company_id
      UNION ALL
      SELECT s.name, s.phone, s.code FROM suppliers s
       WHERE p_type NOT IN ('sale','sale_return') AND s.id = i.party_id AND s.company_id = i.company_id
    ) p ON true
   WHERE i.company_id = current_company_id()
     AND i.type = p_type
     AND i.deleted_at IS NULL
     AND (p_from IS NULL OR i.date::date >= p_from)
     AND (p_to   IS NULL OR i.date::date <= p_to)
     -- every typed word must appear in the number, name, code or phone (any order, anywhere)
     AND NOT EXISTS (
       SELECT 1 FROM unnest(COALESCE(p_patterns, ARRAY[]::text[])) pat
        WHERE NOT (i.invoice_no ILIKE pat OR p.name ILIKE pat OR p.code ILIKE pat OR p.phone ILIKE pat)
     );
$$;

-- One page of rows. Every column of the invoice is returned (same as select *),
-- plus party_name / party_phone / party_code, so the screen needs no second lookup.
CREATE OR REPLACE FUNCTION public.get_doc_list_page(
  p_type     text,
  p_patterns text[],
  p_from     date,
  p_to       date,
  p_status   text,     -- NULL / 'all' / '__overdue' / an exact status
  p_today    date,
  p_sort     text,     -- invoice_no | date | party | total | status
  p_dir      text,     -- asc | desc
  p_limit    int,
  p_offset   int
)
RETURNS jsonb
LANGUAGE sql STABLE
SET search_path = public
AS $$
  WITH prm AS (
    SELECT LEAST(GREATEST(COALESCE(p_limit, 25), 1), 200) AS lim,
           GREATEST(COALESCE(p_offset, 0), 0)             AS off,
           CASE WHEN p_sort IN ('invoice_no','date','party','total','status') THEN p_sort ELSE 'date' END AS srt,
           CASE WHEN lower(COALESCE(p_dir,'')) = 'asc' THEN 'asc' ELSE 'desc' END AS dir
  ),
  f AS (
    SELECT b.* FROM doc_list_base(p_type, p_patterns, p_from, p_to) b
     WHERE p_status IS NULL OR p_status = 'all'
        OR (p_status = '__overdue' AND b.due_date IS NOT NULL AND b.due_date < p_today
            AND COALESCE(b.status,'') NOT IN ('Paid','Returned'))
        OR (p_status NOT IN ('all','__overdue') AND b.status = p_status)
  ),
  ranked AS (
    SELECT f.*, ROW_NUMBER() OVER (ORDER BY
        CASE WHEN prm.dir = 'asc'  AND prm.srt = 'date'       THEN f.date END ASC,
        CASE WHEN prm.dir = 'desc' AND prm.srt = 'date'       THEN f.date END DESC,
        CASE WHEN prm.dir = 'asc'  AND prm.srt = 'total'      THEN f.total END ASC,
        CASE WHEN prm.dir = 'desc' AND prm.srt = 'total'      THEN f.total END DESC,
        CASE WHEN prm.dir = 'asc'  AND prm.srt = 'invoice_no' THEN lower(f.invoice_no) END ASC,
        CASE WHEN prm.dir = 'desc' AND prm.srt = 'invoice_no' THEN lower(f.invoice_no) END DESC,
        CASE WHEN prm.dir = 'asc'  AND prm.srt = 'party'      THEN lower(COALESCE(f.party_name,'')) END ASC,
        CASE WHEN prm.dir = 'desc' AND prm.srt = 'party'      THEN lower(COALESCE(f.party_name,'')) END DESC,
        CASE WHEN prm.dir = 'asc'  AND prm.srt = 'status'     THEN lower(COALESCE(f.status,'')) END ASC,
        CASE WHEN prm.dir = 'desc' AND prm.srt = 'status'     THEN lower(COALESCE(f.status,'')) END DESC,
        f.id DESC) AS rn
      FROM f, prm
  ),
  pg AS (
    SELECT r.* FROM ranked r, prm WHERE r.rn > prm.off AND r.rn <= prm.off + prm.lim
  )
  SELECT jsonb_build_object(
    'total', (SELECT count(*) FROM f),
    'rows',  COALESCE((SELECT jsonb_agg(to_jsonb(i) || jsonb_build_object(
                         'party_name', pg.party_name, 'party_phone', pg.party_phone, 'party_code', pg.party_code)
                       ORDER BY pg.rn)
                FROM pg JOIN invoices i ON i.id = pg.id), '[]'::jsonb)
  );
$$;

-- Counts and totals for the filter bar and summary cards.
--   base_count / status_counts / overdue_count : search + dates applied (status NOT applied)
--   total / sum_total / unpaid_*               : search + dates + status applied
CREATE OR REPLACE FUNCTION public.get_doc_list_summary(
  p_type     text,
  p_patterns text[],
  p_from     date,
  p_to       date,
  p_status   text,
  p_today    date
)
RETURNS jsonb
LANGUAGE sql STABLE
SET search_path = public
AS $$
  WITH base AS (
    SELECT b.*,
           (b.due_date IS NOT NULL AND b.due_date < p_today AND COALESCE(b.status,'') NOT IN ('Paid','Returned')) AS is_overdue
      FROM doc_list_base(p_type, p_patterns, p_from, p_to) b
  ),
  f AS (
    SELECT * FROM base
     WHERE p_status IS NULL OR p_status = 'all'
        OR (p_status = '__overdue' AND is_overdue)
        OR (p_status NOT IN ('all','__overdue') AND status = p_status)
  )
  SELECT jsonb_build_object(
    'base_count',    (SELECT count(*) FROM base),
    'status_counts', COALESCE((SELECT jsonb_object_agg(s, c)
                                 FROM (SELECT COALESCE(status,'-') AS s, count(*) AS c FROM base GROUP BY 1) x), '{}'::jsonb),
    'overdue_count', (SELECT count(*) FROM base WHERE is_overdue),
    'total',         (SELECT count(*) FROM f),
    'sum_total',     (SELECT COALESCE(SUM(total),0) FROM f),
    'unpaid_count',  (SELECT count(*) FROM f WHERE status = 'Unpaid'),
    'unpaid_amount', (SELECT COALESCE(SUM(total),0) FROM f WHERE status = 'Unpaid')
  );
$$;

GRANT EXECUTE ON FUNCTION public.doc_list_base(text,text[],date,date) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_doc_list_page(text,text[],date,date,text,date,text,text,int,int) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_doc_list_summary(text,text[],date,date,text,date) TO authenticated;

-- ROLLBACK (only if ever needed):
-- DROP FUNCTION IF EXISTS public.get_doc_list_summary(text,text[],date,date,text,date);
-- DROP FUNCTION IF EXISTS public.get_doc_list_page(text,text[],date,date,text,date,text,text,int,int);
-- DROP FUNCTION IF EXISTS public.doc_list_base(text,text[],date,date);
