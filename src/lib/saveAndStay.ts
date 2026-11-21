// Shared "Save and stay" helpers - one behaviour for every create form.
// After a NEW record is saved: show the green message, clear the form,
// move the cursor to the first field. Edit mode is not affected.

/** CUST-007 -> CUST-008 (keeps the same digit width). Falls back to prefix + 001. */
export function nextCodeFrom(savedCode: string | null | undefined, prefix: string): string {
  const m = String(savedCode || "").match(new RegExp("^" + prefix.replace(/[-/\\^$*+?.()|[\]{}]/g, "\\$&") + "(\\d+)$"))
  if (!m) return prefix + "001"
  const width = Math.max(3, m[1].length)
  return prefix + String(parseInt(m[1], 10) + 1).padStart(width, "0")
}

/** Puts the cursor in the field marked data-first-field (after React re-renders). */
export function focusFirstField(): void {
  if (typeof window === "undefined") return
  window.setTimeout(() => {
    const el = document.querySelector<HTMLInputElement>("[data-first-field]")
    if (el) {
      el.focus()
      window.scrollTo({ top: 0, behavior: "smooth" })
    }
  }, 60)
}
