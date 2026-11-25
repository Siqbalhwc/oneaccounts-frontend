-- =====================================================================
-- OneAccounts - BATCH B2: server-side lists for Receipts, Payments, Cash Sales
--   cash_doc_base / get_cash_doc_page / get_cash_doc_summary   (Receipts + Payments)
--   cash_sale_list_base / get_cash_sale_page / get_cash_sale_summary
-- SECURITY INVOKER (row level security applies); company = current_company_id().
-- Read-only. Safe to run twice. Rollback: DROP FUNCTION lines at the bottom.
-- =====================================================================

-- ---------------------------------------------------------------------
-- FIX for B1 (Invoices / Bills search): empty phone, code or name no longer lets a
-- non-matching document slip into the results. Same signature, safe to replace.
-- ---------------------------------------------------------------------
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
        WHERE NOT (COALESCE(i.invoice_no,'') ILIKE pat OR COALESCE(p.name,'') ILIKE pat OR COALESCE(p.code,'') ILIKE pat OR COALESCE(p.phone,'') ILIKE pat)
     );
$$;

-- ---------------------------------------------------------------------
-- Receipts (p_kind = 'receipt', party = customer) and Payments (p_kind = 'payment', party = supplier)
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.cash_doc_base(p_kind text, p_patterns text[])
RETURNS TABLE(id bigint, doc_no text, doc_date date, amount numeric, method text, status text,
              party_name text, party_phone text, party_code text)
LANGUAGE sql STABLE
SET search_path = public
AS $$
  SELECT b.id, b.doc_no, b.doc_date, b.amount, b.method, b.status, b.party_name, b.party_phone, b.party_code
    FROM (
      SELECT r.id::bigint AS id, r.receipt_no::text AS doc_no, r.date::date AS doc_date, r.amount::numeric AS amount,
             r.payment_method::text AS method, r.status::text AS status, NULL::text AS reference,
             c.name::text AS party_name, c.phone::text AS party_phone, c.code::text AS party_code
        FROM receipts r
        LEFT JOIN customers c ON c.id = r.party_id AND c.company_id = r.company_id
       WHERE p_kind = 'receipt' AND r.company_id = current_company_id()
      UNION ALL
      SELECT p.id::bigint, p.payment_no::text, p.payment_date::date, p.amount::numeric,
             p.payment_method::text, p.status::text, p.reference::text,
             s.name::text, s.phone::text, s.code::text
        FROM payments p
        LEFT JOIN suppliers s ON s.id = p.party_id AND s.company_id = p.company_id
       WHERE p_kind = 'payment' AND p.company_id = current_company_id()
    ) b
   WHERE NOT EXISTS (
     SELECT 1 FROM unnest(COALESCE(p_patterns, ARRAY[]::text[])) pat
      WHERE NOT (COALESCE(b.doc_no,'') ILIKE pat OR COALESCE(b.party_name,'') ILIKE pat
                 OR COALESCE(b.party_code,'') ILIKE pat OR COALESCE(b.party_phone,'') ILIKE pat
                 OR (p_kind = 'payment' AND COALESCE(b.reference,'') ILIKE pat))
   );
$$;

CREATE OR REPLACE FUNCTION public.get_cash_doc_page(
  p_kind text, p_patterns text[], p_sort text, p_dir text, p_limit int, p_offset int)
