// GROUP PORTAL G2 - small edits to 4 existing files.
// Safe: checks every anchor FIRST; if anything does not match, NOTHING is changed.
// Makes a .bak_g2 copy of each file. Running it twice is harmless.
const fs = require('fs')
const path = require('path')

const root = process.cwd()
const edits = [
  {
    file: 'src/contexts/PlanContext.tsx',
    already: '"group_portal"',
    apply: (s) => {
      const re = /(\n\s*"analytic_tags",)(\s*\n\])/
      if (!re.test(s)) return null
      return s.replace(re, '$1\n  "group_portal",$2')
    },
  },
  {
    file: 'src/app/admin/page.tsx',
    already: 'group_portal',
    apply: (s) => {
      const re1 = /"recurring_billing","analytic_tags",/
      const re2 = /(\n\s*analytic_tags: "[^\n]*",)/
      if (!re1.test(s) || !re2.test(s)) return null
      s = s.replace(re1, '"recurring_billing","analytic_tags","group_portal",')
      s = s.replace(re2, '$1\n  group_portal: "Group Portal (combined reports for several companies)",')
      return s
    },
  },
  {
    file: 'src/app/admin/layout.tsx',
    already: '/admin/groups',
    apply: (s) => {
      const re = /<Link\s+href="\/dashboard"/
      if (!re.test(s)) return null
      return s.replace(
        re,
        '<Link href="/admin/groups" style={{ color: \'#94A3B8\', fontSize: 13, textDecoration: \'none\' }}>Groups</Link>\n        <Link\n          href="/dashboard"'
      )
    },
  },
  {
    file: 'src/app/dashboard/settings/page.tsx',
    already: '/dashboard/settings/group-access',
    apply: (s) => {
      const reImport = /import \{ Settings, ArrowRight, Users \} from "lucide-react"/
      const reCard = /^(\s*)\.\.\.\(hasFeature\("tax_management"\)/m
      if (!reImport.test(s) || !reCard.test(s)) return null
      s = s.replace(reImport, 'import { Settings, ArrowRight, Users, Link2 } from "lucide-react"')
      s = s.replace(reCard, (m, indent) =>
        indent + '...(hasFeature("group_portal")\n' +
        indent + '  ? [{\n' +
        indent + '      title: "Group Access",\n' +
        indent + '      desc: "Let a Group owner view this company\'s reports together with others (read-only)",\n' +
        indent + '      icon: <Link2 size={22} />,\n' +
        indent + '      href: "/dashboard/settings/group-access",\n' +
        indent + '      color: "#8B5CF6",\n' +
        indent + '    }]\n' +
        indent + '  : []),\n' +
        indent + '...(hasFeature("tax_management")'
      )
      return s
    },
  },
]

// Pass 1: check everything, change nothing
const plan = []
for (const e of edits) {
  const p = path.join(root, e.file)
  if (!fs.existsSync(p)) { console.error('MISSING FILE: ' + e.file + '  (run this from the frontend folder)'); process.exit(1) }
  const raw = fs.readFileSync(p, 'utf8')
  const crlf = raw.includes('\r\n')
  const text = raw.replace(/\r\n/g, '\n')
  if (text.includes(e.already)) { plan.push({ e, p, skip: true }); continue }
  const out = e.apply(text)
  if (out === null) { console.error('ANCHOR NOT FOUND in ' + e.file + ' - nothing was changed. Send this message to Claude.'); process.exit(1) }
  plan.push({ e, p, out: crlf ? out.replace(/\n/g, '\r\n') : out })
}

// Pass 2: write
for (const x of plan) {
  if (x.skip) { console.log('already done: ' + x.e.file); continue }
  fs.copyFileSync(x.p, x.p + '.bak_g2')
  fs.writeFileSync(x.p, x.out, 'utf8')
  console.log('patched:      ' + x.e.file)
}
console.log('OK')
