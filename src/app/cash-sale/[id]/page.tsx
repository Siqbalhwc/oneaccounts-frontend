import type { Metadata } from "next"
import CashSaleViewerClient from "./CashSaleViewerClient"

// The address is a secret: keep it out of search engines and referrers
export const metadata: Metadata = { robots: { index: false, follow: false }, referrer: "no-referrer" }

export default async function CashSalePublicPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  return <CashSaleViewerClient id={id} />
}
