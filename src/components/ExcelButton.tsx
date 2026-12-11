"use client"

// EXCEL-EXPORT: the "Excel" button used on lists and reports.
// The page gives it a function that collects the rows and calls downloadExcel; the button shows "Exporting..." meanwhile.
import { useState } from "react"
import { FileSpreadsheet } from "lucide-react"

export default function ExcelButton({ onExport, disabled, label = "Excel", style }: {
  onExport: (progress: (text: string) => void) => Promise<void> | void
  disabled?: boolean
  label?: string
  style?: React.CSSProperties
}) {
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState("")

  const run = async () => {
    if (busy) return
    setBusy(true)
    setMsg("")
    try {
      await onExport(setMsg)
    } catch (e: any) {
      alert("Excel export failed: " + (e?.message || "please try again"))
    } finally {
      setBusy(false)
      setMsg("")
    }
  }

  return (
    <button type="button" className="oa-btn oa-btn-outline" onClick={run} disabled={disabled || busy}
      title="Download this list as an Excel file" style={{ height: 38, gap: 6, ...style }}>
      <FileSpreadsheet size={14} />
      {busy ? (msg || "Exporting...") : label}
    </button>
  )
}
