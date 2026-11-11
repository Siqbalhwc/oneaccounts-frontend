import InvoiceViewerClient from "@/app/invoice/[id]/InvoiceViewerClient"

// Opens ONE of the signed-in customer's own invoices. The data comes from /api/portal/invoice,
// which checks the sign-in and that the invoice belongs to this customer.
export default async function PortalInvoicePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const safe = /^\d{1,15}$/.test(id) ? id : "0"
  return (
    <>
      <div
        style={{ background: "linear-gradient(135deg, #0B0A5C, #17169E)", fontFamily: "Inter, system-ui, sans-serif", padding: "12px 16px", boxShadow: "0 4px 16px rgba(11,10,92,.25)" }}
        className="no-print"
      >
        <a href="/portal/home" style={{ color: "#fff", fontWeight: 700, fontSize: 14, textDecoration: "none", display: "inline-flex", alignItems: "center", minHeight: 44 }}>← Back to my account</a>
      </div>
      <InvoiceViewerClient id={safe} apiUrl={`/api/portal/invoice?id=${safe}`} />
    </>
  )
}
