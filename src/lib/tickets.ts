import { supabase } from './supabase'

export const TICKET_COLUMNS = `
  id, code, qr_path, checked_in_at, created_at, booking_id,
  events ( id, title, starts_at, venue, city, host_name, category, banner_path, status ),
  seats ( row_label, seat_number, price_tiers ( name, color, price_paise ) )
`

export async function listMyTickets(userId: string) {
  const { data, error } = await supabase
    .from('tickets')
    .select(TICKET_COLUMNS)
    .eq('user_id', userId)
    .order('created_at', { ascending: false })
  if (error) throw error
  return data
}

export type MyTicket = Awaited<ReturnType<typeof listMyTickets>>[number]

/** Bookings that were paid but could not be fulfilled (seats taken after the hold ran out). */
export async function listRefundsDue(userId: string) {
  const { data, error } = await supabase
    .from('bookings')
    .select('id, amount_paise, created_at, events ( title )')
    .eq('user_id', userId)
    .in('status', ['refund_pending', 'refunded'])
    .order('created_at', { ascending: false })
  if (error) throw error
  return data
}

/** Groups tickets by event: upcoming events first (soonest first), then past ones. */
export function groupByEvent(tickets: MyTicket[], now: number) {
  const groups = new Map<string, { event: NonNullable<MyTicket['events']>; tickets: MyTicket[] }>()
  for (const t of tickets) {
    if (!t.events) continue
    const g = groups.get(t.events.id) ?? { event: t.events, tickets: [] }
    g.tickets.push(t)
    groups.set(t.events.id, g)
  }
  const all = [...groups.values()].map((g) => ({
    ...g,
    tickets: g.tickets.sort((a, b) => (a.seats?.row_label ?? '').localeCompare(b.seats?.row_label ?? '') || (a.seats?.seat_number ?? 0) - (b.seats?.seat_number ?? 0)),
  }))
  const upcoming = all.filter((g) => new Date(g.event.starts_at).getTime() >= now).sort((a, b) => a.event.starts_at.localeCompare(b.event.starts_at))
  const past = all.filter((g) => new Date(g.event.starts_at).getTime() < now).sort((a, b) => b.event.starts_at.localeCompare(a.event.starts_at))
  return { upcoming, past }
}
