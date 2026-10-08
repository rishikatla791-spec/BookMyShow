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

// Seat maps for sample events that do not have one yet: 8 rows x 16, front rows Gold.
const { data: events } = await supabase.from('events').select('id, title, price_tiers(id)').eq('organizer_id', ids.organizer)
for (const ev of events ?? []) {
  if (ev.price_tiers.length) continue
  // The meetup is free: it exercises the no-payment path (create-order confirms it directly).
  const free = ev.title === 'Design Systems Meetup'
  const { data: tiers } = await supabase
    .from('price_tiers')
    .insert([
      { event_id: ev.id, name: free ? 'Front' : 'Gold', price_paise: free ? 0 : 50000, color: 'lemon', sort: 0 },
      { event_id: ev.id, name: free ? 'Middle' : 'Silver', price_paise: free ? 0 : 30000, color: 'lilac', sort: 1 },
      { event_id: ev.id, name: free ? 'Back' : 'Student', price_paise: free ? 0 : 15000, color: 'mint', sort: 2 },
    ])
    .select('id, name')
    .throwOnError()
  const tierFor = (row) => (row < 2 ? tiers[0].id : row < 5 ? tiers[1].id : tiers[2].id)
  const seats = []
  for (let r = 0; r < 8; r++) for (let n = 1; n <= 16; n++) seats.push({ event_id: ev.id, tier_id: tierFor(r), row_label: String.fromCharCode(65 + r), seat_number: n })
  await supabase.from('seats').insert(seats).throwOnError()
  console.log(`seats     ${seats.length} for ${ev.title}`)
}
