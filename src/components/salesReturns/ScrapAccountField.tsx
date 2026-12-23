"use client"

import { useEffect, useMemo, useState } from "react"
import { createBrowserClient } from "@supabase/ssr"
import { Recycle, Check } from "lucide-react"

/** Scrap account for returns. The choice is saved for the company and offered again next time. */
export default function ScrapAccountField({ companyId, onName, onSaving }: {
  companyId: string
  onName: (name: string) => void
  onSaving: (saving: boolean) => void
}) {
  const supabase = useMemo(() => createBrowserClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!), [])
  const [accounts, setAccounts] = useState<any[]>([])
  const [value, setValue] = useState("")
  const [note, setNote] = useState("")

  useEffect(() => {
    if (!companyId) return
    Promise.all([
      supabase.from("accounts").select("id,code,name").eq("company_id", companyId).eq("type", "Expense").order("code"),
      supabase.from("sales_order_settings").select("scrap_account_id").eq("company_id", companyId).maybeSingle(),
    ]).then(([a, s]) => {
      const list = a.data || []
      const saved = (s.data as any)?.scrap_account_id
      setAccounts(list)
      setValue(saved ? String(saved) : "")
      const hit = list.find((x: any) => x.id === saved)
      if (hit) onName(hit.name)
    })
  }, [companyId, supabase, onName])

  const choose = async (id: string) => {
    if (!id) return
    const before = value
    setValue(id); setNote(""); onSaving(true)
    const { error } = await supabase.rpc("set_return_scrap_account", { p_company_id: companyId, p_account_id: Number(id) })
    onSaving(false)
    if (error) { setValue(before); setNote(error.message); return }
    onName(accounts.find(a => String(a.id) === id)?.name || "Scrap account")
    setNote("Saved. This account will be selected next time.")
  }

  return (
    <div style={{ border: "1px solid var(--warning)", background: "var(--warning-bg)", borderRadius: 10, padding: 12, marginBottom: 12 }}>
      <label className="so-label" htmlFor="scrap-account" style={{ display: "flex", gap: 6, alignItems: "center", color: "var(--text)" }}>
        <Recycle size={14} /> Scrap is written off to
      </label>
      <select id="scrap-account" className="so-select" value={value} onChange={e => choose(e.target.value)} style={{ width: "100%" }}>
        <option value="" disabled>Recycle Scrap (default)</option>
        {accounts.map(a => <option key={a.id} value={a.id}>{a.code} - {a.name}</option>)}
      </select>
      {note && <div role="status" style={{ fontSize: 12, marginTop: 6, color: "var(--text)", display: "flex", gap: 4 }}>{note.startsWith("Saved") && <Check size={13} />}{note}</div>}
    </div>
  )
}
