-- READ ONLY. Lists sale lines whose saved cost differs from the product's current cost.
-- Run this first. It changes nothing.

-- 1) Invoice lines (JS Traders). Replace the company id for other companies.
SELECT i.invoice_no, i.date, i.status, p.code, p.name, ii.qty,
       ii.cost_snapshot            AS saved_cost,
       p.cost_price                AS current_cost,
       ROUND(ii.qty * (p.cost_price - COALESCE(ii.cost_snapshot,0)), 2) AS cogs_change_if_recosted
FROM invoice_items ii
JOIN invoices i ON i.id = ii.invoice_id
JOIN products p ON p.id = ii.product_id
WHERE i.company_id = '9fd0df3e-2f20-4cc4-ac7d-097f063f2770'
  AND i.deleted_at IS NULL
  AND i.type = 'sale'
  AND ii.product_id IS NOT NULL
  AND ABS(COALESCE(ii.cost_snapshot,0) - COALESCE(p.cost_price,0)) > 0.005
ORDER BY i.date, i.invoice_no;

-- 2) Cash sale lines (same check)
SELECT cs.sale_no, cs.date, cs.status, p.code, p.name, csi.qty,
       csi.cost_price AS saved_cost, p.cost_price AS current_cost,
       ROUND(csi.qty * (p.cost_price - COALESCE(csi.cost_price,0)), 2) AS cogs_change_if_recosted
FROM cash_sale_items csi
JOIN cash_sales cs ON cs.id = csi.cash_sale_id
JOIN products p ON p.id = csi.product_id
WHERE cs.company_id = '9fd0df3e-2f20-4cc4-ac7d-097f063f2770'
  AND csi.product_id IS NOT NULL
  AND ABS(COALESCE(csi.cost_price,0) - COALESCE(p.cost_price,0)) > 0.005
ORDER BY cs.date;
