"use client"

import type { ReactNode } from "react"

// Used on the "Opening Balance" row of a ledger. Opens the same ledger for the period BEFORE the
// start date in a NEW tab, so the screen you are looking at stays exactly as it is.
// When there is nothing to open (href missing) it just shows the text.
export default function OpeningDrillLink({ href, children }: { href?: string; children: ReactNode }) {
  if (!href) return <>{children}</>
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      title="See what makes up this opening balance"
      onClick={(e) => e.stopPropagation()}
      style={{
        color: "inherit",
        textDecoration: "underline",
        textDecorationStyle: "dotted",
        textUnderlineOffset: 3,
        cursor: "pointer",
      }}
    >
      {children}
    </a>
  )
}
