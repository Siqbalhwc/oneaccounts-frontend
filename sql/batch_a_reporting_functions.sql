-- =====================================================================
-- OneAccounts - BATCH A: reporting aggregation moved into the database
--   A1  get_pl_analysis            (P&L Analysis report)
--   A2  get_pl_compare_by_project  (P&L compare by project)
--   A3  get_product_stock_summary  (Products list inflow / outflow)
--   A4  get_stock_value            (Products page stock value KPI)
-- All functions are SECURITY INVOKER (row level security still applies) and
-- take the company from current_company_id(). Read-only. Safe to run twice.
-- Rollback: DROP FUNCTION for each function at the bottom of this file.
-- =====================================================================

-- ---------------------------------------------------------------------
-- A1 helper: every sales line (income + cost) in one shape
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.pl_analysis_lines(
  p_company   uuid,
  p_start     date,
  p_end       date,
  p_products  bigint[],
  p_customers bigint[]
)
RETURNS TABLE(d date, product_id bigint, customer_id bigint, income numeric, cogs numeric)
LANGUAGE sql STABLE
SET search_path = public
AS $$
  -- 1) Sales invoices (+) and sales returns (-)
  SELECT i.date::date,
         ii.product_id::bigint,
         i.party_id::bigint,
         (CASE WHEN i.type = 'sale_return' THEN -1 ELSE 1 END) * COALESCE(ii.qty,0) * COALESCE(ii.unit_price,0),
         (CASE WHEN i.type = 'sale_return' THEN -1 ELSE 1 END) * COALESCE(ii.qty,0) * COALESCE(ii.cost_snapshot,0)
    FROM invoice_items ii
    JOIN invoices i ON i.id = ii.invoice_id
   WHERE ii.company_id = p_company
     AND i.type IN ('sale','sale_return')
     AND i.deleted_at IS NULL
     AND i.date::date BETWEEN p_start AND p_end
     AND (p_products  IS NULL OR ii.product_id = ANY(p_products))
     AND (p_customers IS NULL OR i.party_id    = ANY(p_customers))
  UNION ALL
  -- 2) Cash sales, dated at the sale date
  SELECT cs.date::date,
         csi.product_id::bigint,
         cs.party_id::bigint,
         COALESCE(csi.qty,0) * COALESCE(csi.unit_price,0),
         COALESCE(csi.qty,0) * COALESCE(csi.cost_price,0)
    FROM cash_sale_items csi
    JOIN cash_sales cs ON cs.id = csi.cash_sale_id
   WHERE csi.company_id = p_company
     AND cs.date::date BETWEEN p_start AND p_end
     AND (p_products  IS NULL OR csi.product_id = ANY(p_products))
     AND (p_customers IS NULL OR cs.party_id    = ANY(p_customers))
  UNION ALL
  -- 3) Cash sales fully returned (old style), negative, dated at returned_at
  SELECT cs.returned_at::date,
         csi.product_id::bigint,
         cs.party_id::bigint,
         -1 * COALESCE(csi.qty,0) * COALESCE(csi.unit_price,0),
         -1 * COALESCE(csi.qty,0) * COALESCE(csi.cost_price,0)
    FROM cash_sale_items csi
    JOIN cash_sales cs ON cs.id = csi.cash_sale_id
   WHERE csi.company_id = p_company
     AND cs.status = 'returned'
     AND cs.returned_at::date BETWEEN p_start AND p_end
     AND (p_products  IS NULL OR csi.product_id = ANY(p_products))
     AND (p_customers IS NULL OR cs.party_id    = ANY(p_customers))
  UNION ALL
  -- 4) Cash sale item returns (full or partial), negative, dated at return date
  SELECT r.return_date::date,
         cri.product_id::bigint,
         cs.party_id::bigint,
         -1 * COALESCE(cri.qty,0) * COALESCE(cri.unit_price,0),
         -1 * COALESCE(cri.qty,0) * COALESCE(cri.cost_price,0)
    FROM cash_sale_return_items cri
    JOIN cash_sale_returns r ON r.id = cri.return_id
    JOIN cash_sales cs       ON cs.id = r.cash_sale_id
   WHERE cri.company_id = p_company
     AND r.company_id   = p_company
     AND r.status = 'posted'
     AND r.return_date::date BETWEEN p_start AND p_end
     AND (p_products  IS NULL OR cri.product_id = ANY(p_products))
     AND (p_customers IS NULL OR cs.party_id    = ANY(p_customers));
$$;

