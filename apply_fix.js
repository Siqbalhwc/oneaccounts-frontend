// MULTI-CURRENCY Stage 4A-2 (foreign account balance boxes) - patch for existing files (reads mc4a2_patch.json).
// ALL-OR-NOTHING: every anchor is checked first; if anything differs, NOTHING is changed.
// Safe to run twice (a file that is already patched is skipped). Run from the frontend folder.
const fs = require('fs'), path = require('path')
const root = process.cwd()
const manifest = path.join(__dirname, 'mc4a2_patch.json')
const EDITS = JSON.parse(fs.readFileSync(fs.existsSync(manifest) ? manifest : path.join(root, 'mc4a2_patch.json'), 'utf8'))

const plans = []
let bad = 0
for (const e of EDITS) {
  const p = path.join(root, e.file)
  if (!fs.existsSync(p)) { console.log('MISSING FILE: ' + e.file); bad++; continue }
  const raw = fs.readFileSync(p, 'utf8')
  if (raw.includes(e.done)) { console.log('already patched: ' + e.file); continue }
  const crlf = raw.includes('\r\n')
  let text = crlf ? raw.replace(/\r\n/g, '\n') : raw
  for (const s of e.steps) {
    const want = s.n || 1
    const n = text.split(s.find).length - 1
    if (n !== want) {
      if (s.optional && n === 0) { console.log(`note: skipped an optional wording change in ${e.file} (text differs in your copy; nothing else is affected)`); continue }
      console.log(`ANCHOR PROBLEM in ${e.file}: found ${n} time(s), expected ${want}: ${s.find.trim().slice(0, 70)}`); bad++; continue
    }
    text = text.split(s.find).join(s.put)
  }
  plans.push({ p, file: e.file, out: crlf ? text.replace(/\n/g, '\r\n') : text, raw })
}
if (bad) { console.log('\nNOTHING WAS CHANGED. Send this screen to Claude.'); process.exit(1) }
const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14)
for (const x of plans) {
  fs.writeFileSync(x.p + '.bak_' + stamp, x.raw)
  fs.writeFileSync(x.p, x.out)
  console.log('patched: ' + x.file)
}
console.log('OK')
