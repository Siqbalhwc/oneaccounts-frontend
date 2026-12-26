"use client"

import { showDate } from "@/lib/dates"
import { useState, useEffect } from "react"
import { useBaseCurrency } from "@/hooks/useBaseCurrency"
import Cur from "@/components/Cur"
import { usePersistedState } from "@/hooks/useReportFilters"
import BackButton from "@/components/BackButton"
import { useRouter, useSearchParams } from "next/navigation"
import { createBrowserClient } from "@supabase/ssr"
import { Search, Download } from "lucide-react"
import { useRole } from "@/contexts/RoleContext"
import { generateTableReportPDF } from "@/lib/pdf/tableReportPDF"
import { fetchCompanyContact } from "@/lib/pdf/reportCommon"
import { useCompany } from "@/contexts/CompanyContext"
import { round2, fmtMoney } from "@/lib/money"
import CurrencyTag from "@/components/CurrencyTag"
import DrillLink from "@/components/DrillLink"
import ExcelButton from "@/components/ExcelButton"
import { downloadExcel } from "@/lib/excelExport"

interface LedgerLine {
  date: string
  description: string
  debit: number
  credit: number
  runningNBV: number
  href?: string
}

export default function AssetLedgerPage() {
  const { currency: baseCur } = useBaseCurrency()
  const supabase = createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
  )
  const router = useRouter()
  const searchParams = useSearchParams()
  const initialAssetId = searchParams.get("asset_id")

  const { role, loading: roleLoading } = useRole()
  const canView = role === "admin" || role === "accountant" || role === "viewer"

  const [companyId, setCompanyId] = useState("")
  const { companyId: ctxCompanyId, companyName, companyTagline, logoUrl } = useCompany()
  const [assets, setAssets] = useState<any[]>([])
  const [selectedAssetId, setSelectedAssetId] = usePersistedState<number | null>("assetId", initialAssetId ? Number(initialAssetId) : null)
  const [ledger, setLedger] = useState<LedgerLine[]>([])
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    supabase.auth.getUser().then(({ data: { user } }) => {
      const cid = (user?.app_metadata as any)?.company_id
      if (cid) {
        setCompanyId(cid)
        supabase
          .from("assets")
          .select("id, asset_no, name")
          .eq("company_id", cid)
          .order("asset_no")
          .then(r => setAssets(r.data || []))
      }
    })
  }, [])

  useEffect(() => {
    if (selectedAssetId && companyId) {
      fetchLedger(selectedAssetId)
    } else {
      setLedger([])
    }
  }, [selectedAssetId, companyId])

  const fetchLedger = async (assetId: number) => {
    setLoading(true)
    const { data: asset } = await supabase
      .from("assets")
      .select("*")
      .eq("id", assetId)
      .eq("company_id", companyId)
      .single()

    if (!asset) {
      setLedger([])
      setLoading(false)
      return
    }

    const lines: LedgerLine[] = []
    let nbv = asset.cost_price

    // 1. Purchase / Opening
    lines.push({
      date: asset.purchase_date,
      href: `/dashboard/assets/${assetId}`,
      description: `Purchase / Acquisition – ${asset.name} (${asset.asset_no})`,
      debit: asset.cost_price,
      credit: 0,
      runningNBV: nbv,
    })

    // 2. Depreciation schedule
    const { data: depRows } = await supabase
      .from("asset_depreciation_schedule")
      .select("period, depreciation_amount, posted")
      .eq("asset_id", assetId)
      .eq("company_id", companyId)
      .order("period")

    if (depRows) {
      for (const d of depRows) {
        if (d.posted) {
          nbv -= d.depreciation_amount
          lines.push({
            date: d.period.slice(0, 10),
            href: `/dashboard/assets/${assetId}`,
            description: `Monthly depreciation – ${d.period.slice(0, 7)}`,
            debit: 0,
            credit: d.depreciation_amount,
            runningNBV: Math.max(nbv, 0),
          })
        }
      }
    }

    // 3. Sale (if any) – remove remaining net book value
    const { data: sale } = await supabase
      .from("asset_sales")
      .select("*")
      .eq("asset_id", assetId)
      .eq("company_id", companyId)
      .maybeSingle()

    if (sale) {
      // Remaining net book value just before sale
      const remainingNBV = nbv
      lines.push({
        date: sale.sale_date,
        href: `/dashboard/assets/sales`,
        description: `Disposal / Sale – remaining value written off`,
        debit: 0,
        credit: remainingNBV,
        runningNBV: 0,
      })
    }

    setLedger(lines)
    setLoading(false)
  }

  const selectedAsset = assets.find(a => a.id === selectedAssetId)

  const exportPDF = async () => {
    if (!selectedAsset) return
    const contact = await fetchCompanyContact(supabase, ctxCompanyId)
    const doc = await generateTableReportPDF({
      companyName: companyName || "OneAccounts",
      companyTagline: companyTagline || "",
      logoUrl: logoUrl || null,
      ...contact,
      title: "Asset Ledger",
      subtitleLines: [`${selectedAsset.asset_no} (${selectedAsset.name})`],
      head: ["Date", "Description", `Debit (${baseCur})`, `Credit (${baseCur})`, `Running NBV (${baseCur})`],
      body: ledger.map(line => [line.date, line.description, line.debit > 0 ? fmtMoney(line.debit) : "", line.credit > 0 ? fmtMoney(line.credit) : "", fmtMoney(line.runningNBV)]),
      rightAlignCols: [2, 3, 4],
    })
    doc.save(`asset_ledger_${selectedAsset.asset_no}.pdf`)
  }

  // FOLD-EXPORT: same lines as the screen and PDF
  const exportExcel = () => {
    if (!selectedAsset) return
    downloadExcel({
      fileBase: `asset_ledger_${selectedAsset.asset_no}`,
      title: `${companyName || "OneAccounts"} - Asset Ledger`,
      subtitle: `${selectedAsset.asset_no} (${selectedAsset.name})`,
      sheets: [{
        name: "Asset Ledger", rows: ledger,
        cols: [
          { key: "date", label: "Date", kind: "date" }, { key: "description", label: "Description" },
          { key: "debit", label: `Debit (${baseCur})`, kind: "money", total: true }, { key: "credit", label: `Credit (${baseCur})`, kind: "money", total: true },
          { key: "runningNBV", label: `Running NBV (${baseCur})`, kind: "money" },
        ],
        value: (l, k) => (k === "debit" || k === "credit") ? (l[k] > 0 ? l[k] : "") : l[k],
      }],
    })
  }

  if (roleLoading || !role) return <div style={{ padding: 24, textAlign: "center", color: "var(--text-muted)", background: "var(--bg)", minHeight: "100vh" }}>Loading…</div>
  if (!canView) return <div style={{ padding: 24, textAlign: "center", color: "var(--text)", background: "var(--bg)", minHeight: "100vh" }}><h2>Access Denied</h2></div>

  return (
    <div style={{ padding: 24, background: "var(--bg)", minHeight: "100vh", fontFamily: "'Inter', sans-serif", color: "var(--text)" }}>
      <style>{`
        .select { padding:6px 12px;border:1.5px solid var(--border);border-radius:8px;font-size:13px;background:var(--card);color:var(--text); min-width:250px; }
        table { width:100%; border-collapse:collapse; font-size:13px; }
        th { text-align:left; padding:10px 12px; border-bottom:2px solid var(--border); color:var(--text-muted); font-size:10px; text-transform:uppercase; }
        td { padding:10px 12px; border-bottom:1px solid var(--border); }
        .text-right { text-align:right; }
      `}</style>

      <div style={{ display:"flex", alignItems:"center", gap:12, marginBottom:24, flexWrap:"wrap" }}>
        <BackButton fallbackHref="/dashboard/reports" className="oa-btn" label="Back" />
        <div>
          <h1 style={{ fontSize:22, fontWeight:800, color:"var(--text)", margin:0 }}>📒 Asset Ledger</h1>
          <p style={{ fontSize:13, color:"var(--text-muted)", margin:0 }}>Complete history of purchase, depreciation, and disposal</p>
        </div>
      </div>

      <div style={{ display:"flex", gap:12, alignItems:"center", marginBottom:20, flexWrap:"wrap" }}>
        <div style={{ position:"relative", display:"inline-block" }}>
          <Search size={16} style={{ position:"absolute", left:12, top:"50%", transform:"translateY(-50%)", color:"var(--text-muted)", pointerEvents:"none" }} />
          <select
            className="select"
            style={{ paddingLeft: 36 }}
            value={selectedAssetId ?? ""}
            onChange={e => setSelectedAssetId(e.target.value ? Number(e.target.value) : null)}
          >
            <option value="">— Select an asset —</option>
            {assets.map(a => (
              <option key={a.id} value={a.id}>{a.asset_no} – {a.name}</option>
            ))}
          </select>
        </div>
        {selectedAssetId && (
          <button className="oa-btn oa-btn-outline" onClick={exportPDF}><Download size={14} /> PDF</button>
        )}
        {selectedAssetId && (
          <ExcelButton onExport={exportExcel} disabled={loading || ledger.length === 0} />
        )}
      </div>

      {!selectedAssetId ? (
        <div style={{ textAlign:"center", padding:40, color:"var(--text-muted)" }}>Please select an asset to view its ledger.</div>
      ) : loading ? (
        <div style={{ textAlign:"center", padding:40, color:"var(--text-muted)" }}>Loading ledger…</div>
      ) : (
        <>
          <div style={{ background:"var(--card)", border:"1px solid var(--border)", borderRadius:12, padding:16, marginBottom:16 }}>
            <div style={{ fontWeight:700, fontSize:16, color:"var(--text)" }}>{selectedAsset?.name} ({selectedAsset?.asset_no})</div>
            <div style={{ fontSize:13, color:"var(--text-muted)" }}>Cost: <Cur /> {fmtMoney(selectedAsset?.cost_price)} • Status: {selectedAsset?.status}</div>
          </div>
          <div style={{ overflowX:"auto" }}>
            <table>
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Description</th>
                  <th className="text-right">Debit (<Cur />)</th>
                  <th className="text-right">Credit (<Cur />)</th>
                  <th className="text-right">Running NBV (<Cur />)</th>
                </tr>
              </thead>
              <tbody>
                {ledger.map((line, idx) => (
                  <tr key={idx}>
                    <td>{showDate(line.date)}</td>
                    <td><DrillLink href={line.href} title="Open">{line.description}</DrillLink></td>
                    <td className="text-right">{line.debit > 0 ? fmtMoney(line.debit) : ""}</td>
                    <td className="text-right">{line.credit > 0 ? fmtMoney(line.credit) : ""}</td>
                    <td className="text-right" style={{ fontWeight:600 }}>{fmtMoney(line.runningNBV)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  )
}