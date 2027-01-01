"use client"

import { useEffect, useMemo, useState } from "react"
import { useRouter } from "next/navigation"
import { createBrowserClient } from "@supabase/ssr"
import {
  Check, Plus, Users, MessageCircle, Package, Warehouse, ClipboardList, Receipt,
  Building2, Repeat, MapPin, Coins, ShieldCheck, Box, type LucideIcon,
} from "lucide-react"
import { useCompany } from "@/contexts/CompanyContext"
import { fmtLongDate, type AccessStatus } from "@/lib/access"
import {
  PACKS, PERIODS, PERIOD_META, PLAN_PRICING, ADDON_PRICE_MONTHLY, addonPrice, SUPPORT,
  COMPETITORS, COMPETITORS_NGO, competitorPkr, currencyFor, toCurrency, fmtMoney, round2, USD_RATE,
  type BillingPeriod, type Currency, type Pack,
} from "@/lib/featureCatalog"
import { UPGRADE_CSS } from "@/lib/upgradeStyles"
import MyPayments from "@/components/MyPayments" // BILLING-1

const ICONS: Record<string, LucideIcon> = {
  payroll: Users, whatsapp_invoice: MessageCircle, asset_management: Building2,
  purchase_orders: ClipboardList, tax_management: Receipt, sales_officers: MapPin, inventory: Package,
  material_management: Warehouse, recurring_billing: Repeat, multi_currency: Coins, role_access: ShieldCheck,
}

const CORE_CHIPS = [
  "Customers and suppliers", "Invoices and bills", "Receipts and payments",
  "Banking", "Chart of accounts and journal", "Core reports and ledgers",
]

