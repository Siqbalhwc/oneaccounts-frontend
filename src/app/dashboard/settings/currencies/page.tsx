"use client"

import { showDate } from "@/lib/dates"
import { useCallback, useEffect, useMemo, useState } from "react"
import Cur from "@/components/Cur"
import { Coins, Info, Plus, Trash2, ShieldCheck, TrendingUp, Lock, CheckCircle2 } from "lucide-react"
import { PORTAL_CSS } from "@/lib/portalStyles"
import { CURRENCY_CATALOG } from "@/lib/currencyCatalog"

interface Cur { id: number; code: string; name: string; symbol: string | null; is_active: boolean }
interface Rate { id: number; currency_code: string; rate_date: string; rate: number | string }
interface Payload {
  feature_enabled: boolean; is_admin: boolean; set_up: boolean
  accounts: { gain?: { code: string; name: string }; loss?: { code: string; name: string } }
  currencies: Cur[]; rates: Rate[]; usage: Record<string, number>
}

const CSS = `
.mc-grid{display:grid;grid-template-columns:minmax(0,5fr) minmax(0,7fr);gap:20px;align-items:start}
.mc-cur{display:flex;align-items:center;gap:12px;padding:12px 14px;border:1px solid var(--border);border-radius:10px;background:var(--card);margin-bottom:8px}
.mc-cur.off{opacity:.62}
.mc-code{width:44px;height:44px;border-radius:10px;display:grid;place-items:center;font-weight:800;font-size:13px;letter-spacing:.02em;background:color-mix(in srgb,var(--primary) 12%,var(--card));color:var(--text);border:1px solid var(--border)}
.mc-cur .nm{font-weight:700;font-size:14px;color:var(--text)}
.mc-cur .sb{font-size:12px;color:var(--text-muted);font-variant-numeric:tabular-nums}
.mc-spacer{flex:1}
.mc-cur .gp-badge,.mc-cur .gp-btn{white-space:nowrap;flex:none}
.mc-cur .sb b{color:var(--text);font-weight:700}
.mc-form{display:grid;grid-template-columns:1.1fr 1fr 1fr auto;gap:10px;align-items:end}
.mc-form label{display:flex;flex-direction:column;gap:5px;font-size:11px;font-weight:800;letter-spacing:.05em;color:var(--text-muted);text-transform:uppercase}
.mc-hint{font-size:12px;color:var(--text-muted);margin-top:10px;font-variant-numeric:tabular-nums}
.mc-step{display:flex;gap:14px;align-items:flex-start}
.mc-step .ic{flex:none;width:42px;height:42px;border-radius:12px;display:grid;place-items:center;background:color-mix(in srgb,var(--primary) 14%,var(--card));color:var(--text);border:1px solid var(--border)}
.mc-tbl-head{display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;padding:14px 16px;border-bottom:1px solid var(--border)}
.mc-acc{display:flex;gap:10px;flex-wrap:wrap;margin-top:12px}
.mc-acc span{font-size:12px;padding:5px 10px;border-radius:999px;border:1px solid var(--border);background:var(--bg-soft);color:var(--text)}
.mc-grid>div{min-width:0}
.mc-kpis{grid-template-columns:repeat(3,minmax(0,1fr))}
@media (max-width:980px){.mc-grid{grid-template-columns:minmax(0,1fr)}.mc-form{grid-template-columns:minmax(0,1fr) minmax(0,1fr)}.mc-form .btn-cell{grid-column:1/-1}.mc-form .gp-input{min-width:0;width:100%}}
@media (max-width:640px){.mc-kpis{grid-template-columns:minmax(0,1fr)}}
`

