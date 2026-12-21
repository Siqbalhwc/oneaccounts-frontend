"use client"

import { Suspense, useEffect, useRef, useState } from "react"
import { useBaseCurrency } from "@/hooks/useBaseCurrency"
import { useRouter, useSearchParams } from "next/navigation"
import { ArrowLeft, Download, Upload, CheckCircle, XCircle } from "lucide-react"
import RoleGuard from "@/components/RoleGuard"
import { usePlan } from "@/contexts/PlanContext"
import { createClient } from "@/lib/supabase/client"
import { readPartyFile, partyColumns, ImportRow, PartyKind, MAX_ROWS } from "@/lib/importParties"

const money = (n: any) => Number(n || 0).toLocaleString("en-PK", { minimumFractionDigits: 2, maximumFractionDigits: 2 })

function ImportParties() {
  const { currency: baseCur } = useBaseCurrency()
  const router = useRouter()
  const kind: PartyKind = useSearchParams().get("type") === "vendor" ? "vendor" : "customer"
  const { hasFeature, loading: planLoading } = usePlan()
  const label = kind === "customer" ? "Customer" : "Vendor"
  const back = kind === "customer" ? "/dashboard/customers" : "/dashboard/suppliers"

  const [companyId, setCompanyId] = useState("")
  const [companyName, setCompanyName] = useState("")
  const [fileName, setFileName] = useState("")
  const [rows, setRows] = useState<ImportRow[]>([])
  const [allowSameName, setAllowSameName] = useState(false)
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

  const send = async (list: ImportRow[], commit: boolean, sameName: boolean) => {
    if (lock.current) return
    lock.current = true
    setBusy(commit ? "Importing…" : "Checking…")
    setError(""); setResult(null)
    try {
      const body = JSON.stringify({ kind, companyId, rows: list, commit, allowSameName: sameName })
      if (new Blob([body]).size > 4_000_000) throw new Error("The file is too large to send in one go. Please split it into two files.")
      const res = await fetch("/api/import-parties", { method: "POST", headers: { "Content-Type": "application/json" }, body })
      const json = await res.json().catch(() => null)
      if (!res.ok || !json) throw new Error(json?.error || "The server did not answer. Check the list before importing again.")
      setResult(json)
    } catch (e: any) {
      setError(e.message || "Something went wrong")
    } finally {
      setBusy(""); lock.current = false
    }
  }

  const onFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (fileRef.current) fileRef.current.value = ""
    if (!file) return
    setFileName(file.name); setRows([]); setResult(null); setError(""); setBusy("Reading file…")
    try {
      const read = await readPartyFile(file, kind)
      setBusy("")
      if (read.error) { setError(read.error); return }
      setRows(read.rows)
      await send(read.rows, false, allowSameName)
    } catch (err: any) {
      setBusy(""); setError("Could not read the file: " + err.message)
    }
  }

  const csvTemplate = () => {
    const blob = new Blob(["﻿" + partyColumns(kind).join(",") + "\r\n"], { type: "text/csv;charset=utf-8" })
    const url = URL.createObjectURL(blob)
    const a = document.createElement("a")
    a.href = url; a.download = `${kind}_import_template.csv`; a.click()
    URL.revokeObjectURL(url)
  }

  const downloadErrors = () => {
    const lines = ["row,column,problem", ...result.errors.map((x: any) => `${x.row},${x.field},"${String(x.message).replace(/"/g, '""').replace(/^[=+\-@]/, "'$&")}"`)]
    const url = URL.createObjectURL(new Blob(["﻿" + lines.join("\r\n")], { type: "text/csv;charset=utf-8" }))
    const a = document.createElement("a")
    a.href = url; a.download = `${kind}_import_errors.csv`; a.click()
    URL.revokeObjectURL(url)
  }

  if (planLoading) return <div style={{ padding: 24, color: "var(--text-muted)" }}>Loading…</div>
  if (!hasFeature("csv_import_export")) return <div style={{ padding: 24, color: "var(--text)" }}>Import is not included in this company's plan.</div>

  const s = result?.summary
  const card: React.CSSProperties = { background: "var(--card)", border: "1px solid var(--border)", borderRadius: 12, padding: 16, marginBottom: 14 }
  const cell: React.CSSProperties = { padding: "8px 10px", borderBottom: "1px solid var(--border)", fontSize: 13, textAlign: "left", verticalAlign: "top" }
  const stat = (title: string, value: string) => (
    <div style={{ border: "1px solid var(--border)", borderRadius: 8, padding: 10, minWidth: 0 }}>
      <div style={{ fontSize: 11, color: "var(--text-muted)", textTransform: "uppercase" }}>{title}</div>
      <div style={{ fontSize: 15, fontWeight: 800, overflowWrap: "anywhere" }}>{value}</div>
    </div>
  )

  return (
    <div className="ip-wrap" style={{ padding: 24, background: "var(--bg)", minHeight: "100vh", color: "var(--text)", maxWidth: 900 }}>
      <style>{`
        .ip-actions { display: flex; flex-wrap: wrap; gap: 8px; }
        .ip-stats { display: grid; grid-template-columns: repeat(4, minmax(0,1fr)); gap: 8px; margin: 12px 0; }
        @media (max-width: 640px) { .ip-wrap { padding: 12px !important; } .ip-stats { grid-template-columns: repeat(2, minmax(0,1fr)); } .ip-actions > * { flex: 1 1 100%; justify-content: center; } }
      `}</style>

      <div style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap", marginBottom: 16 }}>
        <button className="oa-btn oa-btn-outline" onClick={() => router.push(back)}><ArrowLeft size={14} /> Back</button>
        <div>
          <h1 style={{ fontSize: 22, fontWeight: 800, margin: 0 }}>Import {label}s</h1>
          <p style={{ fontSize: 13, color: "var(--text-muted)", margin: 0 }}>Company: <b>{companyName || "…"}</b></p>
        </div>
      </div>

      <div style={card}>
        <b>1. Download a template</b>
        <p style={{ fontSize: 13, color: "var(--text-muted)" }}>Up to {MAX_ROWS.toLocaleString()} rows. Name and phone are required. Leave code blank for automatic numbering.</p>
        <div className="ip-actions">
          <a className="oa-btn oa-btn-outline" href={`/templates/${kind}_import_template.xlsx`} download><Download size={14} /> Excel template</a>
          <button className="oa-btn oa-btn-outline" onClick={csvTemplate}><Download size={14} /> CSV template</button>
        </div>
      </div>

      <div style={card}>
        <b>2. Choose your file</b>
        <p style={{ fontSize: 13, color: "var(--text-muted)" }}>The file is checked first. Nothing is saved until you press Import.</p>
        <label style={{ display: "flex", gap: 8, alignItems: "flex-start", fontSize: 13, marginBottom: 10 }}>
          <input type="checkbox" checked={allowSameName} disabled={!!busy}
            onChange={e => { setAllowSameName(e.target.checked); if (rows.length && !result?.committed) send(rows, false, e.target.checked) }} />
          <span>Allow names that already exist (only if they are really different {label.toLowerCase()}s)</span>
        </label>
        <div className="ip-actions">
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
            {result.committed ? `Imported ${Number(s.created).toLocaleString()} ${label.toLowerCase()}s` : result.ok ? "3. File is ready to import" : `${Number(result.error_count).toLocaleString()} problem(s) found — nothing was saved`}
          </div>

          {result.ok && s && (
            <>
              <div className="ip-stats">
                {stat("Records", Number(s.records).toLocaleString())}
                {stat(kind === "customer" ? `Receivable (${baseCur})` : `Payable (${baseCur})`, money(s.total_positive))}
                {stat(`Advances (${baseCur})`, money(Math.abs(s.total_negative)))}
                {stat(`Net opening (${baseCur})`, money(s.net))}
              </div>
              {!result.committed && (
                <div className="ip-actions">
                  <button className="oa-btn oa-btn-primary" disabled={!!busy} onClick={() => {
                    if (window.confirm(`Import ${Number(s.records).toLocaleString()} ${label.toLowerCase()}s into ${companyName}?\nNet opening balance: ${baseCur} ${money(s.net)}`)) send(rows, true, allowSameName)
                  }}>Import {Number(s.records).toLocaleString()} {label.toLowerCase()}s</button>
                </div>
              )}
              {result.committed && (
                <>
                  <p style={{ fontSize: 13, color: "var(--text-muted)" }}>Journal entries and account balances are posted. Reference: {s.batch}</p>
                  <div className="ip-actions"><button className="oa-btn oa-btn-primary" onClick={() => router.push(back)}>Open {label} list</button></div>
                </>
              )}
            </>
          )}

          {!result.ok && (
            <>
              <p style={{ fontSize: 13, color: "var(--text-muted)" }}>Correct these rows in your file and choose it again.</p>
              <div className="ip-actions"><button className="oa-btn oa-btn-outline" onClick={downloadErrors}><Download size={14} /> Download problem list</button></div>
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

export default function ImportPartiesPage() {
  return (
    <RoleGuard allowedRoles={["admin", "accountant"]}>
      <Suspense fallback={null}><ImportPartiesKeyed /></Suspense>
    </RoleGuard>
  )
}

// a fresh screen when switching between customers and vendors
function ImportPartiesKeyed() {
  const type = useSearchParams().get("type") || "customer"
  return <ImportParties key={type} />
}
