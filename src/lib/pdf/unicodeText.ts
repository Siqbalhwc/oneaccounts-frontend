// Automatic Urdu / Arabic / any-language text for PDFs.
//
// jsPDF's built-in fonts (helvetica etc.) can only draw Latin letters, so Urdu, Arabic, Hindi, Chinese ...
// print as unusual characters. enableUnicodeText(doc) fixes that for the whole document, with no change to the
// code that draws the PDF:
//   - English / Latin text is left exactly as it was (still real, selectable PDF text).
//   - Any text that contains a character helvetica cannot draw is drawn by the browser (which joins the
//     letters and handles right-to-left correctly) and placed in the PDF as a sharp image.
//   - Widths and line wrapping of such text are measured the same way, so tables and wrapped notes line up.
// Call it once, straight after `new jsPDF(...)`.
import { textDates } from "@/lib/dates"
import type jsPDF from "jspdf"

// Greek, Cyrillic, Armenian, Hebrew, Arabic/Urdu/Persian, Indic, Thai, Georgian, CJK, Hangul, ... (surrogate pairs too).
// General punctuation, currency signs and Latin letters are NOT included: jsPDF already handles those.
const NEEDS_UNICODE = /[\u0370-\u1FFF\u2C00-\uFDFF\uFE70-\uFEFE\uFF00-\uFFEF\uD800-\uDFFF]/
const RTL_CHAR = /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFE]/
const LATIN_LETTER = /[A-Za-z\u00C0-\u024F]/

const FONT_FAMILY = "OAArabic"
const FONT_URL = "/fonts/NotoNaskhArabic.ttf"
// Only the Arabic-script block comes from our bundled font; Latin letters and digits use the normal sans fonts.
const FONT_RANGE = "U+0600-06FF, U+0750-077F, U+08A0-08FF, U+FB50-FDFF, U+FE70-FEFF"
const FONT_STACK = `"${FONT_FAMILY}", Helvetica, Arial, "Segoe UI", Tahoma, "Noto Sans", sans-serif`

const SCALE = 4 // canvas pixels per PDF point (4 = about 290 dpi, crisp when printed)

export function needsUnicode(s: unknown): boolean {
  return typeof s === "string" && NEEDS_UNICODE.test(s)
}

let fontsReady: Promise<void> | null = null
/** Loads the bundled Urdu/Arabic font. Safe to call many times; resolves even if loading fails (system fonts are the fallback). */
export function unicodeFontsReady(): Promise<void> {
  if (typeof window === "undefined" || typeof FontFace === "undefined" || typeof document === "undefined") {
    return Promise.resolve()
  }
  if (!fontsReady) {
    fontsReady = (async () => {
      try {
        const face = new FontFace(FONT_FAMILY, `url(${FONT_URL})`, {
          weight: "400 700",
          unicodeRange: FONT_RANGE,
        } as FontFaceDescriptors)
        await face.load()
        document.fonts.add(face)
      } catch {
        /* keep going with system fonts */
      }
    })()
  }
  return fontsReady
}

let _ctx: CanvasRenderingContext2D | null | undefined
function measureCtx(): CanvasRenderingContext2D | null {
  if (_ctx !== undefined) return _ctx
  try {
    if (typeof document === "undefined") { _ctx = null; return _ctx }
    const c = document.createElement("canvas") as HTMLCanvasElement
    _ctx = c.getContext("2d")
  } catch {
    _ctx = null
  }
  return _ctx
}

function fontString(sizePx: number, bold: boolean, italic: boolean): string {
  return `${italic ? "italic " : ""}${bold ? "700" : "400"} ${sizePx}px ${FONT_STACK}`
}

function isRtl(s: string): boolean {
  for (const ch of s) {
    if (RTL_CHAR.test(ch)) return true
    if (LATIN_LETTER.test(ch)) return false
  }
  return false
}

interface Rendered { dataUrl: string; adv: number; padL: number; top: number; wpx: number; hpx: number }
const cache = new Map<string, Rendered>()

function render(text: string, sizePt: number, bold: boolean, italic: boolean, color: string): Rendered | null {
  const key = `${sizePt}|${bold ? 1 : 0}${italic ? 1 : 0}|${color}|${text}`
  const hit = cache.get(key)
  if (hit) return hit
  try {
    const canvas = document.createElement("canvas") as HTMLCanvasElement
    const ctx = canvas.getContext("2d")
    if (!ctx) return null
    const sizePx = sizePt * SCALE
    ctx.font = fontString(sizePx, bold, italic)
    ;(ctx as any).direction = isRtl(text) ? "rtl" : "ltr"
    const m = ctx.measureText(text)
    const adv = m.width
    const asc = Math.max(m.actualBoundingBoxAscent || 0, sizePx * 0.8)
    const desc = Math.max(m.actualBoundingBoxDescent || 0, sizePx * 0.3)
    const padL = Math.ceil(Math.max(0, m.actualBoundingBoxLeft || 0)) + 2
    const right = Math.max(adv, m.actualBoundingBoxRight || 0)
    const top = Math.ceil(asc) + 2
    const wpx = Math.ceil(right) + padL + 2
    const hpx = top + Math.ceil(desc) + 2
    canvas.width = wpx
    canvas.height = hpx
    const c2 = canvas.getContext("2d")!
    c2.font = fontString(sizePx, bold, italic)
    ;(c2 as any).direction = isRtl(text) ? "rtl" : "ltr"
    c2.textAlign = "left"
    c2.textBaseline = "alphabetic"
    c2.fillStyle = color
    c2.fillText(text, padL, top)
    const out: Rendered = { dataUrl: canvas.toDataURL("image/png"), adv, padL, top, wpx, hpx }
    if (cache.size > 600) cache.clear()
    cache.set(key, out)
    return out
  } catch {
    return null
  }
}

