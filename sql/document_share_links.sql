-- OneAccounts: table behind secret share links. Safe to run twice. Changes no existing data.
BEGIN;
CREATE TABLE IF NOT EXISTS public.document_share_links (
  id             bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  company_id     uuid        NOT NULL,
  doc_type       text        NOT NULL CHECK (doc_type IN ('invoice','bill','receipt','payment','cash_sale')),
  doc_id         bigint      NOT NULL,
  token_hash     text        NOT NULL UNIQUE,   -- only a scrambled copy of the code is kept
  created_by     uuid,
  created_at     timestamptz NOT NULL DEFAULT now(),
  expires_at     timestamptz NOT NULL,
  revoked_at     timestamptz,
  last_viewed_at timestamptz,
  view_count     integer     NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS document_share_links_doc_idx
  ON public.document_share_links (company_id, doc_type, doc_id);
-- Only the server may read or write it: no browser access at all
ALTER TABLE public.document_share_links ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.document_share_links FROM anon, authenticated;
GRANT ALL ON public.document_share_links TO service_role;
COMMIT;
-- Check: paste every row of this result back
SELECT 'returns function' AS item, pg_get_functiondef(p.oid) AS value
FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public' AND p.proname = 'get_cash_sale_return_summary'
UNION ALL
SELECT 'missing column', w.t || '.' || w.c
FROM (VALUES ('cash_sales','discount_amount'),('cash_sales','amount_received'),('cash_sales','status'),('cash_sales','reference'),
             ('cash_sales','notes'),('cash_sale_items','description'),('cash_sale_items','unit_price'),('cash_sale_items','product_id')) AS w(t,c)
WHERE NOT EXISTS (SELECT 1 FROM information_schema.columns i
                  WHERE i.table_schema = 'public' AND i.table_name = w.t AND i.column_name = w.c);
