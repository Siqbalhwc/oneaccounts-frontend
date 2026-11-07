import InvoiceViewerClient from "@/app/invoice/[id]/InvoiceViewerClient"

// Opens ONE of the signed-in customer's own invoices. The data comes from /api/portal/invoice,
// which checks the sign-in and that the invoice belongs to this customer.
export default async function PortalInvoicePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const safe = /^\d{1,15}$/.test(id) ? id : "0"
  return (
    <>
      <div style={{ background: "#f1f5f9", fontFamily: "Inter, system-ui, sans-serif", padding: "12px 16px 0" }} className="no-print">
        <a href="/portal/home" style={{ color: "#1740c8", fontWeight: 600, fontSize: 14, textDecoration: "none" }}>← Back to my account</a>
      </div>
      <InvoiceViewerClient id={safe} apiUrl={`/api/portal/invoice?id=${safe}`} />
    </>
  )
}
