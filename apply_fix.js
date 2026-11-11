// MULTI-CURRENCY Stage 1 - small patch for three existing files. ALL-OR-NOTHING:
// every anchor is checked first; if anything differs, NOTHING is changed.
// Safe to run twice (a file that is already patched is skipped). Run from the frontend folder.
const fs = require('fs'), path = require('path')
const root = process.cwd()

const EDITS = [
  {
    file: 'src/contexts/PlanContext.tsx',
    done: '"multi_currency"',
    steps: [{ find: '  "role_access",\n', put: '  "role_access",\n  "multi_currency",\n' }],
  },
  {
    file: 'src/app/admin/page.tsx',
    done: 'multi_currency',
    steps: [
      { find: '"group_portal","role_access","portal",', put: '"group_portal","role_access","multi_currency","portal",' },
      { find: '  portal: "Customer Portal (customers sign in to see statements)",',
        put: '  multi_currency: "Multi-Currency (foreign currency customers, vendors, invoices and bank accounts; base stays PKR)",\n  portal: "Customer Portal (customers sign in to see statements)",' },
    ],
  },
  {
    file: 'src/app/dashboard/settings/page.tsx',
    done: 'multi_currency',
    steps: [
      { find: 'import { Settings, ArrowRight, Users, Link2, ShieldCheck } from "lucide-react"',
        put: 'import { Settings, ArrowRight, Users, Link2, ShieldCheck, Coins } from "lucide-react"' },
      { find: '          color: "#0EA5E9",\n        }]\n      : []),\n',
        put: '          color: "#0EA5E9",\n        }]\n      : []),\n' +
             '    ...(hasFeature("multi_currency")\n      ? [{\n          title: "Currencies & Exchange Rates",\n          desc: "Foreign currencies and their exchange rates (your books stay in PKR)",\n          icon: <Coins size={22} />,\n          href: "/dashboard/settings/currencies",\n          color: "#F59E0B",\n        }]\n      : []),\n' },
    ],
  },
]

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
    const n = text.split(s.find).length - 1
    if (n !== 1) { console.log(`ANCHOR PROBLEM in ${e.file}: found ${n} time(s): ${s.find.trim().slice(0, 60)}`); bad++; continue }
    text = text.replace(s.find, () => s.put)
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
