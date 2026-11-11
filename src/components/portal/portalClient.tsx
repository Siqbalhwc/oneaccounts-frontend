"use client"

// Shared pieces of the customer portal screens (client side). No secrets here.
// Look and feel: mobile-first. Phones get a top bar + bottom tab bar; laptops/desktops get a full-height
// side menu with a full-width content area. Colours follow the OneAccounts brand (navy + gold).

import { useCallback, useEffect, useState, type ReactNode } from "react"
import { useRouter } from "next/navigation"
import { ArrowRight, FileText, Home, Lock, LogOut, ShieldCheck, Wallet } from "lucide-react"

export type PortalBase = {
  customer: { code: string; name: string }
  company: { name: string; logo: string | null; tagline: string; address: string; phone: string; email: string }
  mustChange: boolean
}
export type PortalItem = {
  id: number; no: string; date: string; dueDate: string | null
  total: number; paid: number; outstanding: number; daysOverdue: number; isInvoice: boolean
}
export type PortalHome = PortalBase & {
  balance?: number; unpaid?: number; other?: number
  buckets?: { current: number; d1_30: number; d31_60: number; d61_90: number; d90: number }
  items?: PortalItem[]
}

export const fmtDate = (iso?: string | null) =>
  iso ? new Date(String(iso).slice(0, 10) + "T00:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }) : "—"

// Loads who is signed in (and, unless lite, the balance + open items). Sends the customer to the
// right page when the session ended or a new password is required.
export function usePortalHome(lite: boolean, opts?: { allowMustChange?: boolean }) {
  const router = useRouter()
  const [data, setData] = useState<PortalHome | null>(null)
  const [error, setError] = useState("")
  const [loading, setLoading] = useState(true)

  const load = useCallback(async () => {
    setLoading(true); setError("")
    try {
      const res = await fetch(`/api/portal/home${lite ? "?lite=1" : ""}`, { cache: "no-store" })
      const j = await res.json().catch(() => ({}))
      if (res.status === 401) { router.replace("/portal"); return }
      if (!res.ok) throw new Error(j?.error || "Could not load your account.")
      if (j.mustChange && !opts?.allowMustChange) { router.replace("/portal/password"); return }
      setData(j)
    } catch (e: any) { setError(e?.message || "Could not load your account.") }
    finally { setLoading(false) }
  }, [lite, router, opts?.allowMustChange])

  useEffect(() => { load() }, [load])
  return { data, error, loading, reload: load }
}

export async function portalSignOut(router: { replace: (p: string) => void }) {
  try { await fetch("/api/portal/logout", { method: "POST" }) } catch { /* ignore */ }
  router.replace("/portal")
}

export const PORTAL_CSS = `
  .pt-page { --navy:#0B0A5C; --navy2:#17169E; --deep:#07063A; --gold:#C9862F; --gold-soft:#FFF3DD;
    --bg:#F3F4FA; --ink:#14142B; --muted:#5B5A6B; --line:#E4E6F2; --soft:#EEF0FF; --blue:#1740C8;
    --ok:#127A45; --ok-bg:#E4F5EC; --bad:#B42318; --bad-bg:#FDECEA; --warn:#9A5B00; --warn-bg:#FFF1D6;
    min-height: 100vh; background: var(--bg); color: var(--ink); color-scheme: light;
    font-family: Inter, system-ui, -apple-system, "Segoe UI", sans-serif; -webkit-font-smoothing: antialiased; }
  .pt-page *, .pt-page *::before, .pt-page *::after { box-sizing: border-box; }

  /* ---------- shell: phone first ---------- */
  .pt-side { display: none; }
  .pt-topbar { position: sticky; top: 0; z-index: 30; display: flex; align-items: center; justify-content: space-between; gap: 10px;
    padding: 10px 14px; background: linear-gradient(135deg, var(--navy), var(--navy2)); color: #fff; box-shadow: 0 4px 16px rgba(11,10,92,.28); }
  .pt-id { display: flex; align-items: center; gap: 10px; min-width: 0; }
  .pt-id .txt { min-width: 0; }
  .pt-id b { display: block; font-size: 14px; line-height: 1.25; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .pt-id span { display: block; font-size: 11px; opacity: .78; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .pt-avatar { width: 40px; height: 40px; border-radius: 12px; background: rgba(255,255,255,.16); display: grid; place-items: center;
    font-weight: 800; font-size: 16px; flex: none; overflow: hidden; color: #fff; }
  .pt-avatar img { width: 100%; height: 100%; object-fit: cover; background: #fff; }
  .pt-iconbtn { width: 44px; height: 44px; border-radius: 12px; border: 1px solid rgba(255,255,255,.28); background: rgba(255,255,255,.1);
    color: #fff; display: grid; place-items: center; cursor: pointer; flex: none; }
  .pt-main { min-width: 0; }
  .pt-content { padding: 16px 14px 120px; max-width: 1560px; margin: 0 auto; }
  .pt-bottom { position: fixed; left: 0; right: 0; bottom: 0; z-index: 40; display: grid; grid-template-columns: repeat(4, 1fr); gap: 2px;
    background: #fff; border-top: 1px solid var(--line); padding: 6px 6px calc(6px + env(safe-area-inset-bottom)); box-shadow: 0 -8px 28px rgba(11,10,92,.1); }
  .pt-bottom a { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 3px; min-height: 52px; padding: 6px 2px;
    border-radius: 14px; font-size: 11px; font-weight: 700; color: var(--muted); text-decoration: none; }
  .pt-bottom a.on { color: var(--navy); background: var(--soft); }
  .pt-bottom a.on svg { color: var(--gold); }

  .pt-pagehead { margin-bottom: 14px; }
  .pt-pagehead h1 { margin: 0; font-size: 22px; font-weight: 800; letter-spacing: -.01em; }
  .pt-pagehead p { margin: 4px 0 0; font-size: 13px; color: var(--muted); }

  @media (min-width: 768px) { .pt-content { padding: 24px 28px 130px; } .pt-pagehead h1 { font-size: 26px; } }
  @media (min-width: 1024px) {
    .pt-app { display: grid; grid-template-columns: 272px minmax(0, 1fr); min-height: 100vh; }
    .pt-side { display: flex; flex-direction: column; gap: 18px; position: sticky; top: 0; height: 100vh; padding: 22px 16px; color: #fff; overflow-y: auto;
      background: radial-gradient(420px 260px at 0 0, rgba(201,134,47,.22), transparent 60%), linear-gradient(180deg, var(--navy) 0%, var(--deep) 100%); }
    .pt-topbar, .pt-bottom { display: none; }
    .pt-content { padding: 32px 44px 48px; }
    .pt-pagehead { margin-bottom: 20px; }
    .pt-pagehead h1 { font-size: 28px; }
  }
  .pt-side .brand { display: flex; gap: 12px; align-items: center; padding: 4px 6px 12px; border-bottom: 1px solid rgba(255,255,255,.14); }
  .pt-side .brand .avatar-lg { width: 46px; height: 46px; border-radius: 14px; }
  .pt-side nav { display: flex; flex-direction: column; gap: 4px; }
  .pt-side nav a { display: flex; align-items: center; gap: 12px; padding: 12px 14px; border-radius: 12px; color: rgba(255,255,255,.82);
    font-size: 14px; font-weight: 600; text-decoration: none; transition: background .15s; }
  .pt-side nav a:hover { background: rgba(255,255,255,.08); }
  .pt-side nav a.on { background: rgba(255,255,255,.14); color: #fff; box-shadow: inset 3px 0 0 var(--gold); }
  .pt-side .me { margin-top: auto; background: rgba(255,255,255,.08); border: 1px solid rgba(255,255,255,.14); border-radius: 14px; padding: 12px 14px; }
  .pt-side .me small { display: block; font-size: 11px; opacity: .7; }
  .pt-side .me b { display: block; font-size: 14px; margin: 2px 0 10px; overflow-wrap: anywhere; }
  .pt-side .pt-btn { width: 100%; }
  .pt-side .pw { display: flex; align-items: center; gap: 8px; font-size: 11px; opacity: .7; padding: 0 6px; }
  .pt-side .pw img { width: 20px; height: 20px; border-radius: 50%; }

  /* ---------- cards, buttons, chips ---------- */
  .pt-card { background: #fff; border: 1px solid var(--line); border-radius: 18px; padding: 16px; margin-bottom: 16px;
    box-shadow: 0 1px 2px rgba(20,20,43,.04), 0 10px 28px rgba(20,20,43,.05); }
  @media (min-width: 768px) { .pt-card { padding: 22px; } }
  .pt-h2 { margin: 0; font-size: 15px; font-weight: 800; }
  .pt-h2row { display: flex; justify-content: space-between; align-items: center; gap: 10px; flex-wrap: wrap; margin-bottom: 12px; }
  .pt-sub { font-size: 12px; color: var(--muted); margin-top: 2px; }
  .pt-muted { color: var(--muted); font-size: 12px; }
  .pt-num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
  .pt-late { color: var(--bad); font-weight: 700; }
  .pt-a { color: var(--blue); text-decoration: none; font-weight: 700; }
  .pt-a:hover { text-decoration: underline; }

  .pt-btn { display: inline-flex; align-items: center; justify-content: center; gap: 8px; padding: 12px 18px; min-height: 48px; border-radius: 12px; border: 0;
    background: linear-gradient(135deg, var(--navy), var(--navy2)); color: #fff; font-weight: 700; font-size: 14px; cursor: pointer; text-decoration: none;
    box-shadow: 0 6px 16px -6px rgba(11,10,92,.5); transition: transform .1s, box-shadow .15s; font-family: inherit; }
  .pt-btn:hover { box-shadow: 0 10px 22px -8px rgba(11,10,92,.55); }
  .pt-btn:active { transform: translateY(1px); }
  .pt-btn:disabled { opacity: .55; cursor: default; box-shadow: none; }
  .pt-btn.gold { background: linear-gradient(135deg, #E0A04A, var(--gold)); color: var(--deep); box-shadow: 0 8px 18px -8px rgba(201,134,47,.8); }
  .pt-btn.ghost { background: var(--soft); color: var(--navy); box-shadow: none; }
  .pt-btn.light { background: rgba(255,255,255,.14); color: #fff; border: 1px solid rgba(255,255,255,.4); box-shadow: none; }
  .pt-btn.sm { min-height: 40px; padding: 8px 14px; font-size: 13px; border-radius: 10px; }
  .pt-btn.block { width: 100%; }
  .pt-link { padding: 10px 14px; border-radius: 10px; font-size: 13px; font-weight: 700; color: var(--navy); background: var(--soft); border: 0; cursor: pointer; text-decoration: none; min-height: 40px; font-family: inherit; }

  .pt-chip { display: inline-flex; align-items: center; gap: 5px; padding: 3px 10px; border-radius: 999px; font-size: 11px; font-weight: 700; white-space: nowrap; }
  .pt-chip.ok { background: var(--ok-bg); color: var(--ok); }
  .pt-chip.bad { background: var(--bad-bg); color: var(--bad); }
  .pt-chip.warn { background: var(--warn-bg); color: var(--warn); }
  .pt-chip.info { background: var(--soft); color: var(--navy); }
  .pt-chip.mute { background: #ECEEF4; color: #535A6B; }

  /* ---------- forms ---------- */
  .pt-in { width: 100%; padding: 12px 14px; border: 1.5px solid #D3D7EA; border-radius: 12px; font-size: 16px; min-height: 48px; background: #fff;
    color: #14142B; -webkit-text-fill-color: #14142B; caret-color: #14142B; font-family: inherit; transition: border-color .15s, box-shadow .15s; }
  .pt-in:focus { outline: 0; border-color: var(--navy2); box-shadow: 0 0 0 4px rgba(23,22,158,.12); }
  .pt-in::placeholder { color: #8E93AC; opacity: 1; -webkit-text-fill-color: #8E93AC; }
  .pt-in:-webkit-autofill { -webkit-text-fill-color: #14142B; box-shadow: 0 0 0 100px #fff inset; }
  .pt-lab { display: block; font-size: 12px; font-weight: 700; color: #3E4160; margin: 14px 0 6px; }
  .pt-pw { position: relative; }
  .pt-in.has-toggle { padding-right: 82px; }
  .pt-eye { position: absolute; right: 5px; top: 5px; height: 38px; min-width: 66px; padding: 0 12px; border: 0; border-radius: 9px; background: var(--soft);
    color: var(--navy); font-size: 13px; font-weight: 700; cursor: pointer; font-family: inherit; }
  .pt-err { background: var(--bad-bg); color: var(--bad); border: 1px solid #F6C9C4; padding: 11px 13px; border-radius: 12px; font-size: 13px; margin-top: 14px; }
  .pt-ok { background: var(--ok-bg); color: var(--ok); border: 1px solid #BFE5CF; padding: 11px 13px; border-radius: 12px; font-size: 13px; margin-top: 14px; }
  .pt-dates { display: flex; gap: 12px; flex-wrap: wrap; align-items: flex-end; }
  .pt-dates > div { flex: 1 1 150px; }
  .pt-dates .pt-lab { margin-top: 0; }

  /* ---------- home ---------- */
  .pt-hero { position: relative; overflow: hidden; border-radius: 22px; padding: 22px 20px; color: #fff; margin-bottom: 16px;
    background: radial-gradient(520px 260px at 100% 0, rgba(201,134,47,.42), transparent 62%), linear-gradient(135deg, var(--navy) 0%, var(--navy2) 100%);
    box-shadow: 0 22px 44px -16px rgba(11,10,92,.55); }
  .pt-hero .kick { font-size: 11px; font-weight: 700; letter-spacing: .09em; text-transform: uppercase; opacity: .8; }
  .pt-hero .amt { font-size: clamp(34px, 9vw, 54px); font-weight: 800; line-height: 1.08; margin: 8px 0 6px; font-variant-numeric: tabular-nums; letter-spacing: -.02em; overflow-wrap: anywhere; }
  .pt-hero .note { font-size: 13px; opacity: .85; }
  .pt-hero .acts { display: flex; gap: 10px; flex-wrap: wrap; margin-top: 18px; }
  .pt-hero .acts .pt-btn { flex: 1 1 150px; }
  @media (min-width: 768px) { .pt-hero { padding: 30px 32px; } .pt-hero .acts .pt-btn { flex: 0 0 auto; min-width: 190px; } }
  .pt-kpis { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; margin-bottom: 16px; }
  @media (min-width: 1024px) { .pt-kpis { grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 16px; } }
  .pt-kpi { background: #fff; border: 1px solid var(--line); border-radius: 16px; padding: 14px; display: flex; flex-direction: column; gap: 6px;
    box-shadow: 0 1px 2px rgba(20,20,43,.04), 0 8px 22px rgba(20,20,43,.05); min-width: 0; }
  .pt-kpi .ic { width: 34px; height: 34px; border-radius: 10px; display: grid; place-items: center; background: var(--soft); color: var(--navy); }
  .pt-kpi .ic.gold { background: var(--gold-soft); color: var(--gold); }
  .pt-kpi .ic.bad { background: var(--bad-bg); color: var(--bad); }
  .pt-kpi .ic.ok { background: var(--ok-bg); color: var(--ok); }
  .pt-kpi .l { font-size: 11px; font-weight: 700; color: var(--muted); letter-spacing: .04em; text-transform: uppercase; }
  .pt-kpi .v { font-size: clamp(16px, 4.6vw, 22px); font-weight: 800; font-variant-numeric: tabular-nums; overflow-wrap: anywhere; line-height: 1.2; }
  .pt-cols { display: grid; gap: 16px; }
  @media (min-width: 1100px) { .pt-cols.two { grid-template-columns: minmax(0, 1.1fr) minmax(0, 1fr); align-items: start; } .pt-cols.wide { grid-template-columns: minmax(0, 1fr) 420px; align-items: start; } }
  .pt-bar { display: flex; height: 16px; border-radius: 999px; overflow: hidden; background: #ECEEF6; gap: 2px; }
  .pt-bar i { display: block; height: 100%; min-width: 0; }
  .pt-legend { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 10px; margin-top: 14px; }
  .pt-legend div { display: flex; align-items: flex-start; gap: 8px; font-size: 12px; color: var(--muted); }
  .pt-legend .dot { width: 10px; height: 10px; border-radius: 3px; margin-top: 3px; flex: none; }
  .pt-legend b { display: block; color: var(--ink); font-size: 14px; font-variant-numeric: tabular-nums; }
  .pt-empty { text-align: center; padding: 26px 10px; color: var(--muted); font-size: 14px; }
  .pt-empty .big { width: 54px; height: 54px; margin: 0 auto 10px; border-radius: 16px; display: grid; place-items: center; background: var(--ok-bg); color: var(--ok); }

  /* ---------- tables (desktop) and cards (phone) ---------- */
  .pt-tbl { width: 100%; border-collapse: separate; border-spacing: 0; font-size: 13px; }
  .pt-tbl th { text-align: left; font-size: 11px; text-transform: uppercase; letter-spacing: .06em; color: var(--muted); padding: 11px 12px; background: #F7F8FD;
    border-bottom: 1px solid var(--line); position: sticky; top: 0; }
  .pt-tbl th:first-child { border-top-left-radius: 12px; } .pt-tbl th:last-child { border-top-right-radius: 12px; }
  .pt-tbl th.pt-num { text-align: right; }
  .pt-tbl td { padding: 12px; border-bottom: 1px solid #EEF0F7; vertical-align: middle; }
  .pt-tbl td.nw, .pt-tbl th.nw { white-space: nowrap; }
  .pt-tbl tbody tr:hover td { background: #FAFBFF; }
  .pt-tbl tr.pt-open td { background: #F7F8FD; font-weight: 700; }
  .pt-tbl tr.pt-total td { background: var(--soft); font-weight: 800; border-bottom: 0; }
  .pt-tbl-wrap { display: none; overflow-x: auto; }
  .pt-cards { display: block; }
  @media (min-width: 768px) { .pt-tbl-wrap { display: block; } .pt-cards { display: none; } }
  .pt-row { border: 1px solid var(--line); border-radius: 14px; padding: 12px 14px; margin-bottom: 10px; background: #fff; }
  .pt-row:last-child { margin-bottom: 0; }
  .pt-row .top { display: flex; justify-content: space-between; gap: 10px; align-items: flex-start; font-size: 14px; }
  .pt-row .sub { display: flex; justify-content: space-between; gap: 8px; flex-wrap: wrap; align-items: center; margin-top: 8px; }
  .pt-row .big { font-size: 16px; font-weight: 800; font-variant-numeric: tabular-nums; white-space: nowrap; }

  /* ---------- pay page ---------- */
  .pt-pick { display: flex; gap: 12px; align-items: center; padding: 12px 14px; border: 1.5px solid var(--line); border-radius: 14px; margin-bottom: 10px; cursor: pointer; background: #fff; }
  .pt-pick:hover { border-color: #C9CCE6; }
  .pt-pick.on { border-color: var(--navy2); background: #F4F5FF; box-shadow: 0 0 0 3px rgba(23,22,158,.08); }
  .pt-pick input { width: 22px; height: 22px; accent-color: var(--navy2); flex: none; }
  .pt-pick .mid { flex: 1; min-width: 0; font-size: 13px; }
  .pt-pick .mid b { display: block; font-size: 14px; }
  .pt-pick .amt { font-weight: 800; font-variant-numeric: tabular-nums; white-space: nowrap; font-size: 14px; }
  .pt-seg { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
  .pt-seg button { min-height: 48px; border-radius: 12px; border: 1.5px solid #D3D7EA; background: #fff; color: #3E4160; font-weight: 700; font-size: 14px; cursor: pointer; font-family: inherit; }
  .pt-seg button[aria-pressed="true"] { border-color: var(--navy2); background: var(--soft); color: var(--navy); box-shadow: 0 0 0 3px rgba(23,22,158,.08); }
  .pt-two { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
  @media (max-width: 520px) { .pt-two { grid-template-columns: 1fr; } }
  .pt-savebar { position: sticky; bottom: calc(76px + env(safe-area-inset-bottom)); z-index: 20; display: flex; gap: 12px; align-items: center; justify-content: space-between;
    margin-top: 18px; padding: 10px 12px; background: rgba(255,255,255,.96); backdrop-filter: blur(8px); border: 1px solid var(--line); border-radius: 16px;
    box-shadow: 0 10px 30px rgba(11,10,92,.16); }
  .pt-savebar .t small { display: block; font-size: 11px; color: var(--muted); }
  .pt-savebar .t b { font-size: 18px; font-variant-numeric: tabular-nums; }
  @media (min-width: 1024px) { .pt-savebar { bottom: 16px; } }

  /* ---------- sign-in ---------- */
  .pt-login { min-height: 100vh; display: grid; }
  .pt-login .brandpane { display: none; }
  .pt-login .mhead { padding: 34px 22px 74px; color: #fff; text-align: center;
    background: radial-gradient(420px 220px at 100% 0, rgba(201,134,47,.4), transparent 62%), linear-gradient(135deg, var(--navy), var(--navy2)); }
  .pt-login .mhead img { width: 52px; height: 52px; border-radius: 50%; background: #fff; padding: 2px; }
  .pt-login .mhead h1 { margin: 10px 0 2px; font-size: 22px; }
  .pt-login .mhead p { margin: 0; font-size: 13px; opacity: .85; }
  .pt-login .formpane { padding: 0 14px 28px; margin-top: -48px; display: flex; flex-direction: column; align-items: center; }
  .pt-login .formpane > * { width: 100%; max-width: 460px; }
  @media (min-width: 1024px) {
    .pt-login { grid-template-columns: minmax(0, 1.15fr) minmax(0, 1fr); }
    .pt-login .mhead { display: none; }
    .pt-login .brandpane { display: flex; flex-direction: column; justify-content: center; gap: 26px; padding: 56px clamp(40px, 6vw, 96px); color: #fff;
      background: radial-gradient(640px 420px at 100% 0, rgba(201,134,47,.38), transparent 62%), linear-gradient(160deg, var(--navy) 0%, var(--deep) 100%); }
    .pt-login .brandpane h2 { margin: 0; font-size: clamp(30px, 3vw, 44px); line-height: 1.15; letter-spacing: -.02em; }
    .pt-login .brandpane h2 span { color: #F3CFA6; }
    .pt-login .brandpane ul { list-style: none; margin: 0; padding: 0; display: grid; gap: 14px; }
    .pt-login .brandpane li { display: flex; gap: 14px; align-items: flex-start; font-size: 15px; color: rgba(255,255,255,.88); }
    .pt-login .brandpane li i { width: 38px; height: 38px; border-radius: 12px; background: rgba(255,255,255,.12); display: grid; place-items: center; flex: none; color: #F3CFA6; }
    .pt-login .formcol { display: flex; flex-direction: column; justify-content: center; min-height: 100vh; }
    .pt-login .formpane { margin-top: 0; justify-content: center; padding: 40px; }
  }
  .pt-brandrow { display: flex; align-items: center; gap: 12px; }
  .pt-brandrow img { width: 38px; height: 38px; border-radius: 50%; background: #fff; padding: 2px; flex: none; }
  .pt-brandrow b { display: block; font-size: 15px; line-height: 1.2; }
  .pt-brandrow span { display: block; font-size: 12px; opacity: .8; }

  /* ---------- Get OneAccounts banner ---------- */
  .pt-cta { display: flex; align-items: center; justify-content: space-between; gap: 14px; flex-wrap: wrap; border-radius: 18px; padding: 16px 18px; margin-bottom: 16px; color: #fff;
    background: radial-gradient(360px 200px at 100% 0, rgba(201,134,47,.4), transparent 62%), linear-gradient(135deg, var(--navy), var(--navy2));
    box-shadow: 0 16px 34px -16px rgba(11,10,92,.6); }
  .pt-cta .pt-brandrow span { opacity: .85; max-width: 46ch; }
  .pt-cta-btn { display: inline-flex; align-items: center; justify-content: center; gap: 8px; padding: 10px 18px; min-height: 46px; border-radius: 12px; background: linear-gradient(135deg, #E0A04A, var(--gold));
    color: var(--deep); font-size: 14px; font-weight: 800; text-decoration: none; }

  .pt-spin { width: 34px; height: 34px; border-radius: 50%; border: 3px solid #D9DCF0; border-top-color: var(--navy2); animation: pt-rot .8s linear infinite; margin: 0 auto 12px; }
  @keyframes pt-rot { to { transform: rotate(360deg); } }
  .pt-foot { text-align: center; padding: 4px 0 8px; }

  @media (prefers-reduced-motion: reduce) { .pt-spin { animation-duration: 2s; } .pt-btn { transition: none; } }
  @media print {
    .pt-noprint, .pt-side, .pt-topbar, .pt-bottom { display: none !important; }
    .pt-page { background: #fff; }
    .pt-app { display: block; }
    .pt-content { padding: 0; max-width: none; }
    .pt-card { box-shadow: none; border: 0; padding: 0; }
    .pt-tbl-wrap { display: block !important; }
    .pt-cards { display: none !important; }
    .pt-tbl th { position: static; }
  }
`

// Password box with a Show / Hide button (so customers can see what they type).
export function PasswordField({ id, value, onChange, autoComplete, placeholder }: {
  id: string; value: string; onChange: (v: string) => void; autoComplete?: string; placeholder?: string
}) {
  const [show, setShow] = useState(false)
  return (
    <div className="pt-pw">
      <input id={id} className="pt-in has-toggle" type={show ? "text" : "password"} value={value}
        onChange={e => onChange(e.target.value)} autoComplete={autoComplete} placeholder={placeholder}
        autoCapitalize="none" autoCorrect="off" spellCheck={false} />
      <button type="button" className="pt-eye" aria-pressed={show} aria-controls={id}
        onClick={() => setShow(v => !v)}>{show ? "Hide" : "Show"}</button>
    </div>
  )
}

// OneAccounts logo + name (sign-in page header).
export function OneAccountsBrand() {
  return (
    <div className="pt-brandrow" style={{ justifyContent: "center" }}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/logo.png" alt="OneAccounts" width={38} height={38} />
      <div style={{ textAlign: "left" }}><b>OneAccounts</b><span>Customer Portal</span></div>
    </div>
  )
}

// "Get OneAccounts" call-to-action for customers who run a business of their own.
export function OneAccountsCta() {
  return (
    <div className="pt-cta pt-noprint">
      <div className="pt-brandrow">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/logo.png" alt="OneAccounts" width={38} height={38} />
        <div>
          <b>Powered by OneAccounts</b>
          <span>Run your own business accounts, invoices and customer portal like this one.</span>
        </div>
      </div>
      <a className="pt-cta-btn" href="https://www.oneaccountsbysiqbal.com" target="_blank" rel="noopener noreferrer">Get OneAccounts <ArrowRight size={16} aria-hidden="true" /></a>
    </div>
  )
}

const NAV = [
  { key: "home", href: "/portal/home", label: "Home", Icon: Home },
  { key: "statement", href: "/portal/statement", label: "Statement", Icon: FileText },
  { key: "pay", href: "/portal/pay", label: "I have paid", Icon: Wallet },
  { key: "password", href: "/portal/password", label: "Password", Icon: Lock },
] as const

const TITLES: Record<string, string> = {
  home: "My account", statement: "Statement of account", pay: "I have paid", password: "Password & security",
}

function Avatar({ c, big }: { c: PortalBase["company"]; big?: boolean }) {
  const [bad, setBad] = useState(false)
  const letter = (c.name || "?").trim().charAt(0).toUpperCase()
  return (
    <div className={`pt-avatar${big ? " avatar-lg" : ""}`} aria-hidden="true">
      {c.logo && !bad
        // eslint-disable-next-line @next/next/no-img-element
        ? <img src={c.logo} alt="" onError={() => setBad(true)} />
        : letter}
    </div>
  )
}

export function PortalShell({ data, active, title, subtitle, children }: {
  data: PortalBase; active: "home" | "statement" | "pay" | "password"; title?: string; subtitle?: string; children: ReactNode
}) {
  const router = useRouter()
  const c = data.company
  return (
    <div className="pt-page">
      <style>{PORTAL_CSS}</style>
      <div className="pt-app">
        <aside className="pt-side pt-noprint">
          <div className="brand">
            <Avatar c={c} big />
            <div className="pt-id"><div className="txt"><b style={{ whiteSpace: "normal" }}>{c.name}</b>{c.tagline && <span style={{ whiteSpace: "normal" }}>{c.tagline}</span>}</div></div>
          </div>
          <nav aria-label="Portal menu">
            {NAV.map(({ key, href, label, Icon }) => (
              <a key={key} href={href} className={active === key ? "on" : ""} aria-current={active === key ? "page" : undefined}><Icon size={18} aria-hidden="true" />{label}</a>
            ))}
          </nav>
          <div className="me">
            <small>Signed in as</small>
            <b>{data.customer.name}</b>
            <small style={{ marginTop: -6, marginBottom: 10 }}>{data.customer.code}</small>
            <button className="pt-btn light sm" onClick={() => portalSignOut(router)}><LogOut size={15} aria-hidden="true" /> Sign out</button>
          </div>
          <div className="pw">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/logo.png" alt="" width={20} height={20} /> Powered by OneAccounts
          </div>
        </aside>

        <div className="pt-main">
          <header className="pt-topbar pt-noprint">
            <div className="pt-id">
              <Avatar c={c} />
              <div className="txt"><b>{c.name}</b><span>{data.customer.name} · {data.customer.code}</span></div>
            </div>
            <button className="pt-iconbtn" onClick={() => portalSignOut(router)} aria-label="Sign out"><LogOut size={18} aria-hidden="true" /></button>
          </header>

          <main className="pt-content">
            <div className="pt-pagehead">
              <h1>{title || TITLES[active]}</h1>
              {subtitle && <p>{subtitle}</p>}
            </div>
            {children}
            {(c.phone || c.email) && (
              <div className="pt-muted pt-noprint pt-foot">
                <ShieldCheck size={13} aria-hidden="true" style={{ verticalAlign: "-2px" }} /> Questions? {c.phone && <>Call {c.phone}</>}{c.phone && c.email && " · "}{c.email}
              </div>
            )}
            <OneAccountsCta />
          </main>
        </div>
      </div>

      <nav className="pt-bottom pt-noprint" aria-label="Portal menu">
        {NAV.map(({ key, href, label, Icon }) => (
          <a key={key} href={href} className={active === key ? "on" : ""} aria-current={active === key ? "page" : undefined}><Icon size={20} aria-hidden="true" />{label}</a>
        ))}
      </nav>
    </div>
  )
}

export function PortalMessage({ text, error }: { text: string; error?: boolean }) {
  return (
    <div className="pt-page"><style>{PORTAL_CSS}</style>
      <div style={{ minHeight: "100vh", display: "grid", placeItems: "center", padding: 16 }}>
        <div className="pt-card" style={{ textAlign: "center", maxWidth: 420, width: "100%", color: error ? "#B42318" : "#5B5A6B" }}>
          {!error && <div className="pt-spin" aria-hidden="true" />}
          {text}
        </div>
      </div>
    </div>
  )
}