-- ---------------------------------------------------------------------
-- A1: P&L Analysis
--   p_group_by: 'day' | 'product' | 'customer'
--   Discounts: cash sale discounts are posted to the discount account chosen on
--   the cash sale. They are shown as their own line and removed from the
--   "Administrative & Selling Expenses" line, so Net Profit is unchanged.
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_pl_analysis(
  p_start        date,
  p_end          date,
  p_group_by     text    DEFAULT 'day',
  p_product_ids  bigint[] DEFAULT NULL,
  p_customer_ids bigint[] DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql STABLE
SET search_path = public
AS $$
DECLARE
  v_company  uuid := current_company_id();
  v_prod     bigint[] := NULLIF(p_product_ids,  '{}');
  v_cust     bigint[] := NULLIF(p_customer_ids, '{}');
  v_filtered boolean  := (NULLIF(p_product_ids,'{}') IS NOT NULL OR NULLIF(p_customer_ids,'{}') IS NOT NULL);
  v_days     jsonb := '[]'::jsonb;
  v_groups   jsonb := '[]'::jsonb;
  v_exp_day  jsonb := '[]'::jsonb;
  v_disc_day jsonb := '[]'::jsonb;
  v_exp_tot  numeric := 0;
  v_disc_tot numeric := 0;
BEGIN
  IF v_company IS NULL THEN RAISE EXCEPTION 'No active company for this user'; END IF;
  IF p_start IS NULL OR p_end IS NULL THEN RAISE EXCEPTION 'Missing start or end date'; END IF;
  IF p_group_by NOT IN ('day','product','customer') THEN
    RAISE EXCEPTION 'Invalid group_by - must be day, product or customer';
  END IF;

  IF p_group_by = 'day' THEN
    SELECT COALESCE(jsonb_agg(jsonb_build_object('d', d, 'income', ROUND(income,2), 'cogs', ROUND(cogs,2)) ORDER BY d), '[]'::jsonb)
      INTO v_days
      FROM (SELECT d, SUM(income) AS income, SUM(cogs) AS cogs
              FROM pl_analysis_lines(v_company, p_start, p_end, v_prod, v_cust)
             GROUP BY d) x;

  ELSIF p_group_by = 'product' THEN
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
              'id', g.k, 'name', COALESCE(p.name, CASE WHEN g.k IS NULL THEN NULL ELSE '#' || g.k END),
              'income', ROUND(g.income,2), 'cogs', ROUND(g.cogs,2))), '[]'::jsonb)
      INTO v_groups
      FROM (SELECT product_id AS k, SUM(income) AS income, SUM(cogs) AS cogs
              FROM pl_analysis_lines(v_company, p_start, p_end, v_prod, v_cust)
             GROUP BY product_id) g
      LEFT JOIN products p ON p.id = g.k AND p.company_id = v_company;

  ELSE
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
              'id', g.k, 'name', COALESCE(c.name, CASE WHEN g.k IS NULL THEN NULL ELSE '#' || g.k END),
              'income', ROUND(g.income,2), 'cogs', ROUND(g.cogs,2))), '[]'::jsonb)
      INTO v_groups
      FROM (SELECT customer_id AS k, SUM(income) AS income, SUM(cogs) AS cogs
              FROM pl_analysis_lines(v_company, p_start, p_end, v_prod, v_cust)
             GROUP BY customer_id) g
      LEFT JOIN customers c ON c.id = g.k AND c.company_id = v_company;
  END IF;

  -- Expenses and cash sale discounts: only meaningful when unfiltered
  IF NOT v_filtered THEN
    WITH disc_accts AS (
      SELECT DISTINCT discount_account_id AS id
        FROM cash_sales
       WHERE company_id = v_company AND discount_account_id IS NOT NULL
    ),
    jl AS (
      SELECT je.date::date AS d,
             (l.debit - l.credit) AS net,
             (l.account_id IN (SELECT id FROM disc_accts) AND l.source_type LIKE 'cash_sale%') AS is_disc,
             (a.type = 'Expense' AND a.code <> '5000') AS is_exp
        FROM journal_lines l
        JOIN journal_entries je ON je.id = l.entry_id
        JOIN accounts a         ON a.id  = l.account_id
       WHERE l.company_id = v_company
         AND je.deleted_at IS NULL
         AND je.date::date BETWEEN p_start AND p_end
         AND ((a.type = 'Expense' AND a.code <> '5000')
              OR l.account_id IN (SELECT id FROM disc_accts))
    ),
    e AS (SELECT d, SUM(net) AS amt FROM jl WHERE is_exp AND NOT is_disc GROUP BY d),
    dd AS (SELECT d, SUM(net) AS amt FROM jl WHERE is_disc GROUP BY d)
    SELECT COALESCE((SELECT jsonb_agg(jsonb_build_object('d', d, 'amount', amt) ORDER BY d) FROM e), '[]'::jsonb),
           COALESCE((SELECT jsonb_agg(jsonb_build_object('d', d, 'amount', amt) ORDER BY d) FROM dd), '[]'::jsonb),
           COALESCE((SELECT SUM(amt) FROM e), 0),
           COALESCE((SELECT SUM(amt) FROM dd), 0)
      INTO v_exp_day, v_disc_day, v_exp_tot, v_disc_tot;
  END IF;

  RETURN jsonb_build_object(
    'filtered', v_filtered,
    'group_by', p_group_by,
    'days', v_days,
    'groups', v_groups,
    'expenses_by_day', v_exp_day,
    'discounts_by_day', v_disc_day,
    'total_expense', ROUND(v_exp_tot, 2),
    'total_discount', ROUND(v_disc_tot, 2)
  );
