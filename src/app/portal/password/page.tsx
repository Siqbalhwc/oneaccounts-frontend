"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { ShieldCheck } from "lucide-react"
import { PasswordField, PortalMessage, PortalShell, usePortalHome } from "@/components/portal/portalClient"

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
    <PortalShell data={data} active="password"
      title={data.mustChange ? "Choose your own password" : "Password & security"}
      subtitle={data.mustChange ? "For your safety, please replace the temporary password you were given." : "Keep your account private."}>
      <div className="pt-cols two">
        <div className="pt-card">
          <h2 className="pt-h2">{data.mustChange ? "Set a new password" : "Change password"}</h2>
          <form onSubmit={submit}>
            <label className="pt-lab" htmlFor="cur">{data.mustChange ? "Temporary password" : "Current password"}</label>
            <PasswordField id="cur" value={current} onChange={setCurrent} autoComplete="current-password" />
            <label className="pt-lab" htmlFor="nw">New password</label>
            <PasswordField id="nw" value={next} onChange={setNext} autoComplete="new-password" />
            <label className="pt-lab" htmlFor="ag">New password again</label>
            <PasswordField id="ag" value={again} onChange={setAgain} autoComplete="new-password" />
            {msg && <div className="pt-err" role="alert">{msg}</div>}
            <button className="pt-btn block" style={{ marginTop: 18 }} disabled={busy || !current || !next || !again}>
              {busy ? "Saving…" : "Save new password"}
            </button>
          </form>
        </div>
        <div className="pt-card">
          <h2 className="pt-h2"><ShieldCheck size={16} aria-hidden="true" style={{ verticalAlign: "-3px", marginRight: 6 }} />A good password</h2>
          <ul style={{ margin: "10px 0 0", paddingLeft: 18, fontSize: 14, lineHeight: 1.8, color: "#3E4160" }}>
            <li>At least 8 characters</li>
            <li>Both letters and numbers</li>
            <li>Not shared with anyone else</li>
          </ul>
          <div className="pt-sub" style={{ marginTop: 12 }}>If you forget it, ask your supplier to issue a new temporary password.</div>
        </div>
      </div>
    </PortalShell>
  )
}
