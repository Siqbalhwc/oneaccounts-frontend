"use client"

import { useRouter } from "next/navigation"
import { Scale, TrendingUp, BarChart3, BookOpen, Users, Truck, Calendar, FileText, ClipboardList, LineChart, Activity, UserCheck } from "lucide-react"
import { usePlan } from "@/contexts/PlanContext"

export default function ReportsPage() {
  const router = useRouter()
  const { hasFeature } = usePlan()

  const reports = [
    { title: "Trial Balance",        desc: "Debits must equal Credits",           icon: <Scale size={24} />,       href: "/dashboard/reports/trial-balance",  color: "var(--primary)" },
    { title: "General Ledger",       desc: "Transaction history by account",       icon: <BookOpen size={24} />,     href: "/dashboard/reports/ledger",          color: "var(--info)" },
    { title: "Profit & Loss",        desc: "Revenue - Expenses = Net Profit",      icon: <TrendingUp size={24} />,    href: "/dashboard/reports/profit-loss",     color: "var(--success)" },
    { title: "Balance Sheet",        desc: "Assets = Liabilities + Equity",        icon: <BarChart3 size={24} />,     href: "/dashboard/reports/balance-sheet",   color: "#8B5CF6" },
    { title: "Customer Ledger",      desc: "Full transaction history by customer", icon: <Users size={24} />,         href: "/dashboard/reports/customer-ledger", color: "var(--primary)" },
    { title: "Vendor Ledger",        desc: "Full transaction history by supplier", icon: <Truck size={24} />,         href: "/dashboard/reports/vendor-ledger",   color: "#8B5CF6" },
    { title: "AR Aging Report",      desc: "Accounts Receivable aging analysis",   icon: <Calendar size={24} />,      href: "/dashboard/reports/ar-aging",        color: "var(--warning)" },
    { title: "AP Aging Report",      desc: "Accounts Payable aging analysis",     icon: <Calendar size={24} />,      href: "/dashboard/reports/ap-aging",        color: "var(--danger)" },
    { title: "Invoice Print",        desc: "Print or share invoice via WhatsApp",  icon: <FileText size={24} />,      href: "/dashboard/invoices",               color: "var(--success)" },
    { title: "Budget vs Actual",     desc: "Compare budget to actual by activity", icon: <ClipboardList size={24} />, href: "/dashboard/reports/budget-vs-actual", color: "#0F9D58" },
    { title: "P&L Analysis",         desc: "Profit & Loss by day, product or customer", icon: <Activity size={24} />,      href: "/dashboard/reports/pl-analysis",     color: "#EC4899" },
    ...(hasFeature("sales_officers") ? [{ title: "Sales by Sales Officer", desc: "Sales, returns and receipts by officer and location", icon: <UserCheck size={24} />, href: "/dashboard/reports/sales-officer", color: "#0EA5E9" }] : []),
  ]

  return (
    <div style={{ padding: 24, background: "var(--bg)", minHeight: "100vh", fontFamily: "'Inter', sans-serif", color: "var(--text)" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, margin: "0 0 4px" }}><LineChart size={22} /><h1 style={{ fontSize: 22, fontWeight: 800, color: "var(--text)", margin: 0 }}>Reports</h1></div>
      <p style={{ color: "var(--text-muted)", fontSize: 13, marginBottom: 24 }}>Financial reports and analysis</p>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(240px, 1fr))", gap: 14 }}>
        {reports.map(r => (
          <div
            key={r.title}
            onClick={() => router.push(r.href)}
            style={{
              background: "var(--card)",
              borderRadius: 12,
              border: "1px solid var(--border)",
              borderTop: `3px solid ${r.color}`,
              padding: "20px 18px",
              cursor: "pointer",
              transition: "box-shadow 0.15s, background 0.15s",
              boxShadow: "var(--shadow-sm)",
            }}
            onMouseEnter={e => {
              (e.currentTarget as HTMLElement).style.boxShadow = "var(--shadow-lg)"
            }}
            onMouseLeave={e => {
              (e.currentTarget as HTMLElement).style.boxShadow = "var(--shadow-sm)"
            }}
          >
            <div style={{ color: r.color, marginBottom: 12 }}>{r.icon}</div>
            <h3 style={{ fontSize: 15, fontWeight: 700, color: "var(--text)", margin: "0 0 4px" }}>{r.title}</h3>
            <p style={{ fontSize: 12, color: "var(--text-muted)", margin: 0 }}>{r.desc}</p>
          </div>
        ))}
      </div>
    </div>
  )
}
// stage4b-sales-officer
