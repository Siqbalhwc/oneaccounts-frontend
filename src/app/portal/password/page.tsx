"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { PortalMessage, PortalShell, usePortalHome } from "@/components/portal/portalClient"

export default function PortalPasswordPage() {
  const router = useRouter()
  const { data, error, loading } = usePortalHome(true, { allowMustChange: true })
  const [current, setCurrent] = useState("")
  const [next, setNext] = useState("")
  const [again, setAgain] = useState("")
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState("")

  if (loading) return <PortalMessage text="Loading…" />
  if (error || !data) return <PortalMessage text={error || "Could not load."} error />

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (busy) return
    setMsg("")
    if (next !== again) { setMsg("The two new passwords do not match."); return }
    setBusy(true)
    try {
      const res = await fetch("/api/portal/change-password", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ current, next }),
      })
      const j = await res.json().catch(() => ({}))
      if (res.status === 401) { router.replace("/portal"); return }
      if (!res.ok) { setMsg(j?.error || "Could not change the password."); setBusy(false); return }
      router.replace("/portal/home")
    } catch { setMsg("Could not reach the server. Please try again."); setBusy(false) }
  }

  return (
    <PortalShell data={data} active="password">
      <div className="pt-card" style={{ maxWidth: 460 }}>
        <div className="pt-co">{data.mustChange ? "Choose your own password" : "Change password"}</div>
        <div className="pt-sub">
          {data.mustChange ? "For your safety, please replace the temporary password you were given." : "Use at least 8 characters with letters and numbers."}
        </div>
        <form onSubmit={submit}>
          <label className="pt-lab" htmlFor="cur">{data.mustChange ? "Temporary password" : "Current password"}</label>
          <input id="cur" className="pt-in" type="password" value={current} onChange={e => setCurrent(e.target.value)} autoComplete="current-password" />
          <label className="pt-lab" htmlFor="nw">New password</label>
          <input id="nw" className="pt-in" type="password" value={next} onChange={e => setNext(e.target.value)} autoComplete="new-password" />
          <label className="pt-lab" htmlFor="ag">New password again</label>
          <input id="ag" className="pt-in" type="password" value={again} onChange={e => setAgain(e.target.value)} autoComplete="new-password" />
          {msg && <div className="pt-err" role="alert">{msg}</div>}
          <button className="pt-btn" style={{ width: "100%", marginTop: 16 }} disabled={busy || !current || !next || !again}>
            {busy ? "Saving…" : "Save new password"}
          </button>
        </form>
      </div>
    </PortalShell>
  )
}