function widthPx(text: string, sizePx: number, bold: boolean, italic: boolean): number {
  const ctx = measureCtx()
  if (!ctx) return 0
  ctx.font = fontString(sizePx, bold, italic)
  ;(ctx as any).direction = isRtl(text) ? "rtl" : "ltr"
  return ctx.measureText(text).width
}

function styleOf(d: any): { bold: boolean; italic: boolean } {
  let s = ""
  try { s = String(d.getFont?.()?.fontStyle ?? "") } catch { /* ignore */ }
  return { bold: /bold/i.test(s), italic: /italic|oblique/i.test(s) }
}

function colorOf(d: any): string {
  try {
    const c = d.getTextColor?.()
    if (typeof c === "string" && c) return c.startsWith("#") ? c : `#${c}`
    if (Array.isArray(c) && c.length >= 3) return `rgb(${c[0]},${c[1]},${c[2]})`
  } catch { /* ignore */ }
  return "#000000"
}

export function enableUnicodeText(doc: jsPDF): jsPDF {
  const d = doc as any
  if (!d || d.__oaUnicode) return doc
  d.__oaUnicode = true
  void unicodeFontsReady()

  const origText = d.text.bind(d)
  const origWidth = d.getTextWidth.bind(d)
  const origUnit = d.getStringUnitWidth.bind(d)
  const origSplit = d.splitTextToSize.bind(d)
  const k = (): number => d.internal.scaleFactor || 1
  // One date format in every PDF. Done for measuring and wrapping too, so columns still fit.
  const fix = (t: any): any => Array.isArray(t) ? t.map(fix) : typeof t === "string" ? textDates(t) : t

  d.getTextWidth = (input: any) => {
    const text = fix(input)
    if (needsUnicode(text) && measureCtx()) {
      const { bold, italic } = styleOf(d)
      return widthPx(text, d.getFontSize() * SCALE, bold, italic) / SCALE / k()
    }
    return origWidth(text)
  }

  d.getStringUnitWidth = (input: any, options?: any) => {
    const text = fix(input)
    if (needsUnicode(text) && measureCtx()) {
      const { bold, italic } = styleOf(d)
      return widthPx(text, 100, bold, italic) / 100
    }
    return origUnit(text, options)
  }

  d.splitTextToSize = (input: any, maxWidth: number, options?: any) => {
    const text = fix(input)
    const parts: string[] = Array.isArray(text) ? text.map(String) : [String(text)]
    if (!parts.some(needsUnicode) || !measureCtx()) return origSplit(text, maxWidth, options)
    const { bold, italic } = styleOf(d)
    const sizePt = (options && options.fontSize) || d.getFontSize()
    const fits = (s: string) => widthPx(s, sizePt * SCALE, bold, italic) / SCALE / k() <= maxWidth
    const out: string[] = []
    for (const para of parts.join("\n").split(/\r?\n/)) {
      if (!needsUnicode(para)) { out.push(...(origSplit(para, maxWidth, options) as string[])); continue }
      let line = ""
      for (const word of para.split(/\s+/).filter(Boolean)) {
        const trial = line ? line + " " + word : word
        if (!line || fits(trial)) line = trial
        else { out.push(line); line = word }
      }
      out.push(line)
    }
    return out
  }

  d.text = (input: any, x: any, y: any, options?: any, transform?: any) => {
    const text = fix(input)
    const lines: string[] = Array.isArray(text) ? text.map(String) : [String(text)]
    if (typeof x !== "number" || typeof y !== "number" || !lines.some(needsUnicode) || !measureCtx()) {
      return origText(text, x, y, options, transform)
    }
    const opt = options || {}
    const sizePt: number = d.getFontSize()
    const { bold, italic } = styleOf(d)
    const color = colorOf(d)
    const kk = k()
    let all = lines
    if (opt.maxWidth) all = d.splitTextToSize(lines.join("\n"), opt.maxWidth)
    const lhFactor = typeof d.getLineHeightFactor === "function" ? d.getLineHeightFactor() : 1.15
    const lh = (lhFactor * sizePt) / kk
    const align: string = opt.align || "left"
    const baseline: string = opt.baseline || "alphabetic"
    all.forEach((line, i) => {
      const ly = y + i * lh
      if (!needsUnicode(line)) {
        const o = { ...opt }
        delete o.maxWidth
        origText(line, x, ly, o)
        return
      }
      const r = render(line, sizePt, bold, italic, color)
      if (!r) { origText(line, x, ly, opt); return }
      const wU = r.wpx / SCALE / kk
      const hU = r.hpx / SCALE / kk
      const padU = r.padL / SCALE / kk
      const advU = r.adv / SCALE / kk
      let ix = x - padU
      if (align === "center") ix = x - advU / 2 - padU
      else if (align === "right") ix = x - advU - padU
      const baseU = r.top / SCALE / kk // distance from image top to the text baseline
      let iy = ly - baseU
      if (baseline === "top") iy = ly
      else if (baseline === "middle") iy = ly - hU / 2
      else if (baseline === "bottom") iy = ly - hU
      d.addImage(r.dataUrl, "PNG", ix, iy, wU, hU, "oa|" + sizePt + "|" + (bold ? "b" : "") + (italic ? "i" : "") + "|" + color + "|" + line, "FAST")
    })
    return d
  }

  return doc
}
