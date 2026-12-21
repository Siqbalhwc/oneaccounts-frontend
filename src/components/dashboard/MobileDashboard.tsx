"use client"

import { useEffect, useState } from "react"
import Cur from "@/components/Cur"
import { useRouter } from "next/navigation"
import { createBrowserClient } from "@supabase/ssr"
import { useCompany } from "@/contexts/CompanyContext"
import { useTheme } from "@/contexts/ThemeContext"
import { fmtCompact, fmtMoney } from "@/lib/money"
import CurrencyTag from "@/components/CurrencyTag"

// Plain compact figure (1.2M / 12.3K). Cards show a small PKR tag; sentences add "PKR " themselves.
function formatPKR(v: number): string {
  return fmtCompact(Math.abs(v))
}

interface MonthlyProfit {
  month: string
  profit: number
}

export default function MobileDashboard({
  role,
  businessType,
}: {
  role: string
  businessType: string
}) {
  const router = useRouter()
  const { companyId } = useCompany()
  const { theme } = useTheme()
  const isDark = theme === "dark"

  const supabase = createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
  )

  const [greeting, setGreeting] = useState("")
  const [userName, setUserName] = useState("")
  const [loading, setLoading] = useState(true)
  const [period, setPeriod] = useState<"this_month" | "all">("this_month") // MONTH-DEFAULT
  const [revenueTotal, setRevenueTotal] = useState(0)
  const [expenseTotal, setExpenseTotal] = useState(0)
  const [cashBalance, setCashBalance] = useState(0)
  const [totalReceivables, setTotalReceivables] = useState(0)
  const [totalPayables, setTotalPayables] = useState(0)
  const [monthlyProfit, setMonthlyProfit] = useState<MonthlyProfit[]>([])

  // ── Greeting & User name ──
  useEffect(() => {
    const h = new Date().getHours()
    setGreeting(h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening")

    supabase.auth.getUser().then(({ data: { user } }) => {
      if (user) {
        setUserName(
          (user.user_metadata as any)?.full_name ||
            (user.user_metadata as any)?.name ||
            user.email?.split("@")[0] ||
            "User"
        )
      }
    })
  }, [])

  // ── Dashboard metrics ──
  useEffect(() => {
    if (!companyId) return
    let cancelled = false
    const fetchData = async () => {
      setLoading(true)
      try {
        const now = new Date()
        const pad = (n: number) => String(n).padStart(2, "0")
        const ym = `${now.getFullYear()}-${pad(now.getMonth() + 1)}`
        const lastDay = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate()
        const all = supabase.rpc("get_dashboard_metrics", { p_company_id: companyId })
        const chosen = period === "all"
          ? all
          : supabase.rpc("get_dashboard_metrics", {
              p_company_id: companyId,
              p_date_from: `${ym}-01`,
              p_date_to: `${ym}-${pad(lastDay)}`,
            })
        // The profit graph always shows recent months, so it uses the unfiltered figures
        const [main, trend] = period === "all"
          ? await all.then((x: any) => [x, x])
          : await Promise.all([chosen, all])
        if (cancelled) return

        if (!main.error && main.data) {
          setRevenueTotal(main.data.revenueTotal || 0)
          setExpenseTotal(main.data.expenseTotal || 0)
          setCashBalance(main.data.cashBalance || 0)
          setTotalReceivables(main.data.totalReceivables || 0)
          setTotalPayables(main.data.totalPayables || 0)
        }
        if (!trend.error && trend.data) setMonthlyProfit(trend.data.monthlyProfit || [])
      } catch (err) {
        console.error("Mobile dashboard fetch error:", err)
      } finally {
        if (!cancelled) setLoading(false)
      }
    }
    fetchData()
    return () => { cancelled = true }
  }, [companyId, period])

  const grossProfit = revenueTotal - expenseTotal

  // ── NEW: Get only the last 6 months for mobile ──
  const last6Months = monthlyProfit.slice(-6)
  const maxProfit = Math.max(...last6Months.map((m) => Math.abs(m.profit)), 1)

  if (loading) {
    return (
      <div
        style={{
          padding: 24,
          textAlign: "center",
          color: "var(--text-muted)",
          background: "var(--bg)",
          minHeight: "100vh",
        }}
      >
        Loading dashboard…
      </div>
    )
  }

  return (
    <div
      style={{
        background: "var(--bg)",
        minHeight: "100vh",
        padding: "16px",
        paddingBottom: "80px",
        fontFamily: "'Inter', sans-serif",
        color: "var(--text)",
      }}
    >
      {/* ── Header ── */}
      <div style={{ marginBottom: 16 }}>
        <div style={{ fontSize: "1.2rem", fontWeight: 700, color: "var(--text)" }}>
          {greeting}, {userName}
        </div>
        <div style={{ fontSize: "0.78rem", color: "var(--text-muted)" }}>
          {businessType === "trading" ? "Trading Dashboard" : "Service Dashboard"}
        </div>
        <select
          aria-label="Dashboard period"
          value={period}
          onChange={(e) => setPeriod(e.target.value as "this_month" | "all")}
          style={{
            marginTop: 8, minHeight: 40, padding: "6px 10px", fontSize: 16, fontFamily: "inherit",
            background: "var(--card)", color: "var(--text)", border: "1px solid var(--border)", borderRadius: 8,
          }}
        >
          <option value="this_month">This Month</option>
          <option value="all">All Time</option>
        </select>
      </div>

      {/* ── KPI Summary Cards ── */}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "1fr 1fr",
          gap: "10px",
          marginBottom: 16,
        }}
      >
        {[
          { label: "Revenue", value: formatPKR(revenueTotal), color: "var(--success)" },
          { label: "Expenses", value: formatPKR(expenseTotal), color: "var(--danger)" },
          {
            label: "Gross Profit",
            value: formatPKR(grossProfit),
            color: grossProfit >= 0 ? "var(--success)" : "var(--danger)",
          },
          { label: "Cash & Bank", value: formatPKR(cashBalance), color: "#A78BFA" },
          { label: "Receivables", value: formatPKR(totalReceivables), color: "#F97316" },
          { label: "Payables", value: formatPKR(totalPayables), color: "var(--danger)" },
        ].map((kpi) => (
          <div
            key={kpi.label}
            style={{
              background: "var(--card)",
              border: "1px solid var(--border)",
              borderRadius: 10,
              padding: "12px 10px",
            }}
          >
            <div
              style={{
                fontSize: "0.6rem",
                fontWeight: 700,
                textTransform: "uppercase",
                letterSpacing: "0.06em",
                color: "var(--text-muted)",
                marginBottom: 2,
              }}
            >
              {kpi.label}
            </div>
            <div style={{ fontSize: "1.1rem", fontWeight: 800, color: kpi.color, whiteSpace: "nowrap" }}>
              <CurrencyTag size={9} />{kpi.value}
            </div>
          </div>
        ))}
      </div>

      {/* ── Quick actions (now 9 items) ── */}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "1fr 1fr 1fr",
          gap: "10px",
          marginBottom: 20,
        }}
      >
        {[
          { label: "New Invoice", icon: "➕", href: "/dashboard/invoices/new" },
          { label: "New Bill", icon: "📦", href: "/dashboard/bills/new" },
          { label: "Receive Payment", icon: "💰", href: "/dashboard/receipts/new" },
          { label: "Record Payment", icon: "💳", href: "/dashboard/payments/new" },
          { label: "Add Customer", icon: "👤", href: "/dashboard/customers/new" },
          { label: "Add Supplier", icon: "🚚", href: "/dashboard/suppliers/new" },
          { label: "Cash Sales", icon: "💵", href: "/dashboard/cash-sales/new" },
          { label: "Cash Purchase", icon: "🛒", href: "/dashboard/cash-purchases/new" },
          { label: "Add Product", icon: "📦", href: "/dashboard/products/new" },
        ].map((action) => (
          <div
            key={action.label}
            style={{
              background: "var(--card)",
              border: "1px solid var(--border)",
              borderRadius: 10,
              padding: "10px 6px",
              textAlign: "center",
              cursor: "pointer",
            }}
            onClick={() => router.push(action.href)}
          >
            <div style={{ fontSize: "1.1rem", marginBottom: 2 }}>{action.icon}</div>
            <div
              style={{
                fontSize: "0.62rem",
                fontWeight: 600,
                color: "var(--text)",
                lineHeight: 1.2,
              }}
            >
              {action.label}
            </div>
          </div>
        ))}
      </div>

      {/* ── Monthly Profit Trend Graph (Last 6 Months) ── */}
      {last6Months.length > 0 ? (
        <div
          style={{
            background: "var(--card)",
            border: "1px solid var(--border)",
            borderRadius: 12,
            padding: "16px 12px",
            marginBottom: 16,
          }}
        >
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              marginBottom: 12,
            }}
          >
            <span style={{ fontWeight: 700, fontSize: "0.9rem", color: "var(--text)" }}>
              📊 Monthly Profit (Last 6 Months)
            </span>
            <span style={{ fontSize: "0.6rem", color: "var(--text-muted)" }}>
              {last6Months.length} months
            </span>
          </div>

          <div style={{ overflowX: "auto", paddingBottom: 4 }}>
            <div
              style={{
                display: "flex",
                alignItems: "flex-end",
                gap: "10px",
                height: "140px",
                padding: "0 4px",
                minWidth: `${Math.max(last6Months.length * 50, 280)}px`,
              }}
            >
              {last6Months.map((m, i) => {
                const barHeight = maxProfit > 0 ? (Math.abs(m.profit) / maxProfit) * 110 + 6 : 6
                const isNegative = m.profit < 0

                return (
                  <div
                    key={i}
                    style={{
                      flex: 1,
                      display: "flex",
                      flexDirection: "column",
                      alignItems: "center",
                      gap: "4px",
                      minWidth: "36px",
                    }}
                  >
                    <div
                      style={{
                        fontSize: "0.55rem",
                        fontWeight: 700,
                        color: isNegative ? "var(--danger)" : "var(--success)",
                        whiteSpace: "nowrap",
                      }}
                    >
                      {formatPKR(m.profit)}
                    </div>
                    <div
                      style={{
                        width: "100%",
                        height: `${barHeight}px`,
                        background: isNegative
                          ? "linear-gradient(180deg, #EF4444, #F87171)"
                          : "linear-gradient(180deg, #6366f1, #818cf8)",
                        borderRadius: "4px 4px 0 0",
                        minHeight: "4px",
                      }}
                    />
                    <div
                      style={{
                        fontSize: "0.55rem",
                        fontWeight: 600,
                        color: "var(--text-muted)",
                        textTransform: "uppercase",
                      }}
                    >
                      {m.month}
                    </div>
                  </div>
                )
              })}
            </div>
          </div>

          {/* ── Summary Stats ── */}
          {last6Months.length > 0 && (
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                marginTop: 10,
                paddingTop: 8,
                borderTop: "1px solid var(--border)",
                fontSize: "0.6rem",
                fontWeight: 600,
                color: "var(--text-muted)",
                flexWrap: "wrap",
                gap: "4px",
              }}
            >
              <span>
                📈 Best:{" "}
                <strong style={{ color: "var(--text)" }}>
                  {
                    last6Months.reduce((a, b) => (a.profit > b.profit ? a : b))
                      .month
                  }
                </strong>
              </span>
              <span>
                📉 Worst:{" "}
                <strong style={{ color: "var(--text)" }}>
                  {
                    last6Months.reduce((a, b) => (a.profit < b.profit ? a : b))
                      .month
                  }
                </strong>
              </span>
              <span>
                📊 Avg:{" "}
                <strong style={{ color: "var(--text)" }}>
                  <Cur /> {formatPKR(
                    last6Months.reduce((s, m) => s + m.profit, 0) /
                      last6Months.length
                  )}
                </strong>
              </span>
            </div>
          )}
        </div>
      ) : (
        <div
          style={{
            background: "var(--card)",
            border: "1px solid var(--border)",
            borderRadius: 12,
            padding: "24px 12px",
            textAlign: "center",
            color: "var(--text-muted)",
            fontSize: "0.75rem",
            marginBottom: 16,
          }}
        >
          No profit data available yet.
          <br />
          <span style={{ fontSize: "0.6rem" }}>
            Create your first invoice to see your profit trend.
          </span>
        </div>
      )}

      {/* ── Bottom Note ── */}
      <div
        style={{
          fontSize: "0.6rem",
          color: "var(--text-muted)",
          textAlign: "center",
          paddingTop: 12,
          borderTop: "1px solid var(--border)",
        }}
      >
        OneAccounts · {businessType === "trading" ? "Trading" : "Service"} Dashboard
      </div>
    </div>
  )
}