RETURNS jsonb
LANGUAGE sql STABLE
SET search_path = public
AS $$
  WITH prm AS (
    SELECT LEAST(GREATEST(COALESCE(p_limit, 25), 1), 200) AS lim,
           GREATEST(COALESCE(p_offset, 0), 0) AS off,
           CASE WHEN p_sort IN ('no','date','party','amount','method') THEN p_sort ELSE 'date' END AS srt,
           CASE WHEN lower(COALESCE(p_dir,'')) = 'asc' THEN 'asc' ELSE 'desc' END AS dir
  ),
  f AS (SELECT * FROM cash_doc_base(p_kind, p_patterns)),
  ranked AS (
    SELECT f.*, ROW_NUMBER() OVER (ORDER BY
        CASE WHEN prm.dir='asc'  AND prm.srt='date'   THEN f.doc_date END ASC,
        CASE WHEN prm.dir='desc' AND prm.srt='date'   THEN f.doc_date END DESC,
        CASE WHEN prm.dir='asc'  AND prm.srt='amount' THEN f.amount END ASC,
        CASE WHEN prm.dir='desc' AND prm.srt='amount' THEN f.amount END DESC,
        CASE WHEN prm.dir='asc'  AND prm.srt='no'     THEN lower(f.doc_no) END ASC,
        CASE WHEN prm.dir='desc' AND prm.srt='no'     THEN lower(f.doc_no) END DESC,
        CASE WHEN prm.dir='asc'  AND prm.srt='party'  THEN lower(COALESCE(f.party_name,'')) END ASC,
        CASE WHEN prm.dir='desc' AND prm.srt='party'  THEN lower(COALESCE(f.party_name,'')) END DESC,
        CASE WHEN prm.dir='asc'  AND prm.srt='method' THEN lower(COALESCE(f.method,'')) END ASC,
        CASE WHEN prm.dir='desc' AND prm.srt='method' THEN lower(COALESCE(f.method,'')) END DESC,
        f.id DESC) AS rn
      FROM f, prm
  ),
  pg AS (SELECT r.* FROM ranked r, prm WHERE r.rn > prm.off AND r.rn <= prm.off + prm.lim)
  SELECT jsonb_build_object(
    'total', (SELECT count(*) FROM f),
    'rows', COALESCE((
      SELECT jsonb_agg(x.j ORDER BY x.rn) FROM (
        SELECT pg.rn, to_jsonb(r) || jsonb_build_object('party_name', pg.party_name, 'party_phone', pg.party_phone,
               'party_code', pg.party_code, 'party_country_code', c.country_code) AS j
          FROM pg JOIN receipts r ON p_kind = 'receipt' AND r.id = pg.id
          LEFT JOIN customers c ON c.id = r.party_id AND c.company_id = r.company_id
        UNION ALL
        SELECT pg.rn, to_jsonb(p) || jsonb_build_object('party_name', pg.party_name, 'party_phone', pg.party_phone,
               'party_code', pg.party_code)
          FROM pg JOIN payments p ON p_kind = 'payment' AND p.id = pg.id
      ) x), '[]'::jsonb)
  );
$$;

-- Total count and the amount excluding reversed documents
CREATE OR REPLACE FUNCTION public.get_cash_doc_summary(p_kind text, p_patterns text[])
RETURNS jsonb
LANGUAGE sql STABLE
SET search_path = public
AS $$
  SELECT jsonb_build_object(
    'total', count(*),
    'sum_amount', COALESCE(SUM(amount) FILTER (WHERE COALESCE(status,'') <> 'reversed'), 0))
  FROM cash_doc_base(p_kind, p_patterns);
$$;

-- ---------------------------------------------------------------------
-- Cash sales
--   net = total - discount ; due = max(0, net - received) ; received falls back to total when empty
--   status key: returned | partial (due > 0) | paid
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.cash_sale_list_base(p_patterns text[], p_from date, p_to date)
RETURNS TABLE(id bigint, sale_no text, date date, status text, party_name text, party_phone text, party_code text,
              net numeric, due numeric, key text)
LANGUAGE sql STABLE
SET search_path = public
AS $$
  SELECT x.id, x.sale_no, x.date, x.status, x.party_name, x.party_phone, x.party_code, x.net, x.due,
         CASE WHEN x.status = 'returned' THEN 'returned' WHEN x.due > 0 THEN 'partial' ELSE 'paid' END
    FROM (
      SELECT s.id::bigint AS id, s.sale_no::text AS sale_no, s.date::date AS date, s.status::text AS status,
             c.name::text AS party_name, c.phone::text AS party_phone, c.code::text AS party_code,
             ROUND(COALESCE(s.total,0) - COALESCE(s.discount_amount,0), 2) AS net,
             GREATEST(0, ROUND(COALESCE(s.total,0) - COALESCE(s.discount_amount,0), 2)
                         - ROUND(COALESCE(s.amount_received, s.total, 0), 2)) AS due
        FROM cash_sales s
        LEFT JOIN customers c ON c.id = s.party_id AND c.company_id = s.company_id
       WHERE s.company_id = current_company_id()
         AND (p_from IS NULL OR s.date::date >= p_from)
         AND (p_to   IS NULL OR s.date::date <= p_to)
    ) x
   WHERE NOT EXISTS (
     SELECT 1 FROM unnest(COALESCE(p_patterns, ARRAY[]::text[])) pat
      WHERE NOT (COALESCE(x.sale_no,'') ILIKE pat OR COALESCE(x.party_name,'') ILIKE pat
                 OR COALESCE(x.party_phone,'') ILIKE pat OR COALESCE(x.party_code,'') ILIKE pat)
   );
$$;

CREATE OR REPLACE FUNCTION public.get_cash_sale_page(
  p_patterns text[], p_from date, p_to date, p_key text,   -- p_key: NULL / 'all' / paid / partial / returned
  p_sort text, p_dir text, p_limit int, p_offset int)       -- p_sort: sale_no | date | party | total
