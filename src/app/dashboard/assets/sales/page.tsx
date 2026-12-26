"use client"

import { showDate } from "@/lib/dates"
import { useState, useEffect } from "react"
import { useBaseCurrency } from "@/hooks/useBaseCurrency"
import Cur from "@/components/Cur"
import { useRouter } from "next/navigation"
import { createBrowserClient } from "@supabase/ssr"
import { ArrowLeft, Download } from "lucide-react"
import { generateTableReportPDF } from "@/lib/pdf/tableReportPDF"
import { fetchCompanyContact } from "@/lib/pdf/reportCommon"
import { useCompany } from "@/contexts/CompanyContext"
import { fmtMoney } from "@/lib/money"

export default function SaleHistoryPage() {
  const { currency: baseCur } = useBaseCurrency()
  const router = useRouter()
  const supabase = createBrowserClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!)

  const [sales, setSales] = useState<any[]>([])
  const [loading, setLoading] = useState(true)
  const [companyId, setCompanyId] = useState("")
  const { companyId: ctxCompanyId, companyName, companyTagline, logoUrl } = useCompany()

  useEffect(() => {
    supabase.auth.getUser().then(({ data: { user } }) => {
      const cid = (user?.app_metadata as any)?.company_id
      if (cid) {
        setCompanyId(cid)
        supabase.from("asset_sales")
          .select("*, assets(name, asset_no)")
          .eq("company_id", cid)
          .order("sale_date", { ascending: false })
          .then(({ data }) => {
            setSales(data || [])
            setLoading(false)
          })
      }
    })
  }, [])

  const exportPDF = async () => {
    const contact = await fetchCompanyContact(supabase, ctxCompanyId)
    const doc = await generateTableReportPDF({
      companyName: companyName || "OneAccounts",
      companyTagline: companyTagline || "",
      logoUrl: logoUrl || null,
      ...contact,
      title: "Asset Sale History",
      subtitleLines: [],
      head: ["Asset", "Sale Date", `Sale Amount (${baseCur})`, "Gain/Loss"],
      body: sales.map(s => [`${s.assets?.name} (${s.assets?.asset_no})`, s.sale_date, fmtMoney(s.sale_amount), "-"]),
      rightAlignCols: [2],
    })
    doc.save("sale_history.pdf")
  }

  if (loading) return <div style={{ padding:24, textAlign:"center", color:"var(--text-muted)", background:"var(--bg)", minHeight:"100vh" }}>Loading…</div>

  return (
    <div style={{ padding:24, background:"var(--bg)", minHeight:"100vh", fontFamily:"'Inter', sans-serif", color:"var(--text)" }}>
      <style>{`
        .btn { display:inline-flex;align-items:center;gap:6px;padding:8px 14px;border-radius:8px;font-size:13px;font-weight:600;cursor:pointer;border:1.5px solid var(--border);background:transparent;color:var(--text-muted);font-family:inherit; }
        .btn:hover { background:var(--card-hover); }
        table { width:100%; border-collapse:collapse; font-size:13px; }
        th, td { padding:10px 12px; text-align:left; border-bottom:1px solid var(--border); }
        th { color:var(--text-muted); font-size:10px; text-transform:uppercase; }
      `}</style>

      <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", marginBottom:20 }}>
        <div style={{ display:"flex", alignItems:"center", gap:12 }}>
          <button className="btn" onClick={() => router.push("/dashboard/assets")}><ArrowLeft size={16} /></button>
          <h1 style={{ fontSize:22, fontWeight:800, color:"var(--text)", margin:0 }}>💰 Sale History</h1>
        </div>
        <button className="btn" onClick={exportPDF}><Download size={14} /> PDF</button>
      </div>

      {sales.length === 0 ? (
        <div style={{ textAlign:"center", padding:40, color:"var(--text-muted)" }}>No sales recorded yet.</div>
      ) : (
        <div style={{ overflowX:"auto" }}>
          <table>
            <thead>
              <tr>
                <th>Asset</th>
                <th>Sale Date</th>
                <th>Sale Amount</th>
              </tr>
            </thead>
            <tbody>
              {sales.map(s => (
                <tr key={s.id}>
                  <td>{s.assets?.name} ({s.assets?.asset_no})</td>
                  <td>{showDate(s.sale_date)}</td>
                  <td><Cur /> {s.sale_amount?.toLocaleString()}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
