"use client"

// GROUP PORTAL - one screen used by Stock, Customer balances and Vendor balances.
// Per-company summary on top, then the full list (search, sort, "show more"). Rows are never merged across companies.
import { useEffect, useState, useCallback, useMemo } from "react"
import { Download, FileSpreadsheet, Printer, Package, Users, Truck, Scale, AlertTriangle, Search } from "lucide-react"
import { fmtMoney } from "@/lib/money"
import { fmtQty } from "@/lib/format-number"
import CurrencyTag from "@/components/CurrencyTag"
import { asOfFor, type AsOfKey } from "@/lib/portalPeriods"
import { exportListExcel, exportListPdf, type ListExportData, type ColFmt } from "@/lib/portalListExport"
import { filterRows, sumField, r2, type ListCompany, type ListKind, type SortKey } from "@/lib/portalLists"
import PageHead from "./PageHead"
import { CompanyFilter, AsOfFilter, type Avail } from "./Filters"

interface Payload { group_name: string; asOf: string; available: Avail[]; failed: string[]; pastDate?: boolean; companies: ListCompany[] }

const niceDate = (s: string) => new Date(s + "T00:00:00").toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" })
const PAGE = 100

const TEXT = {
  stock: {
    title: "Stock", file: "Group-Stock", url: "/api/group/reports/stock",
    sub: "Stock on hand and its value, company by company",
    word: "item", words: "items",
  },
  customer: {
    title: "Customer Balances", file: "Group-Customer-Balances", url: "/api/group/reports/party-balances?kind=customer",
    sub: "What customers owe each company, from the customer ledgers",
    word: "customer", words: "customers",
  },
  supplier: {
    title: "Vendor Balances", file: "Group-Vendor-Balances", url: "/api/group/reports/party-balances?kind=supplier",
    sub: "What each company owes its vendors, from the vendor ledgers",
    word: "vendor", words: "vendors",
  },
} as const

const LR_CSS = `
.lr-cards{display:none}
.lr-card{border:1px solid var(--border);border-radius:10px;padding:10px 12px;margin-bottom:10px;color:var(--text)}
.lr-card.comb{background:color-mix(in srgb,var(--primary) 6%,var(--card));border-color:var(--border-strong,var(--border))}
.lr-card .nm{font-weight:800;font-size:14px;margin-bottom:6px;overflow-wrap:anywhere}
.lr-card .kv{display:flex;justify-content:space-between;gap:12px;font-size:13px;padding:2px 0;font-variant-numeric:tabular-nums}
.lr-card .kv span:first-child{color:var(--text-muted)}
.lr-detail td.lbl{min-width:0}
@media (max-width:640px){
  .lr-cards{display:block}
  .lr-sumtable{display:none}
  .lr-detail td,.lr-detail th{padding-left:8px;padding-right:8px}
}
`

const Money = ({ v }: { v: number }) => <span className={v < 0 ? "gp-neg" : ""}>{fmtMoney(v)}</span>