RETURNS jsonb
LANGUAGE sql STABLE
SET search_path = public
AS $$
  WITH prm AS (
    SELECT LEAST(GREATEST(COALESCE(p_limit, 25), 1), 200) AS lim,
           GREATEST(COALESCE(p_offset, 0), 0) AS off,
           CASE WHEN p_sort IN ('sale_no','date','party','total') THEN p_sort ELSE 'date' END AS srt,
           CASE WHEN lower(COALESCE(p_dir,'')) = 'asc' THEN 'asc' ELSE 'desc' END AS dir
  ),
  f AS (SELECT b.* FROM cash_sale_list_base(p_patterns, p_from, p_to) b
         WHERE p_key IS NULL OR p_key = 'all' OR b.key = p_key),
  ranked AS (
    SELECT f.*, ROW_NUMBER() OVER (ORDER BY
        CASE WHEN prm.dir='asc'  AND prm.srt='date'    THEN f.date END ASC,
        CASE WHEN prm.dir='desc' AND prm.srt='date'    THEN f.date END DESC,
        CASE WHEN prm.dir='asc'  AND prm.srt='total'   THEN f.net END ASC,
        CASE WHEN prm.dir='desc' AND prm.srt='total'   THEN f.net END DESC,
        CASE WHEN prm.dir='asc'  AND prm.srt='sale_no' THEN lower(f.sale_no) END ASC,
        CASE WHEN prm.dir='desc' AND prm.srt='sale_no' THEN lower(f.sale_no) END DESC,
        CASE WHEN prm.dir='asc'  AND prm.srt='party'   THEN lower(COALESCE(f.party_name,'')) END ASC,
        CASE WHEN prm.dir='desc' AND prm.srt='party'   THEN lower(COALESCE(f.party_name,'')) END DESC,
        f.id DESC) AS rn
      FROM f, prm
  ),
  pg AS (SELECT r.* FROM ranked r, prm WHERE r.rn > prm.off AND r.rn <= prm.off + prm.lim)
  SELECT jsonb_build_object(
    'total', (SELECT count(*) FROM f),
    'rows', COALESCE((SELECT jsonb_agg(to_jsonb(s) || jsonb_build_object(
                        'party_name', pg.party_name, 'party_phone', pg.party_phone, 'party_code', pg.party_code)
                      ORDER BY pg.rn)
                FROM pg JOIN cash_sales s ON s.id = pg.id), '[]'::jsonb));
$$;

CREATE OR REPLACE FUNCTION public.get_cash_sale_summary(p_patterns text[], p_from date, p_to date, p_key text)
RETURNS jsonb
LANGUAGE sql STABLE
SET search_path = public
AS $$
  WITH base AS (SELECT * FROM cash_sale_list_base(p_patterns, p_from, p_to)),
       f AS (SELECT * FROM base WHERE p_key IS NULL OR p_key = 'all' OR key = p_key)
  SELECT jsonb_build_object(
    'base_count', (SELECT count(*) FROM base),
    'paid',       (SELECT count(*) FROM base WHERE key = 'paid'),
    'partial',    (SELECT count(*) FROM base WHERE key = 'partial'),
    'returned',   (SELECT count(*) FROM base WHERE key = 'returned'),
    'total',      (SELECT count(*) FROM f),
    'active_count', (SELECT count(*) FROM f WHERE status IS DISTINCT FROM 'returned'),
    'net_amount',   (SELECT COALESCE(SUM(net),0) FROM f WHERE status IS DISTINCT FROM 'returned'),
    'total_due',    (SELECT COALESCE(SUM(due),0) FROM f WHERE status IS DISTINCT FROM 'returned'));
$$;

GRANT EXECUTE ON FUNCTION public.cash_doc_base(text,text[]) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_cash_doc_page(text,text[],text,text,int,int) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_cash_doc_summary(text,text[]) TO authenticated;
GRANT EXECUTE ON FUNCTION public.cash_sale_list_base(text[],date,date) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_cash_sale_page(text[],date,date,text,text,text,int,int) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_cash_sale_summary(text[],date,date,text) TO authenticated;

-- ROLLBACK (only if ever needed):
-- DROP FUNCTION IF EXISTS public.get_cash_sale_summary(text[],date,date,text);
-- DROP FUNCTION IF EXISTS public.get_cash_sale_page(text[],date,date,text,text,text,int,int);
-- DROP FUNCTION IF EXISTS public.cash_sale_list_base(text[],date,date);
-- DROP FUNCTION IF EXISTS public.get_cash_doc_summary(text,text[]);
-- DROP FUNCTION IF EXISTS public.get_cash_doc_page(text,text[],text,text,int,int);
-- DROP FUNCTION IF EXISTS public.cash_doc_base(text,text[]);
