// Creates local test users through the Auth admin API: `npm run seed` after `npx supabase start`.
// Uses the secret key from `supabase status`, so it never lands in a file. Local stack only.
import { execSync } from 'node:child_process'
import { createClient } from '@supabase/supabase-js'

const USERS = [
  { email: 'admin@seatsync.test', password: 'seatsync-admin', full_name: 'Asha Admin', role: 'admin' },
  { email: 'attendee@seatsync.test', password: 'seatsync-attendee', full_name: 'Arjun Attendee', role: 'attendee' },
]

const status = JSON.parse(execSync('npx supabase status -o json', { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }))
const host = new URL(status.API_URL).hostname
if (!['127.0.0.1', 'localhost'].includes(host)) {
  console.error(`Refusing to seed ${status.API_URL}: this script is for the local stack only.`)
  process.exit(1)
}

const supabase = createClient(status.API_URL, status.SECRET_KEY, { auth: { persistSession: false } })

for (const u of USERS) {
  const { data, error } = await supabase.auth.admin.createUser({
    email: u.email,
    password: u.password,
    email_confirm: true,
    user_metadata: { full_name: u.full_name },
  })
  let id = data.user?.id
  if (error) {
    if (!/already been registered|already exists/i.test(error.message)) throw error
    const { data: list } = await supabase.auth.admin.listUsers()
    id = list.users.find((x) => x.email === u.email)?.id
  }
  // The secret key bypasses grants and RLS, so it can set roles. The change lands in audit_log.
  await supabase.from('profiles').update({ role: u.role }).eq('id', id).throwOnError()
  console.log(`${u.role.padEnd(9)} ${u.email}`)
}
