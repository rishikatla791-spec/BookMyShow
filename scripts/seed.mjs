// Creates local test users and sample events: `npm run seed` after `npx supabase start`.
// Uses the secret key from `supabase status`, so it never lands in a file. Local stack only.
import { execSync } from 'node:child_process'
import { createClient } from '@supabase/supabase-js'

const USERS = [
  { email: 'admin@seatsync.test', password: 'seatsync-admin', full_name: 'Asha Admin', role: 'admin' },
  { email: 'organizer@seatsync.test', password: 'seatsync-organizer', full_name: 'Omar Organizer', role: 'organizer', org_name: 'CMRCET Cultural Club' },
  { email: 'attendee@seatsync.test', password: 'seatsync-attendee', full_name: 'Arjun Attendee', role: 'attendee' },
  { email: 'attendee2@seatsync.test', password: 'seatsync-attendee', full_name: 'Bela Attendee', role: 'attendee' },
]

const day = 86_400_000
const at = (days, hour) => {
  const d = new Date(Date.now() + days * day)
  d.setHours(hour, 0, 0, 0)
  return d.toISOString()
}

// Sample content for local development only.
const EVENTS = [
  { title: 'Spring Fest 2027', category: 'fest', city: 'Hyderabad', venue: 'Main Auditorium', starts_at: at(12, 18), description: 'Three stages, food stalls and a battle of the bands.' },
  { title: 'Intro to Robotics Workshop', category: 'workshop', city: 'Hyderabad', venue: 'Lab Block 2', starts_at: at(5, 10), description: 'Build a line-following bot in an afternoon.' },
  { title: 'Hack Night 24h', category: 'hackathon', city: 'Bengaluru', venue: 'Innovation Hub', starts_at: at(20, 9), description: 'Teams of four, one night, mentors on call.' },
  { title: 'Open Mic Evening', category: 'concert', city: 'Hyderabad', venue: 'Amphitheatre', starts_at: at(8, 19), description: 'Poetry, stand-up and acoustic sets.' },
  { title: 'Design Systems Meetup', category: 'meetup', city: 'Pune', venue: 'Co-working Loft', starts_at: at(15, 17), description: 'Talks and pizza for UI folks.' },
]

const status = JSON.parse(execSync('npx supabase status -o json', { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }))
const host = new URL(status.API_URL).hostname
if (!['127.0.0.1', 'localhost'].includes(host)) {
  console.error(`Refusing to seed ${status.API_URL}: this script is for the local stack only.`)
  process.exit(1)
}

const supabase = createClient(status.API_URL, status.SECRET_KEY, { auth: { persistSession: false } })
const ids = {}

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
    const { data: list } = await supabase.auth.admin.listUsers({ perPage: 1000 })
    id = list.users.find((x) => x.email === u.email)?.id
  }
  ids[u.role === 'attendee' && ids.attendee ? 'attendee2' : u.role] = id
  // The secret key bypasses grants and RLS, so it can set roles. The change lands in audit_log.
  await supabase.from('profiles').update({ role: u.role, org_name: u.org_name ?? null }).eq('id', id).throwOnError()
  console.log(`${u.role.padEnd(9)} ${u.email}`)
}

const { count } = await supabase.from('events').select('id', { count: 'exact', head: true }).eq('organizer_id', ids.organizer)
if (!count) {
  const rows = EVENTS.map((e) => ({ ...e, organizer_id: ids.organizer, host_name: 'CMRCET Cultural Club', status: 'published', published_at: new Date().toISOString() }))
  await supabase.from('events').insert(rows).throwOnError()
  console.log(`events    ${rows.length} sample events`)
} else {
  console.log(`events    already seeded (${count})`)
}
