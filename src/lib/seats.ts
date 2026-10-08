import type { Tables } from './database.types'
import { supabase } from './supabase'

export type Tier = Tables<'price_tiers'>
export type TierColor = Tier['color']
/** What the API may read of a seat: never who holds it. */
export type Seat = Pick<Tables<'seats'>, 'id' | 'tier_id' | 'row_label' | 'seat_number' | 'status' | 'held_until'>

export const SEAT_COLUMNS = 'id, tier_id, row_label, seat_number, status, held_until'

export const TIER_COLORS: { id: TierColor; bg: string; label: string }[] = [
  { id: 'lemon', bg: 'bg-lemon', label: 'Lemon' },
  { id: 'lilac', bg: 'bg-lilac', label: 'Lilac' },
  { id: 'mint', bg: 'bg-mint', label: 'Mint' },
  { id: 'pink', bg: 'bg-pink', label: 'Pink' },
  { id: 'tangerine', bg: 'bg-tangerine', label: 'Tangerine' },
  { id: 'paper', bg: 'bg-paper', label: 'Paper' },
]

export function tierBg(color: string | undefined) {
  return TIER_COLORS.find((c) => c.id === color)?.bg ?? 'bg-paper'
}

export async function loadSeatMap(eventId: string) {
  const [tiers, seats] = await Promise.all([
    supabase.from('price_tiers').select('*').eq('event_id', eventId).order('sort'),
    supabase.from('seats').select(SEAT_COLUMNS).eq('event_id', eventId).limit(2000),
  ])
  if (tiers.error) throw tiers.error
  if (seats.error) throw seats.error
  return { tiers: tiers.data, seats: seats.data as Seat[] }
}

/** Row order A..Z, then AA..AN; seats in number order. */
export function compareRows(a: string, b: string) {
  return a.length - b.length || a.localeCompare(b)
}

export function groupRows(seats: Seat[]) {
  const rows = new Map<string, Seat[]>()
  for (const s of seats) rows.set(s.row_label, [...(rows.get(s.row_label) ?? []), s])
  return [...rows.entries()]
    .sort(([a], [b]) => compareRows(a, b))
    .map(([label, list]) => ({ label, seats: list.sort((x, y) => x.seat_number - y.seat_number) }))
}

/** A seat counts as free when available, or held but the hold has run out (pg_cron frees it soon). */
export function isFree(seat: Seat, now: number) {
  return seat.status === 'available' || (seat.status === 'held' && !!seat.held_until && new Date(seat.held_until).getTime() <= now)
}

/** Row labels A, B, ... Z, AA, AB ... for the builder. */
export function rowLabel(index: number) {
  return index < 26 ? String.fromCharCode(65 + index) : 'A' + String.fromCharCode(65 + index - 26)
}

/** "Free", "Free to ₹500", "₹300" or "from ₹150": never call a partly paid event free. */
export function priceLabel(tiers: { price_paise: number }[] | null | undefined, formatPaise: (p: number) => string) {
  if (!tiers?.length) return null
  const prices = tiers.map((t) => t.price_paise)
  const min = Math.min(...prices)
  const max = Math.max(...prices)
  if (max === 0) return 'Free'
  if (min === 0) return `Free to ${formatPaise(max)}`
  return min === max ? formatPaise(min) : `from ${formatPaise(min)}`
}
