"use client"

import { activeCompanyToday } from "@/lib/companyTime"
import { useEffect, useRef, useState } from "react"
import { useRouter } from "next/navigation"
import { ArrowLeft, Download, Upload, CheckCircle, XCircle } from "lucide-react"
import RoleGuard from "@/components/RoleGuard"
import { usePlan } from "@/contexts/PlanContext"
import { createClient } from "@/lib/supabase/client"
import { readProductFile, PRODUCT_COLUMNS, MAX_PRODUCT_ROWS } from "@/lib/importProducts"

export default function ImportProductsPage() {
  return (
    <RoleGuard allowedRoles={["admin", "accountant"]}>
      <ImportProducts />
    </RoleGuard>
  )
}

function ImportProducts() {
  const router = useRouter()
  const { hasFeature, loading: planLoading } = usePlan()
  const [companyId, setCompanyId] = useState("")
  const [companyName, setCompanyName] = useState("")
  const [fileName, setFileName] = useState("")
  const [rows, setRows] = useState<Record<string, any>[]>([])
  const [allowSameName, setAllowSameName] = useState(false)
  const today = activeCompanyToday()
  const [openingDate, setOpeningDate] = useState(today)
  const [busy, setBusy] = useState("")
  const [error, setError] = useState("")
  const [result, setResult] = useState<any>(null)
  const lock = useRef(false)
  const fileRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    const supabase = createClient()
    supabase.auth.getUser().then(async ({ data: { user } }: any) => {
      const cid = (user?.app_metadata as any)?.company_id
      if (!cid) return
      setCompanyId(cid)
      const { data } = await supabase.from("companies").select("name").eq("id", cid).single()
      setCompanyName((data as any)?.name || "")
    })
  }, [])

  const send = async (list: Record<string, any>[], commit: boolean, sameName: boolean, date: string = openingDate) => {
    if (lock.current) return
    lock.current = true
    setBusy(commit ? "Importing…" : "Checking…"); setError(""); setResult(null)
    try {
      const res = await fetch("/api/import-products", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ companyId, rows: list, commit, allowSameName: sameName, openingDate: date }) })
      const json = await res.json().catch(() => null)
      if (!res.ok || !json) throw new Error(json?.error || "The server did not answer. Check the product list before importing again.")
      setResult(json)
    } catch (e: any) { setError(e.message || "Something went wrong") }
    finally { setBusy(""); lock.current = false }
  }

  const onFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (fileRef.current) fileRef.current.value = ""
    if (!file) return
    setFileName(file.name); setRows([]); setResult(null); setError(""); setBusy("Reading file…")
    try {
      const read = await readProductFile(file)
      setBusy("")
      if (read.error) { setError(read.error); return }
      setRows(read.rows)
      await send(read.rows, false, allowSameName, openingDate)
    } catch (err: any) { setBusy(""); setError("Could not read the file: " + err.message) }
  }

  const save = (name: string, text: string) => {
    const url = URL.createObjectURL(new Blob(["﻿" + text], { type: "text/csv;charset=utf-8" }))
    const a = document.createElement("a"); a.href = url; a.download = name; a.click(); URL.revokeObjectURL(url)
  }
  const downloadErrors = () => save("products_import_errors.csv", ["row,column,problem", ...result.errors.map((x: any) =>
    `${x.row},${x.field},"${String(x.message).replace(/"/g, '""').replace(/^[=+\-@]/, "'$&")}"`)].join("\r\n"))

  if (planLoading) return <div style={{ padding: 24, color: "var(--text-muted)" }}>Loading…</div>
  if (!hasFeature("csv_import_export")) return <div style={{ padding: 24, color: "var(--text)" }}>Import is not included in this company's plan.</div>

  const s = result?.summary
  const card: React.CSSProperties = { background: "var(--card)", border: "1px solid var(--border)", borderRadius: 12, padding: 16, marginBottom: 14 }
  const cell: React.CSSProperties = { padding: "8px 10px", borderBottom: "1px solid var(--border)", fontSize: 13, textAlign: "left", verticalAlign: "top" }
  const stat = (t: string, v: any) => (
    <div style={{ border: "1px solid var(--border)", borderRadius: 8, padding: 10, minWidth: 0 }}>
      <div style={{ fontSize: 11, color: "var(--text-muted)", textTransform: "uppercase" }}>{t}</div>
      <div style={{ fontSize: 15, fontWeight: 800 }}>{Number(v || 0).toLocaleString()}</div>
    </div>
  )

  return (
    <div className="ia-wrap" style={{ padding: 24, background: "var(--bg)", minHeight: "100vh", color: "var(--text)", maxWidth: 900 }}>
      <style>{`
        .ia-actions { display: flex; flex-wrap: wrap; gap: 8px; }
        .ia-stats { display: grid; grid-template-columns: repeat(3, minmax(0,1fr)); gap: 8px; margin: 12px 0; }
        @media (max-width: 640px) { .ia-wrap { padding: 12px !important; } .ia-stats { grid-template-columns: repeat(2, minmax(0,1fr)); } .ia-actions > * { flex: 1 1 100%; justify-content: center; } }
      `}</style>
      <div style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap", marginBottom: 16 }}>
        <button className="oa-btn oa-btn-outline" onClick={() => router.push("/dashboard/products")}><ArrowLeft size={14} /> Back</button>
        <div>
          <h1 style={{ fontSize: 22, fontWeight: 800, margin: 0 }}>Import Products</h1>
          <p style={{ fontSize: 13, color: "var(--text-muted)", margin: 0 }}>Company: <b>{companyName || "…"}</b></p>
        </div>
      </div>

      <div style={card}>
        <b>1. Download a template</b>
        <p style={{ fontSize: 13, color: "var(--text-muted)" }}>Up to {MAX_PRODUCT_ROWS.toLocaleString()} products per file, for new products only. Only the name is required. Leave code blank for the next PROD- number. Opening quantity and opening cost per unit post the opening stock (Inventory / Owner Equity) on the date you choose below.</p>
        <div className="ia-actions">
          <a className="oa-btn oa-btn-outline" href="/templates/products_import_template.xlsx" download><Download size={14} /> Excel template</a>
          <button className="oa-btn oa-btn-outline" onClick={() => save("products_import_template.csv", PRODUCT_COLUMNS.join(",") + "\r\n")}><Download size={14} /> CSV template</button>
        </div>
      </div>

      <div style={card}>
        <b>2. Opening stock date and file</b>
        <p style={{ fontSize: 13, color: "var(--text-muted)" }}>All opening stock in the file is dated on this one day. The file is checked first. Nothing is saved until you press Import.</p>
        <label style={{ display: "block", fontSize: 13, marginBottom: 10 }}>
          <span style={{ display: "block", fontWeight: 600, marginBottom: 4 }}>Opening stock date</span>
          <input type="date" value={openingDate} max={today} min="2000-01-01" disabled={!!busy}
            onChange={e => { setOpeningDate(e.target.value); if (rows.length && !result?.committed) send(rows, false, allowSameName, e.target.value) }}
            style={{ padding: "8px 10px", border: "1px solid var(--border)", borderRadius: 8, background: "var(--card)", color: "var(--text)", fontSize: 14, maxWidth: "100%" }} />
        </label>
        <label style={{ display: "flex", gap: 8, alignItems: "flex-start", fontSize: 13, marginBottom: 10 }}>
          <input type="checkbox" checked={allowSameName} disabled={!!busy}
            onChange={e => { setAllowSameName(e.target.checked); if (rows.length && !result?.committed) send(rows, false, e.target.checked, openingDate) }} />
          <span>Allow product names that already exist (only if they are really different products)</span>
        </label>
        <div className="ia-actions">
          <label className="oa-btn oa-btn-primary" style={{ cursor: busy || !companyId ? "default" : "pointer", opacity: busy || !companyId ? 0.6 : 1 }}>
            <Upload size={14} /> Choose Excel / CSV file
            <input ref={fileRef} type="file" accept=".xlsx,.xls,.csv" onChange={onFile} disabled={!!busy || !companyId} style={{ display: "none" }} />
          </label>
        </div>
        {fileName && <p style={{ fontSize: 12, color: "var(--text-muted)", overflowWrap: "anywhere" }}>{fileName}{rows.length ? ` — ${rows.length.toLocaleString()} rows` : ""}</p>}
        {busy && <p style={{ fontSize: 13 }}>{busy}</p>}
        {error && <p role="alert" style={{ color: "#EF4444", fontSize: 13, fontWeight: 600 }}>{error}</p>}
      </div>

      {result && (
        <div style={card}>
          <div style={{ display: "flex", gap: 8, alignItems: "center", fontWeight: 800 }}>
            {result.ok ? <CheckCircle size={18} color="#10B981" /> : <XCircle size={18} color="#EF4444" />}
            {result.committed ? `Imported ${Number(s.created).toLocaleString()} products` : result.ok ? "3. File is ready to import" : `${Number(result.error_count).toLocaleString()} problem(s) found — nothing was saved`}
          </div>
          {result.ok && s && (
            <>
              <div className="ia-stats">
                {stat("Products", s.records)}{stat("With opening stock", s.with_stock)}{stat("Total quantity", s.total_qty)}
                <div style={{ border: "1px solid var(--border)", borderRadius: 8, padding: 10, minWidth: 0, gridColumn: "1 / -1" }}>
                  <div style={{ fontSize: 11, color: "var(--text-muted)", textTransform: "uppercase" }}>Opening stock value (to Inventory)</div>
                  <div style={{ fontSize: 15, fontWeight: 800 }}>{Number(s.total_value || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</div>
                </div>
              </div>
              <p style={{ fontSize: 13, color: "var(--text-muted)" }}>Opening stock will be dated {openingDate}.</p>
              <div className="ia-actions">
                {!result.committed
                  ? <button className="oa-btn oa-btn-primary" disabled={!!busy} onClick={() => { if (window.confirm(`Add ${Number(s.records).toLocaleString()} products to ${companyName}, with opening stock worth ${Number(s.total_value || 0).toLocaleString(undefined, { minimumFractionDigits: 2 })} dated ${openingDate}?`)) send(rows, true, allowSameName, openingDate) }}>Import {Number(s.records).toLocaleString()} products</button>
                  : <button className="oa-btn oa-btn-primary" onClick={() => router.push("/dashboard/products")}>Open Stock Register</button>}
              </div>
            </>
          )}
          {!result.ok && (
            <>
              <p style={{ fontSize: 13, color: "var(--text-muted)" }}>Correct these rows in your file and choose it again.</p>
              <div className="ia-actions"><button className="oa-btn oa-btn-outline" onClick={downloadErrors}><Download size={14} /> Download problem list</button></div>
              <div style={{ overflowX: "auto", marginTop: 10 }}>
                <table style={{ width: "100%", borderCollapse: "collapse" }}>
                  <thead><tr><th style={cell}>Row</th><th style={cell}>Column</th><th style={cell}>Problem</th></tr></thead>
                  <tbody>{result.errors.slice(0, 100).map((x: any, i: number) => (
                    <tr key={i}><td style={cell}>{x.row || "—"}</td><td style={cell}>{x.field}</td><td style={{ ...cell, overflowWrap: "anywhere" }}>{x.message}</td></tr>
                  ))}</tbody>
                </table>
              </div>
              {result.error_count > 100 && <p style={{ fontSize: 12, color: "var(--text-muted)" }}>Showing the first 100. The download holds up to 1,000.</p>}
            </>
          )}
        </div>
      )}
    </div>
  )
}