export default function ListReportView({ kind }: { kind: ListKind }) {
  const T = TEXT[kind]
  const [preset, setPreset] = useState<AsOfKey>("today")
  const [custom, setCustom] = useState(asOfFor("today"))
  const [company, setCompany] = useState("all")
  const [data, setData] = useState<Payload | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState("")
  const [search, setSearch] = useState("")
  const [sort, setSort] = useState<SortKey>("amount")
  const [shown, setShown] = useState(PAGE)

  const asOf = useMemo(() => (preset === "custom" ? custom : asOfFor(preset)), [preset, custom])

  const load = useCallback(async () => {
    if (!asOf) { setError("Choose a valid date."); setLoading(false); return }
    setLoading(true); setError("")
    const qs = new URLSearchParams({ company, asOf })
    const sep = T.url.includes("?") ? "&" : "?"
    const res = await fetch(`${T.url}${sep}${qs.toString()}`, { cache: "no-store" })
    if (res.status === 401) { window.location.href = "/group/login"; return }
    const json = await res.json().catch(() => ({}))
    if (!res.ok) { setError(json.error || "Could not load the report"); if (res.status === 403) setCompany("all") }
    else setData(json)
    setLoading(false)
  }, [company, asOf, T.url])

  useEffect(() => { load() }, [load])
  useEffect(() => { setShown(PAGE) }, [search, sort, company, asOf])

  const companies = data?.companies || []
  const multi = companies.length > 1
  const allRows = useMemo(() => companies.flatMap(c => c.rows), [companies])
  const rows = useMemo(() => filterRows(allRows, search, sort), [allRows, search, sort])
  const listed = rows.slice(0, shown)
  const listedTotal = r2(rows.reduce((a, r) => a + r.amount, 0))
  const searching = search.trim() !== ""

  const stock = kind === "stock"
  const note = stock
    ? (data?.pastDate
        ? "Quantities are counted up to the chosen date. Value uses each product's CURRENT cost price, because the system keeps no cost history."
        : "Same figures as each company's Products page: opening quantity plus all stock movements, multiplied by the cost price.")
    : kind === "customer"
      ? "Balance of every customer ledger on the chosen date. Positive = the customer owes the company. Negative = the customer has paid in advance or overpaid. Zero balances are not listed."
      : "Balance of every vendor ledger on the chosen date. Positive = the company owes the vendor. Negative = the company has paid in advance or overpaid. Zero balances are not listed."
  const notes = [note, "Customers, vendors and products are listed separately for each company and are never merged."]

  const buildExport = (): ListExportData | null => {
    if (!data) return null
    const sumFmt: ColFmt[] = stock ? ["text", "qty", "money", "money", "money"] : ["text", "qty", "money", "money", "money"]
    const sumHead = stock
      ? ["Company", "Items in stock", "Stock value", "Books Inventory", "Difference"]
      : ["Company", T.words[0].toUpperCase() + T.words.slice(1) + " with balance", "Owing", "In credit", "Net"]
    const sumRows: (string | number)[][] = companies.map(c => stock
      ? [c.name, c.summary.in_stock, c.summary.stock_value, c.summary.books_value, c.summary.difference]
      : [c.name, c.summary.parties, c.summary.owing, c.summary.credit, c.summary.net])
    if (multi) sumRows.push(stock
      ? ["Combined", sumField(companies, "in_stock"), sumField(companies, "stock_value"), sumField(companies, "books_value"), sumField(companies, "difference")]
      : ["Combined", sumField(companies, "parties"), sumField(companies, "owing"), sumField(companies, "credit"), sumField(companies, "net")])
    return {
      groupName: data.group_name, title: T.title, subtitle: `As of ${niceDate(data.asOf)}`,
      fileBase: `${T.file}-${data.asOf}`,
      summaryHead: sumHead, summaryRows: sumRows, summaryFmt: sumFmt,
      detailHead: stock ? ["Company", "Code", "Product", "Category", "Unit", "Quantity", "Cost price", "Value"] : ["Company", "Code", "Name", "Balance"],
      detailFmt: stock ? ["text", "text", "text", "text", "text", "qty", "money", "money"] : ["text", "text", "text", "money"],
      detailRows: allRows.map(r => stock ? [r.company, r.code, r.name, r.category, r.unit, r.qty, r.cost, r.amount] : [r.company, r.code, r.name, r.amount]),
      notes,
    }
  }
  const exp = buildExport()

  const totalStock = sumField(companies, "stock_value")
  const totalBooks = sumField(companies, "books_value")
  const totalDiff = sumField(companies, "difference")
  const totalNeg = sumField(companies, "negative")

  return (
    <div>
      <style>{LR_CSS}</style>
      <PageHead
        title={T.title}
        subtitle={data ? <>As of {niceDate(data.asOf)} &middot; {multi ? "all selected companies" : companies[0]?.name}</> : T.sub}
        actions={exp ? (
          <>
            <button className="gp-btn gp-btn-secondary gp-btn-sm" onClick={() => exportListPdf(exp)}><Download size={14} /> PDF</button>
            <button className="gp-btn gp-btn-secondary gp-btn-sm" onClick={() => exportListExcel(exp)}><FileSpreadsheet size={14} /> Excel</button>
            <button className="gp-btn gp-btn-secondary gp-btn-sm" onClick={() => window.print()}><Printer size={14} /> Print</button>
          </>
        ) : null}
      />

      <div className="gp-card gp-filter gp-noprint" style={{ padding: 16 }}>
        <CompanyFilter available={data?.available || []} company={company} onChange={setCompany} />
        <AsOfFilter preset={preset} onPreset={setPreset} custom={custom} onCustom={setCustom} />
        <div className="note">{note}</div>
      </div>

      {error && <div className="gp-msg gp-msg-err" style={{ marginBottom: 16 }}>{error}</div>}
      {data && data.failed.length > 0 && (
        <div className="gp-msg gp-msg-warn" style={{ marginBottom: 16 }}>Could not read: {data.failed.join(", ")}. The report leaves these out.</div>
      )}

      {loading && !data ? (
        <div style={{ display: "grid", gap: 14 }}>
          <div className="gp-skel" style={{ height: 96 }} /><div className="gp-skel" style={{ height: 360 }} />
        </div>
      ) : data ? (
        <div style={{ opacity: loading ? 0.6 : 1, transition: "opacity .2s" }}>
          <div className="gp-kpis">
            {stock ? (
              <>
                <div className="gp-kpi info"><div className="top"><span className="lbl">Stock value</span><span className="ico"><Package size={17} /></span></div><div className="val"><CurrencyTag /><span>{fmtMoney(totalStock)}</span></div></div>
                <div className="gp-kpi link"><div className="top"><span className="lbl">Items in stock</span><span className="ico"><Package size={17} /></span></div><div className="val"><span>{sumField(companies, "in_stock")}</span></div><div className="sub">of {sumField(companies, "products")} products</div></div>
                <div className="gp-kpi warn"><div className="top"><span className="lbl">Books Inventory</span><span className="ico"><Scale size={17} /></span></div><div className="val"><CurrencyTag /><span>{fmtMoney(totalBooks)}</span></div><div className="sub">Inventory account in the accounts</div></div>
                <div className={`gp-kpi ${Math.abs(totalDiff) < 1 ? "ok" : "bad"}`}><div className="top"><span className="lbl">Stock minus books</span><span className="ico"><AlertTriangle size={17} /></span></div><div className="val"><CurrencyTag /><Money v={totalDiff} /></div><div className="sub">{totalNeg > 0 ? `${totalNeg} item(s) below zero` : "stock list vs accounts"}</div></div>
              </>
            ) : (
              <>
                <div className={`gp-kpi ${kind === "customer" ? "ok" : "warn"}`}><div className="top"><span className="lbl">{kind === "customer" ? "Net receivable" : "Net payable"}</span><span className="ico">{kind === "customer" ? <Users size={17} /> : <Truck size={17} />}</span></div><div className="val"><CurrencyTag /><Money v={sumField(companies, "net")} /></div></div>
                <div className="gp-kpi info"><div className="top"><span className="lbl">{kind === "customer" ? "Customers owing" : "Owed to vendors"}</span><span className="ico">{kind === "customer" ? <Users size={17} /> : <Truck size={17} />}</span></div><div className="val"><CurrencyTag /><Money v={sumField(companies, "owing")} /></div></div>
                <div className="gp-kpi link"><div className="top"><span className="lbl">{kind === "customer" ? "Customers in credit" : "Vendors in credit"}</span><span className="ico"><Scale size={17} /></span></div><div className="val"><CurrencyTag /><Money v={sumField(companies, "credit")} /></div><div className="sub">paid in advance or overpaid</div></div>
                <div className="gp-kpi info"><div className="top"><span className="lbl">{T.words[0].toUpperCase() + T.words.slice(1)} with a balance</span><span className="ico"><Users size={17} /></span></div><div className="val"><span>{sumField(companies, "parties")}</span></div></div>
              </>
            )}
          </div>

          <div className="gp-card" style={{ padding: 14 }}>
            <div className="lr-cards">
              {[...companies.map(c => ({ id: c.id, name: c.name, sm: c.summary, comb: false })),
                ...(multi ? [{ id: "combined", name: "Combined", comb: true, sm: stock
                  ? { in_stock: sumField(companies, "in_stock"), stock_value: totalStock, books_value: totalBooks, difference: totalDiff }
                  : { parties: sumField(companies, "parties"), owing: sumField(companies, "owing"), credit: sumField(companies, "credit"), net: sumField(companies, "net") } }] : [])
              ].map(c => (
                <div key={c.id} className={`lr-card ${c.comb ? "comb" : ""}`}>
                  <div className="nm">{c.name}</div>
                  {stock ? (<>
                    <div className="kv"><span>Items in stock</span><span>{c.sm.in_stock}</span></div>
                    <div className="kv"><span>Stock value</span><Money v={c.sm.stock_value} /></div>
                    <div className="kv"><span>Books Inventory</span><Money v={c.sm.books_value} /></div>
                    <div className="kv"><span>Difference</span><Money v={c.sm.difference} /></div>
                  </>) : (<>
                    <div className="kv"><span>{T.words[0].toUpperCase() + T.words.slice(1)}</span><span>{c.sm.parties}</span></div>
                    <div className="kv"><span>Owing</span><Money v={c.sm.owing} /></div>
                    <div className="kv"><span>In credit</span><Money v={c.sm.credit} /></div>
                    <div className="kv"><span>Net</span><Money v={c.sm.net} /></div>
                  </>)}
                </div>
              ))}
            </div>
            <div className="gp-scroll-y lr-sumtable" style={{ maxHeight: "none" }}>
              <table className="gp-rt">
                <thead>
                  <tr>
                    <th>Company</th>
                    {stock ? (<><th>Items in stock</th><th>Stock value</th><th>Books Inventory</th><th>Difference</th></>)
                           : (<><th>{T.words[0].toUpperCase() + T.words.slice(1)}</th><th>Owing</th><th>In credit</th><th>Net</th></>)}
                  </tr>
                </thead>
                <tbody>
                  {companies.map(c => (
                    <tr key={c.id} className="line">
                      <td className="lbl" style={{ paddingLeft: 12 }}>{c.name}</td>
                      {stock ? (<>
                        <td className="num">{c.summary.in_stock}</td><td className="num"><Money v={c.summary.stock_value} /></td>
                        <td className="num"><Money v={c.summary.books_value} /></td><td className="num"><Money v={c.summary.difference} /></td>
                      </>) : (<>
                        <td className="num">{c.summary.parties}</td><td className="num"><Money v={c.summary.owing} /></td>
                        <td className="num"><Money v={c.summary.credit} /></td><td className="num"><Money v={c.summary.net} /></td>
                      </>)}
                    </tr>
                  ))}
                  {multi && (
                    <tr className="tot">
                      <td className="lbl" style={{ paddingLeft: 12 }}>Combined</td>
                      {stock ? (<>
                        <td className="num">{sumField(companies, "in_stock")}</td><td className="num"><Money v={totalStock} /></td>
                        <td className="num"><Money v={totalBooks} /></td><td className="num"><Money v={totalDiff} /></td>
                      </>) : (<>
                        <td className="num">{sumField(companies, "parties")}</td><td className="num"><Money v={sumField(companies, "owing")} /></td>
                        <td className="num"><Money v={sumField(companies, "credit")} /></td><td className="num"><Money v={sumField(companies, "net")} /></td>
                      </>)}
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            {stock && Math.abs(totalDiff) >= 1 && (
              <div className="gp-muted" style={{ fontSize: 12, marginTop: 10 }}>
                A difference between the stock list and the Inventory account can come from stock entered without an accounting entry, or from changes to cost prices. It is shown so you can look into it; nothing is adjusted here.
              </div>
            )}
          </div>

          <div className="gp-card" style={{ padding: 14 }}>
            <div className="gp-noprint" style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center", marginBottom: 12 }}>
              <div style={{ position: "relative", flex: "1 1 220px", minWidth: 0 }}>
                <Search size={15} style={{ position: "absolute", left: 11, top: 12, color: "var(--text-muted)" }} />
                <input className="gp-input" style={{ width: "100%", paddingLeft: 32, boxSizing: "border-box" }} value={search}
                  onChange={e => setSearch(e.target.value)} placeholder={stock ? "Search product, code or category" : `Search ${T.word} name or code`} />
              </div>
              <button className={`gp-chip ${sort === "amount" ? "active" : ""}`} onClick={() => setSort("amount")}>Largest first</button>
              <button className={`gp-chip ${sort === "name" ? "active" : ""}`} onClick={() => setSort("name")}>Name A-Z</button>
            </div>
            <div className="gp-muted" style={{ fontSize: 12, marginBottom: 8 }}>
              {rows.length === 0 ? `No ${T.words} to show.` : <>{searching ? `${rows.length} of ${allRows.length} ${T.words} match` : `${rows.length} ${rows.length === 1 ? T.word : T.words}`} &middot; total {fmtMoney(listedTotal)}</>}
            </div>
            {rows.length > 0 && (
              <div className="gp-scroll-y">
                <table className="gp-rt lr-detail">
                  <thead>
                    <tr>
                      <th style={{ textAlign: "left" }}>{stock ? "Product" : "Name"}</th>
                      {stock ? (<><th>Quantity</th><th>Value</th></>) : <th>Balance</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {listed.map(r => (
                      <tr key={r.key} className="line">
                        <td className="lbl" style={{ paddingLeft: 12 }}>
                          {r.code && <span className="code">{r.code}</span>}{r.name}
                          {(() => {
                            const sub = [multi ? r.company : "", stock ? r.category : "", stock ? r.unit : "", stock ? `Cost ${fmtMoney(r.cost)}` : ""].filter(Boolean).join(" · ")
                            return sub ? <div className="gp-muted" style={{ fontSize: 11 }}>{sub}</div> : null
                          })()}
                        </td>
                        {stock ? (<>
                          <td className="num"><span className={r.qty < 0 ? "gp-neg" : ""}>{fmtQty(r.qty)}</span></td>
                          <td className="num"><Money v={r.amount} /></td>
                        </>) : <td className="num"><Money v={r.amount} /></td>}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {rows.length > shown && (
              <div style={{ textAlign: "center", marginTop: 12 }} className="gp-noprint">
                <button className="gp-btn gp-btn-secondary gp-btn-sm" onClick={() => setShown(s => s + PAGE)}>Show {Math.min(PAGE, rows.length - shown)} more ({rows.length - shown} not shown)</button>
              </div>
            )}
            {notes.slice(1).map((n, i) => <div key={i} className="gp-muted" style={{ fontSize: 12, marginTop: 10 }}>{n}</div>)}
          </div>
        </div>
      ) : null}
    </div>
  )
}