END;
$$;

-- ---------------------------------------------------------------------
-- A2: P&L compare by project  (net = credit - debit per account and project)
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_pl_compare_by_project(p_start date, p_end date)
RETURNS TABLE(account_id bigint, project_id bigint, net numeric)
LANGUAGE sql STABLE
SET search_path = public
AS $$
  SELECT l.account_id::bigint, l.project_id::bigint, SUM(COALESCE(l.credit,0) - COALESCE(l.debit,0))
    FROM journal_lines l
    JOIN journal_entries je ON je.id = l.entry_id
    JOIN accounts a         ON a.id  = l.account_id
   WHERE l.company_id = current_company_id()
     AND a.company_id = current_company_id()
     AND a.type IN ('Revenue','Expense')
     AND je.deleted_at IS NULL
     AND je.date::date BETWEEN p_start AND p_end
   GROUP BY l.account_id, l.project_id;
$$;

-- ---------------------------------------------------------------------
-- A3: inflow / outflow per product (same rule as the page: qty > 0 inflow, else outflow)
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_product_stock_summary(p_product_ids bigint[])
RETURNS TABLE(product_id bigint, inflow numeric, outflow numeric)
LANGUAGE sql STABLE
SET search_path = public
AS $$
  SELECT m.product_id::bigint,
         COALESCE(SUM(CASE WHEN COALESCE(m.qty,0) > 0 THEN m.qty ELSE 0 END), 0),
         COALESCE(SUM(CASE WHEN COALESCE(m.qty,0) > 0 THEN 0 ELSE ABS(COALESCE(m.qty,0)) END), 0)
    FROM stock_moves m
   WHERE m.company_id = current_company_id()
     AND m.product_id = ANY(p_product_ids)
   GROUP BY m.product_id;
$$;

-- ---------------------------------------------------------------------
-- A4: total stock value = SUM((opening_qty + all moves) * cost_price) of live products
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_stock_value()
RETURNS numeric
LANGUAGE sql STABLE
SET search_path = public
AS $$
  SELECT COALESCE(SUM((COALESCE(p.opening_qty,0) + COALESCE(s.q,0)) * COALESCE(p.cost_price,0)), 0)
    FROM products p
    LEFT JOIN (SELECT product_id, SUM(qty) AS q
                 FROM stock_moves
                WHERE company_id = current_company_id()
                GROUP BY product_id) s ON s.product_id = p.id
   WHERE p.company_id = current_company_id()
     AND p.deleted_at IS NULL;
$$;

GRANT EXECUTE ON FUNCTION public.pl_analysis_lines(uuid,date,date,bigint[],bigint[]) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_pl_analysis(date,date,text,bigint[],bigint[])   TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_pl_compare_by_project(date,date)                TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_product_stock_summary(bigint[])                 TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_stock_value()                                   TO authenticated;

-- ROLLBACK (only if ever needed):
-- DROP FUNCTION IF EXISTS public.get_stock_value();
-- DROP FUNCTION IF EXISTS public.get_product_stock_summary(bigint[]);
-- DROP FUNCTION IF EXISTS public.get_pl_compare_by_project(date,date);
-- DROP FUNCTION IF EXISTS public.get_pl_analysis(date,date,text,bigint[],bigint[]);
-- DROP FUNCTION IF EXISTS public.pl_analysis_lines(uuid,date,date,bigint[],bigint[]);