// Numbers count up from 0 whenever the target changes
function useCountUp(target: number) {
  const [v, setV] = useState(0)
  useEffect(() => {
    const reduce = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
    if (reduce) { setV(target); return }
    let raf = 0
    const t0 = performance.now()
    const tick = (t: number) => {
      const k = Math.min(1, (t - t0) / 600)
      setV(round2(target * (1 - Math.pow(1 - k, 3))))
      if (k < 1) raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [target])
  return v
}

export default function UpgradePage() {
  const supabase = useMemo(() => createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
  ), [])
  const router = useRouter()
  const { companyId, companyName } = useCompany()

  const [plan, setPlan] = useState<any>(null)
  const [businessType, setBusinessType] = useState("")
  const [cur, setCur] = useState<Currency>("PKR")
  const [pkrBooks, setPkrBooks] = useState(true)
  const [isTrial, setIsTrial] = useState(false)
  const [access, setAccess] = useState<AccessStatus | null>(null)
  const [activeCodes, setActiveCodes] = useState<string[]>([])
  const [loading, setLoading] = useState(true)
  const [period, setPeriod] = useState<BillingPeriod>("yearly")
  const [selected, setSelected] = useState<string[]>([])
  const [users, setUsers] = useState(0)
  const [showIncluded, setShowIncluded] = useState(false)

  useEffect(() => {
    if (!companyId) return
    let cancelled = false
    ;(async () => {
      try {
        const { data: company } = await supabase
          .from("companies")
          .select("business_type, is_trial, country_code, base_currency_code, plans(code, name, monthly_price_per_user, half_yearly_price_per_user, yearly_price_per_user)")
          .eq("id", companyId)
          .single()
        if (company && !cancelled) {
          setPlan(Array.isArray(company.plans) ? company.plans[0] : company.plans)
          setBusinessType((company.business_type || "").toLowerCase())
          setIsTrial(!!company.is_trial)
          setCur(currencyFor(company.country_code))
          setPkrBooks((company.base_currency_code || "PKR") === "PKR")
        }
        const { data: acc } = await supabase.rpc("company_access_status")
        if (acc && !cancelled) setAccess(acc as AccessStatus)

        const { data: rows } = await supabase
          .from("company_features")
          .select("features(code)")
          .eq("company_id", companyId)
          .eq("enabled", true)
        const codes: string[] = (rows || []).map((r: any) => r.features?.code).filter(Boolean)
        if (!cancelled) {
          setActiveCodes(codes)
          // Trial: packs already switched on start as selected, and can be removed
          if (company?.is_trial) setSelected(PACKS.map(p => p.code).filter(c => codes.includes(c)))
        }
      } catch (e) {
        console.error(e)
      }
      if (!cancelled) setLoading(false)
    })()
    return () => { cancelled = true }
  }, [companyId, supabase])

  const pricing = PLAN_PRICING[businessType] || PLAN_PRICING.service
  const basePricePkr = (p: BillingPeriod): number => {
    if (plan) {
      const v = p === "monthly" ? plan.monthly_price_per_user
        : p === "half_yearly" ? plan.half_yearly_price_per_user : plan.yearly_price_per_user
      if (v && Number(v) > 0) return Number(v)
    }
    return pricing[p]
  }
  const basePrice = (p: BillingPeriod) => toCurrency(basePricePkr(p), cur)
  const money = (n: number) => fmtMoney(n, cur)

  const months = PERIOD_META[period].months
  const perAddon = toCurrency(addonPrice(period), cur)
  const listAddon = toCurrency(ADDON_PRICE_MONTHLY, cur)
  const seats = 1 + users
  const extraUser = basePrice(period) // an extra user costs the same as a plan user

  const isFree = (p: Pack) => !!p.freeFor?.includes(businessType)
  const isActive = (p: Pack) => activeCodes.includes(p.code)
  // A paid company keeps what it has: active packs are part of the renewal
  const isLocked = (p: Pack) => isActive(p) && !isTrial && !isFree(p)
  const shown = PACKS.filter(p => !p.pkrBooksOnly || pkrBooks || isActive(p))
  const billed = shown.filter(p => !isFree(p) && (isLocked(p) || selected.includes(p.code)))

  const total = round2((basePrice(period) + billed.length * perAddon) * seats)
  const monthlyRate = (basePrice("monthly") + billed.length * listAddon) * seats
  const saving = round2(monthlyRate * months - total)
  const animTotal = useCountUp(total)

  const toggle = (code: string) =>
    setSelected(s => (s.includes(code) ? s.filter(c => c !== code) : [...s, code]))

  const goPay = () => {
    const q = new URLSearchParams({
      amount: String(total), period, plan: plan?.code || "", base: String(basePrice(period)),
      users: String(users), topups: billed.map(p => p.code).join(","), cur,
    })
    router.push(`/dashboard/upgrade/payment?${q.toString()}`)
  }

  const planName = plan?.name || "Basic"
  const state = access?.state
  const lifetime = !!access?.access_until && access.access_until.startsWith("9999")
  const blocked = !!access?.blocked

  const statusText = (() => {
    if (!access) return ""
    if (state === "suspended") return "- suspended"
    if (state === "trial_expired") return "- trial ended"
    if (state === "subscription_expired") return "- subscription ended"
    if (state === "grace") return "- subscription ended, grace period"
    if (lifetime) return "- lifetime access"
    if (access.access_until) {
      return isTrial
        ? `- trial, last working day ${fmtLongDate(access.access_until)}`
        : `- active until ${fmtLongDate(access.access_until)}`
    }
    return ""
  })()

  const banner = (() => {
    if (!access) return null
    const wa = (
      <a className="oup-btn" target="_blank" rel="noreferrer" href={`https://wa.me/${SUPPORT.whatsappNumber}`}>WhatsApp us</a>
    )
    if (state === "suspended") return (
      <div className="oup-ban bad"><div className="g"><b>Your account is suspended.</b>{access.suspended_reason ? <> Reason: {access.suspended_reason}.</> : null} Pay by bank transfer below, or contact us to restore access.</div>{wa}</div>
    )
    if (state === "trial_expired") return (
      <div className="oup-ban bad"><div className="g"><b>Your trial ended on {fmtLongDate(access.access_until)}.</b> Choose a plan below, pay by bank transfer, and we will update your account.</div>{wa}</div>
    )
    if (state === "subscription_expired") return (
      <div className="oup-ban bad"><div className="g"><b>Your subscription ended on {fmtLongDate(access.access_until)}</b> and the grace period is over. Renew below to restore access.</div>{wa}</div>
    )
    if (state === "grace") return (
      <div className="oup-ban warn"><div className="g"><b>Your subscription ended on {fmtLongDate(access.access_until)}.</b> You can keep working until {fmtLongDate(access.grace_until)} ({access.grace_days_left} day{access.grace_days_left === 1 ? "" : "s"} left). Renew now to avoid interruption.</div></div>
    )
    if (isTrial && access.days_left != null && access.days_left <= 5 && access.days_left >= 0) return (
      <div className="oup-ban warn"><div className="g"><b>Your trial ends in {access.days_left + 1} day{access.days_left === 0 ? "" : "s"}</b> (last working day {fmtLongDate(access.access_until)}). Upgrade now to avoid interruption.</div></div>
    )
    return null
  })()

  const endsNote = (() => {
    if (!blocked && !isTrial && access?.access_until && !lifetime && state === "active") {
      return `Your ${PERIOD_META[period].label.toLowerCase()} is added after your current last working day (${fmtLongDate(access.access_until)}). We confirm the exact date once your payment is verified.`
    }
    return `Access will run for ${PERIOD_META[period].label.toLowerCase()}, from the day we verify your payment. We confirm the exact last working day once verified.`
  })()

  if (loading) {
    return <div className="oup"><style>{UPGRADE_CSS}</style><p className="oup-sub">Loading...</p></div>
  }

  const unit = PERIOD_META[period].unit

  return (
    <div className="oup">
      <style>{UPGRADE_CSS}</style>

      <div className="oup-head">
        <img src="/logo.png" alt="OneAccounts" />
        <div>
          <h1>Plan &amp; Billing</h1>
          <p className="oup-sub">{companyName}{businessType ? ` · ${businessType.charAt(0).toUpperCase() + businessType.slice(1)}` : ""}</p>
        </div>
      </div>

      {banner}
      <MyPayments />

      <div className="oup-now">
        <span><b>{planName}</b> <span className="m">{statusText}</span></span>
        <span className="m">
          Core accounting{shown.filter(isActive).length ? ` + ${shown.filter(isActive).map(p => p.name).join(", ")}` : ""}
        </span>
        <button type="button" className="oup-link" onClick={() => setShowIncluded(v => !v)}>
          {showIncluded ? "Hide" : "View included"}
        </button>
        {showIncluded && (
          <div className="oup-chips" style={{ flexBasis: "100%" }}>
            {CORE_CHIPS.map(c => <span key={c} className="oup-chip core">{c}</span>)}
            {shown.filter(isActive).map(p => <span key={p.code} className="oup-chip">Active: {p.name}</span>)}
          </div>
        )}
      </div>

      <div className="oup-grid">
        <div>
          <div className="oup-card">
            <h2 className="oup-h">Choose your billing period</h2>
            <div className="oup-per">
              {PERIODS.map(p => {
                const full = basePrice("monthly") * PERIOD_META[p].months
                const pct = full > 0 ? Math.round(((full - basePrice(p)) / full) * 100) : 0
                return (
                  <button key={p} type="button" className={`oup-p ${period === p ? "on" : ""}`} onClick={() => setPeriod(p)}>
                    {p === "yearly" && <span className="oup-pill">Best value</span>}
                    <small>{PERIOD_META[p].label}</small>
                    <div className="v">{money(basePrice(p))}</div>
                    <small>{money(round2(basePrice(p) / PERIOD_META[p].months))} / month</small>
                    {pct > 0 ? <small className="oup-ok">Save {pct}%</small> : <small>&nbsp;</small>}
                  </button>
                )
              })}
            </div>
            <div className="oup-us" style={{ marginTop: 14 }}>
              Extra users:
              <button type="button" aria-label="Fewer users" onClick={() => setUsers(u => Math.max(0, u - 1))}>-</button>
              <b>{users}</b>
              <button type="button" aria-label="More users" onClick={() => setUsers(u => u + 1)}>+</button>
              <span className="oup-note" style={{ margin: 0 }}>{money(extraUser)} each per {unit}</span>
            </div>
          </div>
        </div>

        <div>
          <div className="oup-card oup-sum">
            <div className="oup-lbl">Order summary</div>
            <div className="oup-line"><span>{planName}, {PERIOD_META[period].label}</span><span>{money(basePrice(period))}</span></div>
            {users > 0 && <div className="oup-line"><span>{users} extra user{users > 1 ? "s" : ""}</span><span>{money(round2(users * extraUser))}</span></div>}
            {billed.map(p => (
              <div key={p.code} className="oup-line"><span>{p.name}{users > 0 ? ` x ${seats} users` : ""}</span><span>{money(round2(perAddon * seats))}</span></div>
            ))}
            <div className="oup-tot"><span>Total ({cur})</span><span>{money(animTotal)}</span></div>
            {saving > 0 && <div className="oup-save">You save {money(saving)} compared with paying monthly.</div>}
            <button type="button" className="oup-cta" onClick={goPay} disabled={basePrice(period) === 0}>Continue to payment</button>
            <p className="oup-note">{endsNote}</p>
            {cur === "USD" && <p className="oup-note">Prices are in US dollars, converted at Rs {USD_RATE} per dollar.</p>}
          </div>
        </div>
      </div>

      <div className="oup-card">
        <h2 className="oup-h">Add feature packs</h2>
        <p className="oup-note" style={{ margin: "-8px 0 14px" }}>One price per pack: {money(listAddon)} per user per month, with the same period discount.</p>
        {[true, false].map(main => (
          <div key={String(main)}>
            {!main && <div className="oup-lbl" style={{ marginTop: 18 }}>More tools</div>}
            <div className="oup-add">
              {shown.filter(p => p.main === main).map(p => {
                const free = isFree(p)
                const locked = isLocked(p)
                const on = selected.includes(p.code)
                const Icon = ICONS[p.code] || Box
                return (
                  <div key={p.code} className={`oup-a ${free || locked ? "have" : on ? "on" : ""}`} style={{ "--acc": p.color } as React.CSSProperties}>
                    <div className="oup-ai">
                      <span className="oup-ic"><Icon size={20} /></span>
                      <div><div className="n">{p.name}</div><div className="d">{p.short}</div></div>
                    </div>
                    <ul className="oup-in">
                      {p.items.filter(i => !i.only || i.only.includes(businessType)).map(i => (
                        <li key={i.text}><Check size={14} /><span>{i.text}</span></li>
                      ))}
                    </ul>
                    <div className="oup-af">
                      <span className="oup-ap">{free ? "Free" : money(listAddon)}{!free && <span> /user /mo</span>}</span>
                      {free ? (
                        <span className="oup-ab have"><Check size={14} /> Included</span>
                      ) : locked ? (
                        <span className="oup-ab have"><Check size={14} /> Active</span>
                      ) : (
                        <button type="button" className={`oup-ab ${on ? "on" : ""}`} aria-pressed={on} onClick={() => toggle(p.code)}>
                          {on ? <><Check size={14} /> Added</> : <><Plus size={14} /> Add</>}
                        </button>
                      )}
                    </div>
                  </div>
                )
              })}
            </div>
          </div>
        ))}
      </div>

      <div className="oup-card oup-cmp sm">
        {(() => {
          const mine = basePrice("monthly")
          const isNgo = businessType === "ngo"
          const comp = isNgo ? COMPETITORS_NGO : COMPETITORS
          const rows = comp.items.map(c => ({ ...c, pkr: cur === "USD" ? c.usd : competitorPkr(c.usd) }))
          const max = Math.max(mine, ...rows.map(r => r.pkr))
          const maxRow = rows.reduce((m, r) => (r.pkr > m.pkr ? r : m), rows[0])
          const cut = Math.round((1 - mine / maxRow.pkr) * 100)
          return (
            <>
              <div className="oup-lbl">Why OneAccounts{cut > 0 ? ` - up to ${cut}% less than ${maxRow.name}` : ""}</div>
              <div className="r"><span className="nm">OneAccounts</span><div className="tr"><div className="fl" style={{ width: `${Math.max(18, (mine / max) * 100)}%`, background: "var(--primary)" }}>{money(mine)}</div></div></div>
              {rows.map(r => (
                <div className="r" key={r.name} title={r.note}><span className="nm">{r.name}</span><div className="tr"><div className="fl" style={{ width: `${(r.pkr / max) * 100}%`, background: "#8a94a0" }}>about {money(r.pkr)}{r.plusTax ? " + tax" : ""}</div></div></div>
              ))}
              {isNgo ? (
                <p className="oup-note">NGO needs budgets and projects. Zoho Books is shown at the plan with budgeting, per organisation (up to 10 users), US list price. QuickBooks is its entry plan. Odoo is per user, plus tax, and its donor and budget-control setup is extra work. OneAccounts NGO includes donors, projects, budgets and a budget check on every bill. Per month, billed yearly. Checked {comp.asOf}{cur === "PKR" ? `, at Rs ${comp.usdToPkr} per US dollar` : ""}.</p>
              ) : (
                <p className="oup-note">Entry plan, per month, billed yearly. Odoo at the price paid per user, plus tax. Others at US list price. Checked {comp.asOf}{cur === "PKR" ? `, at Rs ${comp.usdToPkr} per US dollar` : ""}.</p>
              )}
            </>
          )
        })()}
      </div>

      <div className="oup-bar">
        <div className="c">{billed.length ? `${billed.length} pack${billed.length > 1 ? "s" : ""} in your order` : "No packs selected yet"}</div>
        <div>Total <b>{money(animTotal)}</b></div>
        <button type="button" className="oup-cta" onClick={goPay} disabled={basePrice(period) === 0}>Continue to payment</button>
      </div>
    </div>
  )
}