function today(): string {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`
}
const fmtRate = (r: number | string) => Number(r).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 6 })

export default function CurrenciesPage() {
  const [data, setData] = useState<Payload | null>(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [addCode, setAddCode] = useState("")
  const [rCode, setRCode] = useState("")
  const [rDate, setRDate] = useState(today())
  const [rVal, setRVal] = useState("")
  const [filter, setFilter] = useState("")
  const [delId, setDelId] = useState<number | null>(null)

  const load = useCallback(async () => {
    const res = await fetch("/api/currencies", { cache: "no-store" })
    const j = await res.json().catch(() => ({}))
    if (!res.ok) setMsg({ ok: false, text: j.error || "Could not load" })
    else setData(j)
    setLoading(false)
  }, [])
  useEffect(() => { load() }, [load])

  const post = async (payload: any, okText: string) => {
    setBusy(true); setMsg(null)
    const res = await fetch("/api/currencies", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) })
    const j = await res.json().catch(() => ({}))
    setBusy(false)
    if (!res.ok) { setMsg({ ok: false, text: j.error || "Something went wrong" }); return false }
    setMsg({ ok: true, text: okText }); await load(); return true
  }

  const active = useMemo(() => (data?.currencies || []).filter(c => c.is_active), [data])
  const addable = useMemo(() => {
    const have = new Set((data?.currencies || []).map(c => c.code))
    return CURRENCY_CATALOG.filter(c => !have.has(c.code))
  }, [data])
  const latest = useMemo(() => {
    const m: Record<string, Rate> = {}
    for (const r of data?.rates || []) if (!m[r.currency_code] || r.rate_date > m[r.currency_code].rate_date) m[r.currency_code] = r
    return m
  }, [data])
  const shownRates = (data?.rates || []).filter(r => !filter || r.currency_code === filter)

  const rateNum = Number(rVal)
  const rateOk = Number.isFinite(rateNum) && rateNum > 0

  if (loading) return <div style={{ padding: 24 }}><div className="gp-skel" style={{ height: 120, borderRadius: 12 }} /></div>
  if (!data) return <div style={{ padding: 24 }}><div className="gp-msg gp-msg-err">{msg?.text || "Could not load"}</div></div>

  const canEdit = data.feature_enabled && data.is_admin

  return (
    <div style={{ padding: 24, maxWidth: 1240, margin: "0 auto", fontFamily: "var(--font-family)" }}>
      <style>{PORTAL_CSS}{CSS}</style>

      <div className="gp-pagehead">
        <div>
          <h1>Currencies &amp; Exchange Rates</h1>
          <p>Your books stay in Pakistani Rupees (<Cur />). Switch on the other currencies you trade in and keep their rates here.</p>
        </div>
      </div>

      {!data.feature_enabled && (
        <div className="gp-msg gp-msg-warn" style={{ marginBottom: 16, display: "flex", gap: 8 }}>
          <Info size={16} style={{ flex: "none", marginTop: 1 }} />
          <span>Multi-Currency is not switched on for this company. Contact support to switch it on. Until then everything works exactly as before in <Cur />.</span>
        </div>
      )}
      {data.feature_enabled && !data.is_admin && (
        <div className="gp-msg" style={{ marginBottom: 16, display: "flex", gap: 8 }}>
          <Lock size={16} style={{ flex: "none", marginTop: 1 }} />
          <span>Only an admin can change currencies and rates. You can view them here.</span>
        </div>
      )}
      {msg && <div className={`gp-msg ${msg.ok ? "gp-msg-ok" : "gp-msg-err"}`} style={{ marginBottom: 16 }}>{msg.text}</div>}

      {data.feature_enabled && !data.set_up && (
        <div className="gp-card" style={{ padding: 22, marginBottom: 20 }}>
          <div className="mc-step">
            <div className="ic"><ShieldCheck size={20} /></div>
            <div style={{ flex: 1 }}>
              <div style={{ fontSize: 16, fontWeight: 800, color: "var(--text)" }}>One-time set-up</div>
              <p className="gp-muted" style={{ fontSize: 13, margin: "6px 0 14px", lineHeight: 1.55 }}>
                When a payment is received or made at a different rate from the invoice, the difference is a real gain or loss.
                Set-up adds two accounts to your Chart of Accounts for it: <b>Exchange Gain</b> (income) and <b>Exchange Loss</b> (expense).
                Nothing else in your books changes.
              </p>
              {canEdit
                ? <button className="gp-btn gp-btn-primary" disabled={busy} onClick={() => post({ action: "setup" }, "Set-up finished. You can now add currencies.")}>
                    {busy ? "Setting up…" : "Set up Multi-Currency"}
                  </button>
                : <span className="gp-muted" style={{ fontSize: 13 }}>An admin needs to finish this step.</span>}
            </div>
          </div>
        </div>
      )}

      {data.feature_enabled && data.set_up && (
        <>
          <div className="gp-kpis mc-kpis">
            <div className="gp-kpi"><div className="lbl">Base currency</div><div className="val"><Cur /></div><div className="sub">All books and reports are in <Cur /></div></div>
            <div className="gp-kpi"><div className="lbl">Foreign currencies on</div><div className="val">{active.length}</div><div className="sub">{active.map(c => c.code).join(", ") || "None yet"}</div></div>
            <div className="gp-kpi">
              <div className="lbl">Gain / loss accounts</div>
              <div className="val" style={{ fontSize: 16 }}>{data.accounts.gain?.code} &nbsp;/&nbsp; {data.accounts.loss?.code}</div>
              <div className="sub">Exchange Gain / Exchange Loss</div>
            </div>
          </div>

          <div className="mc-grid">
            <div>
              <div className="gp-card" style={{ padding: 18 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 14 }}>
                  <Coins size={17} /><b style={{ fontSize: 15, color: "var(--text)" }}>Currencies</b>
                </div>

                {(data.currencies || []).length === 0 && (
                  <p className="gp-muted" style={{ fontSize: 13, margin: "0 0 12px" }}>No foreign currency yet. Add the first one below.</p>
                )}
                {(data.currencies || []).map(c => {
                  const used = data.usage[c.code] || 0
                  const l = latest[c.code]
                  return (
                    <div key={c.code} className={`mc-cur ${c.is_active ? "" : "off"}`}>
                      <div className="mc-code">{c.code}</div>
                      <div>
                        <div className="nm">{c.name}</div>
                        <div className="sb">{l ? <><b>1 {c.code} = {fmtRate(l.rate)} <Cur /></b><br />from {showDate(l.rate_date)}</> : "No rate yet"}</div>
                      </div>
                      <div className="mc-spacer" />
                      {used > 0 && <span className="gp-badge" title="Used by customers, vendors, bank accounts or documents">in use</span>}
                      {canEdit && (
                        <button className="gp-btn gp-btn-secondary gp-btn-sm" disabled={busy || (c.is_active && used > 0)}
                          title={c.is_active && used > 0 ? "In use, so it cannot be switched off" : ""}
                          onClick={() => post({ action: "set_active", code: c.code, active: !c.is_active }, c.is_active ? `${c.code} switched off` : `${c.code} switched on`)}>
                          {c.is_active ? "Switch off" : "Switch on"}
                        </button>
                      )}
                    </div>
                  )
                })}

                {canEdit && (
                  <div style={{ display: "flex", gap: 8, marginTop: 14 }}>
                    <select className="gp-input" style={{ flex: 1 }} value={addCode} onChange={e => setAddCode(e.target.value)} aria-label="Currency to add">
                      <option value="">Add a currency…</option>
                      {addable.map(c => <option key={c.code} value={c.code}>{c.code} – {c.name}</option>)}
                    </select>
                    <button className="gp-btn gp-btn-primary" disabled={busy || !addCode}
                      onClick={async () => { const ok = await post({ action: "add_currency", code: addCode }, `${addCode} added. Now enter its rate.`); if (ok) { setRCode(addCode); setAddCode("") } }}>
                      <Plus size={14} style={{ verticalAlign: -2 }} /> Add
                    </button>
                  </div>
                )}
                <div className="mc-acc">
                  <span><CheckCircle2 size={12} style={{ verticalAlign: -2 }} /> Exchange Gain: {data.accounts.gain?.code}</span>
                  <span><CheckCircle2 size={12} style={{ verticalAlign: -2 }} /> Exchange Loss: {data.accounts.loss?.code}</span>
                </div>
              </div>
            </div>

            <div>
              {canEdit && (
                <div className="gp-card" style={{ padding: 18, marginBottom: 16 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 14 }}>
                    <TrendingUp size={17} /><b style={{ fontSize: 15, color: "var(--text)" }}>Add or update a rate</b>
                  </div>
                  <div className="mc-form">
                    <label>Currency
                      <select className="gp-input" value={rCode} onChange={e => setRCode(e.target.value)}>
                        <option value="">Choose…</option>
                        {active.map(c => <option key={c.code} value={c.code}>{c.code}</option>)}
                      </select>
                    </label>
                    <label>From date
                      <input className="gp-input" type="date" value={rDate} onChange={e => setRDate(e.target.value)} />
                    </label>
                    <label>Rate (<Cur />)
                      <input className="gp-input" inputMode="decimal" placeholder="e.g. 283.25" value={rVal} onChange={e => setRVal(e.target.value)} />
                    </label>
                    <div className="btn-cell">
                      <button className="gp-btn gp-btn-primary" disabled={busy || !rCode || !rDate || !rateOk}
                        onClick={async () => { const ok = await post({ action: "save_rate", code: rCode, rate_date: rDate, rate: rateNum }, `Rate saved for ${rCode}`); if (ok) setRVal("") }}>
                        Save rate
                      </button>
                    </div>
                  </div>
                  <div className="mc-hint">
                    {rCode && rateOk
                      ? <>1 {rCode} = {fmtRate(rateNum)} <Cur /> &nbsp;·&nbsp; 1 <Cur /> = {(1 / rateNum).toFixed(6)} {rCode}</>
                      : <>The rate says how many rupees one unit of the foreign currency is worth. It applies from the chosen date until a newer rate is entered. Saving a rate for a date that already has one replaces it.</>}
                  </div>
                </div>
              )}

              <div className="gp-card" style={{ padding: 0, overflow: "hidden" }}>
                <div className="mc-tbl-head">
                  <b style={{ fontSize: 15, color: "var(--text)" }}>Rate history</b>
                  <select className="gp-input" style={{ width: 150 }} value={filter} onChange={e => setFilter(e.target.value)} aria-label="Filter by currency">
                    <option value="">All currencies</option>
                    {(data.currencies || []).map(c => <option key={c.code} value={c.code}>{c.code}</option>)}
                  </select>
                </div>
                <div className="gp-scroll">
                  <table className="gp-table">
                    <thead><tr><th>Currency</th><th>From date</th><th className="num">Rate (<Cur />)</th>{canEdit && <th />}</tr></thead>
                    <tbody>
                      {shownRates.length === 0 && <tr><td colSpan={canEdit ? 4 : 3} className="gp-muted" style={{ padding: 18 }}>No rates entered yet.</td></tr>}
                      {shownRates.map(r => (
                        <tr key={r.id}>
                          <td><b>{r.currency_code}</b></td>
                          <td>{showDate(r.rate_date)}</td>
                          <td className="num">{fmtRate(r.rate)}</td>
                          {canEdit && (
                            <td style={{ textAlign: "right" }}>
                              {delId === r.id ? (
                                <span style={{ display: "inline-flex", gap: 6 }}>
                                  <button className="gp-btn gp-btn-danger gp-btn-sm" disabled={busy} onClick={async () => { await post({ action: "delete_rate", id: r.id }, "Rate deleted"); setDelId(null) }}>Delete</button>
                                  <button className="gp-btn gp-btn-secondary gp-btn-sm" onClick={() => setDelId(null)}>Keep</button>
                                </span>
                              ) : (
                                <button className="gp-btn gp-btn-secondary gp-btn-sm" aria-label={`Delete rate ${r.currency_code} ${r.rate_date}`} onClick={() => setDelId(r.id)}><Trash2 size={13} /></button>
                              )}
                            </td>
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="gp-muted" style={{ fontSize: 12, padding: "10px 16px", borderTop: "1px solid var(--border)" }}>
                  Each document keeps the rate it was made with, so changing or deleting a rate here never changes an existing invoice, bill or payment.
                </div>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  )
}
