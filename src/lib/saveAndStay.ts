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

// True only while focusFirstField() is moving the cursor (the focus event fires synchronously inside el.focus()).
let programmaticFocus = false

/**
 * Search boxes that open a dropdown on focus use this, so the list opens when the USER
 * clicks or tabs into the box, but not when the form puts the cursor there after a save
 * (an open list would hide the fresh form).
 */
export function isProgrammaticFocus(): boolean {
  return programmaticFocus
}

/**
 * Puts the cursor in the field marked data-first-field (after React re-renders).
 * The marker may be on the input itself, or on a wrapper around a picker - then the
 * first input (or the picker's button) inside the wrapper gets the cursor.
 */
export function focusFirstField(): void {
  if (typeof window === "undefined") return
  window.setTimeout(() => {
    const host = document.querySelector<HTMLElement>("[data-first-field]")
    if (!host) return
    const el = host.matches("input, textarea, select, button")
      ? host
      : host.querySelector<HTMLElement>("input, textarea, select, button")
    if (!el) return
    programmaticFocus = true
    try { el.focus() } finally { programmaticFocus = false }
    window.scrollTo({ top: 0, behavior: "smooth" })
  }, 60)
}
