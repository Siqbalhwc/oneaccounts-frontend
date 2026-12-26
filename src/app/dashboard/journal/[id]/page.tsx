"use client"

import { showDate } from "@/lib/dates"
import { useState, useEffect } from "react"
import Cur from "@/components/Cur"
import BackButton from "@/components/BackButton"
import { useBreadcrumbContext } from "@/contexts/BreadcrumbContext"
import { useRouter, useParams } from "next/navigation"
import { createBrowserClient } from "@supabase/ssr"
import { ExternalLink, Pencil, Printer, Paperclip } from "lucide-react"
import RoleGuard from "@/components/RoleGuard"
import RecordHistory from "@/components/RecordHistory"
import { sourceHref } from "@/lib/drilldown"
import { useCompany } from "@/contexts/CompanyContext"
import { generateJournalVoucherPDF } from "@/lib/pdf/journalVoucherPDF"
import { fetchCompanyContact } from "@/lib/pdf/reportCommon"
import { fmtMoney } from "@/lib/money"
import { AttachmentList, type JournalAttachment } from "@/components/journal/JournalAttachments"

interface JournalLine {
  id: number
  account_id: number
  debit: number
  credit: number
  source_type?: string
  source_id?: number
  narration?: string | null
  currency_code?: string | null
  amount_currency?: number | null
  deleted_at?: string | null
  account?: { code: string; name: string }
}

interface Entry {
  id: number
  entry_no: string
  date: string
  description: string
  company_id?: string
  lines?: JournalLine[]
}

// Map source_type to a route
function getSourceLink(sourceType: string, sourceId: number): string {
  return sourceHref(sourceType, sourceId) || ""
}

