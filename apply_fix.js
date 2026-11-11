// ROLES & ACCESS R2 - patch for six existing files. ALL-OR-NOTHING:
// every anchor in every file is checked first; if anything differs, NOTHING is changed.
// Safe to run twice (files already patched are skipped). Run from the frontend folder.
const fs = require('fs'), path = require('path')
const root = process.cwd()

const PERMS_NEW = `"use client"

import { useRouter } from "next/navigation"
import { ShieldCheck, ArrowRight } from "lucide-react"
import { usePlan } from "@/contexts/PlanContext"

// The old fixed table that lived here was out of date. Roles are now managed on the Roles & Access page.
export default function PermissionsPage() {
  const router = useRouter()
  const { hasFeature } = usePlan()
  const on = hasFeature("role_access")
  const target = on ? "/dashboard/settings/roles-access" : "/dashboard/admin/users"
  return (
    <div style={{ padding: 24, background: "var(--bg)", minHeight: "100vh", color: "var(--text)", fontFamily: "'Inter', sans-serif" }}>
      <div style={{ maxWidth: 520, margin: "40px auto", background: "var(--card)", border: "1px solid var(--border)", borderRadius: 12, padding: 28, textAlign: "center" }}>
        <div style={{ color: "var(--primary)", marginBottom: 12 }}><ShieldCheck size={30} /></div>
        <h1 style={{ fontSize: 18, fontWeight: 800, margin: "0 0 6px", color: "var(--text)" }}>{on ? "Roles & Access" : "Users & Roles"}</h1>
        <p style={{ fontSize: 13, color: "var(--text-muted)", margin: "0 0 18px" }}>
          {on ? "Permissions are now managed on the Roles & Access page." : "Roles are managed on the Users & Roles page."}
        </p>
        <button className="btn" onClick={() => router.push(target)} style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
          {on ? "Open Roles & Access" : "Open Users & Roles"} <ArrowRight size={14} />
        </button>
      </div>
    </div>
  )
}
`

const CHECK_HELPER = `
// R2 SAFEGUARDS - gathers the facts, then lets checkRoleChange decide (see src/lib/roleGuards.ts)
async function checkChange(companyId: string, callerId: string, targetId: string | null, newRole: string | null): Promise<string | null> {
  let targetCurrentRole: string | null = null
  let otherActiveAdmins = 0
  if (targetId) {
    const { data: target } = await supabaseAdmin
      .from('user_roles').select('role, is_active')
      .eq('user_id', targetId).eq('company_id', companyId).maybeSingle()
    targetCurrentRole = target && (target as any).is_active !== false ? ((target as any).role as string) : null
    const { count } = await supabaseAdmin
      .from('user_roles').select('user_id', { count: 'exact', head: true })
      .eq('company_id', companyId).eq('role', 'admin').eq('is_active', true).neq('user_id', targetId)
    otherActiveAdmins = count || 0
  }
  const { data: custom } = await supabaseAdmin
    .from('company_roles').select('role_name').eq('company_id', companyId)
  return checkRoleChange({
    callerId, targetId: targetId || '', targetCurrentRole, newRole,
    otherActiveAdmins, customRoleNames: (custom || []).map((r: any) => String(r.role_name)),
  })
}
`

