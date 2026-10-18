"use client"

import Link from "next/link"
import type { ReactNode } from "react"

// A small, consistent "click to open" link used inside reports.
// When there is nothing to open (href missing) it just shows the text.
export default function DrillLink({
  href,
  title,
  children,
}: {
  href?: string
  title?: string
  children: ReactNode
}) {
  if (!href) return <>{children}</>
  return (
    <Link
      href={href}
      title={title || "Open"}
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
    </Link>
  )
}