export default function JournalDetailPage() {
  const router = useRouter()
  const params = useParams()
  const entryId = params?.id as string
  const supabase = createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
  )

  const [entry, setEntry] = useState<Entry | null>(null)
  const { companyName, companyTagline, logoUrl } = useCompany()
  const [attachments, setAttachments] = useState<JournalAttachment[]>([])
  const { setCurrentLabel } = useBreadcrumbContext()
  useEffect(() => { if (entry?.entry_no) setCurrentLabel(String(entry?.entry_no)) }, [entry?.entry_no, setCurrentLabel])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    async function loadEntry() {
      if (!entryId) return
      try {
        const { data, error: entryErr } = await supabase
          .from("journal_entries")
          .select("*")
          .eq("id", entryId)
          .single()

        if (entryErr || !data) {
          setError("Journal entry not found")
          setLoading(false)
          return
        }

        setEntry(data)

        const { data: lines, error: linesErr } = await supabase
          .from("journal_lines")
          .select("*, account:accounts(code, name), source_type, source_id")
          .eq("entry_id", data.id)

        if (linesErr) {
          setError("Failed to load lines")
          setLoading(false)
          return
        }

        setEntry(prev => prev ? { ...prev, lines: lines || [] } : null)
        setLoading(false)

        // attachments exist only on manually posted entries
        const live = (lines || []).filter((l: any) => !l.deleted_at)
        if (live.length > 0 && live.every((l: any) => l.source_type === "manual_journal")) {
          const { data: atts } = await supabase.rpc("get_journal_attachments", { p_company_id: data.company_id, p_journal_entry_id: data.id })
          if (atts) setAttachments(atts as JournalAttachment[])
        }
      } catch {
        setError("Failed to load entry")
        setLoading(false)
      }
    }

    loadEntry()
  }, [entryId])

  if (loading) return <div style={{ padding: 24, textAlign: "center", color: "var(--text-muted)", background: "var(--bg)", minHeight: "100vh" }}>Loading…</div>
  if (error) return <div style={{ padding: 24, textAlign: "center", color: "#FCA5A5", background: "var(--bg)", minHeight: "100vh" }}>{error}</div>
  if (!entry) return <div style={{ padding: 24, textAlign: "center", color: "var(--text-muted)", background: "var(--bg)", minHeight: "100vh" }}>Entry not found</div>

  // Find the first line that has a source
  const sourceLine = entry.lines?.find(l => l.source_type && l.source_id)
  const sourceLink = sourceLine ? getSourceLink(sourceLine.source_type!, sourceLine.source_id!) : ""

  // Only entries posted manually from the Journal screen can be edited (the database enforces the same rule)
  const isManual = !!entry.lines && entry.lines.filter(l => !l.deleted_at).length > 0 && entry.lines.every(l => l.deleted_at || l.source_type === "manual_journal")

  const handlePDF = async () => {
    const contact = await fetchCompanyContact(supabase, entry.company_id || "")
    const doc = await generateJournalVoucherPDF({
      companyName: companyName || "OneAccounts",
      ...contact,
      companyTagline: companyTagline || "",
      logoUrl,
      entryNo: entry.entry_no,
      date: entry.date,
      description: entry.description,
      status: "Posted",
      lines: (entry.lines || []).filter(l => !l.deleted_at).map(l => ({
        account_code: l.account?.code || "",
        account_name: l.account?.name || "",
        narration: l.narration || "",
        debit: Number(l.debit) || 0,
        credit: Number(l.credit) || 0,
        fcNote: l.currency_code && l.amount_currency ? `${l.currency_code} ${fmtMoney(Math.abs(Number(l.amount_currency)))}` : "",
      })),
      attachmentNames: attachments.map(a => a.file_name),
    })
    doc.save(`Journal_${entry.entry_no}.pdf`)
  }

  const totalDebit = entry.lines?.reduce((s, l) => s + l.debit, 0) || 0
  const totalCredit = entry.lines?.reduce((s, l) => s + l.credit, 0) || 0

  return (
    <RoleGuard allowedRoles={["admin", "accountant"]}>
      <div style={{ padding: 24, background: "var(--bg)", minHeight: "100vh", fontFamily: "'Inter', sans-serif", color: "var(--text)" }}>
        <style>{`
          .card { background: var(--card); border: 1px solid var(--border); border-radius: 12px; padding: 20px; margin-bottom: 16px; box-shadow: var(--shadow-sm); }
          .row { display: flex; margin-bottom: 10px; font-size: 14px; align-items: center; }
          .label { width: 120px; color: var(--text-muted); font-weight: 600; font-size: 12px; text-transform: uppercase; }
          .value { color: var(--text); font-weight: 500; }
          table { width: 100%; border-collapse: collapse; margin-top: 12px; }
          th { text-align: left; padding: 10px 12px; background: var(--card-hover); font-weight: 700; color: var(--text-muted); font-size: 10px; text-transform: uppercase; letter-spacing: 0.04em; border-bottom: 1px solid var(--border); }
          td { padding: 10px 12px; border-bottom: 1px solid var(--border); font-size: 13px; color: var(--text); }
          tr:hover td { background: var(--card-hover); }
          .record-history { background: var(--bg-soft); border-radius: 8px; padding: 8px; }
        `}</style>

        <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 24, flexWrap: "wrap" }}>
          <BackButton fallbackHref="/dashboard/journal" className="oa-btn" />
          <div style={{ flex: 1 }}>
            <h1 style={{ fontSize: 22, fontWeight: 800, color: "var(--text)", margin: 0 }}>Journal Entry Detail</h1>
            <p style={{ color: "var(--text-muted)", fontSize: 13, margin: 0 }}>{entry.entry_no}</p>
          </div>
          {isManual && (
            <button type="button" className="oa-btn" onClick={handlePDF}>
              <Printer size={14} /> PDF
            </button>
          )}
          {isManual && (
            <button type="button" className="oa-btn oa-btn-primary" onClick={() => router.push(`/dashboard/journal/${entry.id}/edit`)}>
              <Pencil size={14} /> Edit
            </button>
          )}
          {sourceLink && (
            <a href={sourceLink} className="oa-btn">
              <ExternalLink size={14} /> View Source Document
            </a>
          )}
        </div>

        <div className="card">
          <div className="row"><span className="label">Entry No</span><span className="value">{entry.entry_no}</span></div>
          <div className="row"><span className="label">Date</span><span className="value">{showDate(entry.date)}</span></div>
          <div className="row"><span className="label">Description</span><span className="value">{entry.description || "—"}</span></div>
        </div>

        <div className="card">
          <h3 style={{ marginTop: 0, fontSize: 16, fontWeight: 700, color: "var(--text)", marginBottom: 12 }}>Lines</h3>
          {entry.lines && entry.lines.length > 0 ? (
            <table>
              <thead>
                <tr>
                  <th>Account</th>
                  <th style={{ textAlign: "right" }}>Debit (<Cur />)</th>
                  <th style={{ textAlign: "right" }}>Credit (<Cur />)</th>
                </tr>
              </thead>
              <tbody>
                {entry.lines.map((line) => (
                  <tr key={line.id}>
                    <td>{line.account?.code} – {line.account?.name}</td>
                    <td style={{ textAlign: "right", color: line.debit > 0 ? "#F87171" : "var(--text-muted)" }}>
                      {line.debit > 0 ? line.debit.toLocaleString() : "–"}
                    </td>
                    <td style={{ textAlign: "right", color: line.credit > 0 ? "#2DD4BF" : "var(--text-muted)" }}>
                      {line.credit > 0 ? line.credit.toLocaleString() : "–"}
                    </td>
                  </tr>
                ))}
                <tr style={{ fontWeight: 700, background: "var(--card-hover)" }}>
                  <td>Total</td>
                  <td style={{ textAlign: "right", color: "#F87171" }}>{totalDebit.toLocaleString()}</td>
                  <td style={{ textAlign: "right", color: "#2DD4BF" }}>{totalCredit.toLocaleString()}</td>
                </tr>
              </tbody>
            </table>
          ) : (
            <p style={{ color: "var(--text-muted)" }}>No lines found for this entry.</p>
          )}
        </div>

        {isManual && attachments.length > 0 && (
          <div className="card">
            <h3 style={{ marginTop: 0, fontSize: 16, fontWeight: 700, color: "var(--text)", marginBottom: 12, display: "flex", alignItems: "center", gap: 8 }}>
              <Paperclip size={16} /> Attachments
            </h3>
            <AttachmentList items={attachments} />
          </div>
        )}

        {/* Change History */}
        <div className="card">
          <h3 style={{ marginTop: 0, fontSize: 16, fontWeight: 700, color: "var(--text)", marginBottom: 12 }}>
            📝 Change History
          </h3>
          <div className="record-history">
            <RecordHistory tableName="journal_entries" recordId={String(entry.id)} />
          </div>
        </div>
      </div>
    </RoleGuard>
  )
}