// each edit: [anchor, replacement]. The anchor must occur EXACTLY ONCE in the file.
const FILES = [
  { file: 'src/contexts/PlanContext.tsx', done: '"role_access"', edits: [
    ['  "group_portal",\n', '  "group_portal",\n  "role_access",\n'],
  ]},
  { file: 'src/app/admin/page.tsx', done: 'role_access', edits: [
    ['"analytic_tags","group_portal","portal",', '"analytic_tags","group_portal","role_access","portal",'],
    ['  group_portal: "Group Portal (combined reports for several companies)",\n',
     '  group_portal: "Group Portal (combined reports for several companies)",\n  role_access: "Roles & Access (custom roles with View / Create / Edit / Delete per module)",\n'],
  ]},
  { file: 'src/app/dashboard/settings/page.tsx', done: 'roles-access', edits: [
    ['import { Settings, ArrowRight, Users, Link2 } from "lucide-react"', 'import { Settings, ArrowRight, Users, Link2, ShieldCheck } from "lucide-react"'],
    ['    ...(hasFeature("tax_management")\n',
     '    ...(hasFeature("role_access")\n      ? [{\n          title: "Roles & Access",\n          desc: "Create roles and choose what each can view, create, edit and delete",\n          icon: <ShieldCheck size={22} />,\n          href: "/dashboard/settings/roles-access",\n          color: "#0EA5E9",\n        }]\n      : []),\n    ...(hasFeature("tax_management")\n'],
  ]},
  { file: 'src/app/dashboard/admin/users/page.tsx', done: 'roles-access', edits: [
    ['import { useRole } from "@/contexts/RoleContext"\n', 'import { useRole } from "@/contexts/RoleContext"\nimport { usePlan } from "@/contexts/PlanContext"\n'],
    ['  const { role, loading: roleLoading } = useRole()\n', '  const { role, loading: roleLoading } = useRole()\n  const { hasFeature } = usePlan()\n  const rolesPageOn = hasFeature("role_access")   // R2: when on, roles are edited on the Roles & Access page\n'],
    ['  const openUserPerms = (user: User) => {\n', '  const openUserPerms = (user: User) => {\n    if (rolesPageOn) { router.push("/dashboard/settings/roles-access"); return }\n'],
    ['<button className="btn" onClick={() => setShowRoleManager(!showRoleManager)}>', '<button className="btn" onClick={() => (rolesPageOn ? router.push("/dashboard/settings/roles-access") : setShowRoleManager(!showRoleManager))}>'],
  ]},
  { file: 'src/app/api/admin/users/route.ts', done: 'checkRoleChange', edits: [
    ["import { NextResponse } from 'next/server'\n", "import { NextResponse } from 'next/server'\nimport { checkRoleChange } from '@/lib/roleGuards'\n"],
    ['// Helper to get the current user limit for a company\n', CHECK_HELPER + '\n// Helper to get the current user limit for a company\n'],
    // PUT
    ['export async function PUT(request: Request) {\n  const { error, status, companyId } = await requireAdmin()\n',
     'export async function PUT(request: Request) {\n  const { error, status, companyId, user } = await requireAdmin()\n'],
    ["    return NextResponse.json({ error: 'Missing fields' }, { status: 400 })\n  }\n",
     "    return NextResponse.json({ error: 'Missing fields' }, { status: 400 })\n  }\n\n  const roleProblem = await checkChange(companyId, user?.id ?? '', userId, role)\n  if (roleProblem) return NextResponse.json({ error: roleProblem }, { status: 400 })\n"],
    // POST
    ['export async function POST(request: Request) {\n  const { error, status, companyId } = await requireAdmin()\n',
     'export async function POST(request: Request) {\n  const { error, status, companyId, user } = await requireAdmin()\n'],
    ["  if (!email) return NextResponse.json({ error: 'Email required' }, { status: 400 })\n",
     "  if (!email) return NextResponse.json({ error: 'Email required' }, { status: 400 })\n\n  const unknownRole = await checkChange(companyId, user?.id ?? '', null, role)\n  if (unknownRole) return NextResponse.json({ error: unknownRole }, { status: 400 })\n"],
    ['    // Add the existing user to the company\n',
     "    const roleProblem = await checkChange(companyId, user?.id ?? '', userId, role)\n    if (roleProblem) return NextResponse.json({ error: roleProblem }, { status: 400 })\n\n    // Add the existing user to the company\n"],
    // DELETE
    ['export async function DELETE(request: Request) {\n  const { error, status, companyId } = await requireAdmin()\n',
     'export async function DELETE(request: Request) {\n  const { error, status, companyId, user } = await requireAdmin()\n'],
    ["  if (!userId) return NextResponse.json({ error: 'userId required' }, { status: 400 })\n",
     "  if (!userId) return NextResponse.json({ error: 'userId required' }, { status: 400 })\n\n  const removeProblem = await checkChange(companyId, user?.id ?? '', userId, null)\n  if (removeProblem) return NextResponse.json({ error: removeProblem }, { status: 400 })\n"],
  ]},
]

const norm = s => s.replace(/\r\n/g, '\n')
const plan = []
let bad = false
for (const f of FILES) {
  const p = path.join(root, f.file)
  if (!fs.existsSync(p)) { console.error('MISSING: ' + f.file + ' (run this from the frontend folder)'); bad = true; continue }
  const raw = fs.readFileSync(p, 'utf8')
  const crlf = raw.includes('\r\n')
  let txt = norm(raw)
  if (txt.includes(f.done)) { console.log('already done: ' + f.file); continue }
  for (const [a, r] of f.edits) {
    const n = txt.split(a).length - 1
    if (n !== 1) { console.error('ANCHOR PROBLEM in ' + f.file + ' (found ' + n + ' times, need exactly 1):\n  ' + JSON.stringify(a.slice(0, 90))); bad = true; break }
    txt = txt.replace(a, () => r)
  }
  plan.push({ f, p, crlf, txt })
}
// pointer page (whole file) - only replaced if it still is the old static table
{
  const rel = 'src/app/dashboard/settings/permissions/page.tsx', p = path.join(root, rel)
  if (!fs.existsSync(p)) { console.error('MISSING: ' + rel); bad = true }
  else {
    const raw = fs.readFileSync(p, 'utf8'), txt = norm(raw)
    if (txt.includes('role_access')) console.log('already done: ' + rel)
    else if (!txt.includes('Permissions Reference')) { console.error('DIFFERENT FILE: ' + rel + ' is not the old permissions table'); bad = true }
    else plan.push({ f: { file: rel }, p, crlf: raw.includes('\r\n'), txt: PERMS_NEW })
  }
}
if (bad) { console.error('\nNOTHING WAS CHANGED. Send me the message above.'); process.exit(1) }
for (const x of plan) {
  fs.copyFileSync(x.p, x.p + '.bak_r2')
  fs.writeFileSync(x.p, x.crlf ? x.txt.replace(/\n/g, '\r\n') : x.txt, 'utf8')
  console.log('patched: ' + x.f.file + '  (backup: ' + path.basename(x.p) + '.bak_r2)')
}
console.log(plan.length ? '\nOK - ' + plan.length + ' file(s) patched' : '\nOK - nothing to do')
