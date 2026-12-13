// Urdu / any-language PDFs: after every "new jsPDF(...)" add enableUnicodeText(doc), plus the import.
// Also preloads the PDF font from the dashboard layout.
// All-or-nothing: every file is checked first, backups (.bak_) are made, safe to run twice.
const fs = require("fs")
const path = require("path")
const root = process.cwd()

const need = ["src/lib/pdf/unicodeText.ts", "src/lib/pdf/fontPreload.ts", "public/fonts/NotoNaskhArabic.ttf"]
for (const n of need) {
  if (!fs.existsSync(path.join(root, n))) {
    console.log("STOPPED: missing " + n + " - unpack the zip into the frontend folder first. Nothing changed."); process.exit(1)
  }
}

const pdfDir = path.join(root, "src/lib/pdf")
if (!fs.existsSync(pdfDir)) { console.log("STOPPED: run this from the frontend folder. Nothing changed."); process.exit(1) }
const targets = fs.readdirSync(pdfDir)
  .filter(f => f.endsWith(".ts") && f !== "unicodeText.ts" && f !== "fontPreload.ts")
  .map(f => ({ file: "src/lib/pdf/" + f, imp: "./unicodeText" }))
for (const f of ["src/lib/portalExport.ts", "src/lib/portalListExport.ts"]) {
  if (fs.existsSync(path.join(root, f))) targets.push({ file: f, imp: "./pdf/unicodeText" })
}

const plan = []
for (const t of targets) {
  const p = path.join(root, t.file)
  const text = fs.readFileSync(p, "utf8")
  const total = (text.match(/new jsPDF\(/g) || []).length
  if (total === 0) continue
  if (text.indexOf("enableUnicodeText(") !== -1) { console.log("Already applied: " + t.file); continue }
  const re = /^([ \t]*)(?:const|let)\s+(\w+)\s*=\s*new jsPDF\(/gm
  const inserts = []
  let m
  while ((m = re.exec(text)) !== null) {
    let i = m.index + m[0].length, depth = 1
    while (i < text.length && depth > 0) { const c = text[i]; if (c === "(") depth++; else if (c === ")") depth--; i++ }
    if (depth !== 0) { console.log("STOPPED: unbalanced brackets in " + t.file + ". Nothing changed."); process.exit(1) }
    let eol = text.indexOf("\n", i); if (eol === -1) eol = text.length
    const rest = text.slice(i, eol).replace(/\r$/, "").trim()
    if (rest !== "" && rest !== ";") { console.log("STOPPED: unexpected code after new jsPDF in " + t.file + ": " + rest.slice(0, 60) + ". Nothing changed."); process.exit(1) }
    inserts.push({ at: eol, indent: m[1], name: m[2] })
  }
  if (inserts.length !== total) { console.log("STOPPED: " + t.file + " has " + total + " 'new jsPDF' but only " + inserts.length + " are in the expected form. Nothing changed."); process.exit(1) }
  const impRe = /^.*from\s+["']jspdf["'].*$/m
  const im = impRe.exec(text)
  if (!im) { console.log("STOPPED: no jspdf import line found in " + t.file + ". Nothing changed."); process.exit(1) }
  const eolStyle = text.indexOf("\r\n") !== -1 ? "\r\n" : "\n"
  let out = text
  for (const ins of inserts.slice().reverse()) {
    out = out.slice(0, ins.at) + eolStyle + ins.indent + "enableUnicodeText(" + ins.name + ")" + out.slice(ins.at)
  }
  const imEnd = im.index + im[0].length
  out = out.slice(0, imEnd) + eolStyle + 'import { enableUnicodeText } from "' + t.imp + '"' + out.slice(imEnd)
  plan.push({ p, text, out, file: t.file, n: inserts.length })
}

// dashboard layout: preload the font
const layoutFile = "src/components/dashboard/DashboardLayoutClient.tsx"
const lp = path.join(root, layoutFile)
if (!fs.existsSync(lp)) { console.log("STOPPED: " + layoutFile + " not found. Nothing changed."); process.exit(1) }
const lt = fs.readFileSync(lp, "utf8")
const preloadLine = 'import "@/lib/pdf/fontPreload"'
if (lt.indexOf(preloadLine) === -1) {
  const anchor = 'import QueryProvider from "@/components/QueryProvider"'
  const cnt = lt.split(anchor).length - 1
  if (cnt !== 1) { console.log("STOPPED: expected 1 anchor in " + layoutFile + " but found " + cnt + ". Nothing changed."); process.exit(1) }
  const eolStyle = lt.indexOf("\r\n") !== -1 ? "\r\n" : "\n"
  plan.push({ p: lp, text: lt, out: lt.replace(anchor, anchor + eolStyle + preloadLine), file: layoutFile, n: 1 })
} else {
  console.log("Already applied: " + layoutFile)
}

const stamp = new Date().toISOString().replace(/[-:T]/g, "").slice(0, 12)
for (const x of plan) {
  fs.writeFileSync(x.p + ".bak_" + stamp, x.text)
  fs.writeFileSync(x.p, x.out)
  console.log("Updated: " + x.file + " (" + x.n + ")")
}
console.log("Done. Files changed: " + plan.length)
