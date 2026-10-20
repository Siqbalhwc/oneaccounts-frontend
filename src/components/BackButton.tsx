"use client"

import { CSSProperties } from "react"
import { useRouter } from "next/navigation"
import { ArrowLeft } from "lucide-react"
import { useBreadcrumbContext } from "@/contexts/BreadcrumbContext"

interface BackButtonProps {
  /** Used only when there is no earlier step in the trail. */
  fallbackHref?: string
  className?: string
  style?: CSSProperties
  title?: string
  /** Optional text next to the arrow, e.g. "Back". */
  label?: string
}

/**
 * The one standard back arrow. Goes one step back along the breadcrumb trail
 * (the page the user really came from). If there is no trail it uses
 * fallbackHref, and finally the browser's back.
 */
export default function BackButton({
  fallbackHref,
  className = "oa-btn oa-btn-outline",
  style,
  title = "Back",
  label,
}: BackButtonProps) {
  const router = useRouter()
  const { backHref } = useBreadcrumbContext()
  const target = backHref || fallbackHref

  return (
    <button
      type="button"
      className={className}
      style={style}
      title={title}
      aria-label={title}
      onClick={() => (target ? router.push(target) : router.back())}
    >
      <ArrowLeft size={16} />
      {label ? ` ${label}` : null}
    </button>
  )
}
