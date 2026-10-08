import type { Tables } from './database.types'
import { supabase } from './supabase'

export type EventRow = Tables<'events'>
export type EventCardData = Pick<
  EventRow,
  'id' | 'title' | 'category' | 'city' | 'venue' | 'host_name' | 'starts_at' | 'banner_path' | 'status'
> & { price_tiers?: { price_paise: number }[] }

export const EVENT_CARD_COLUMNS = 'id, title, category, city, venue, host_name, starts_at, banner_path, status, price_tiers(price_paise)'

export const WHEN_OPTIONS = [
  { id: '', label: 'Any date' },
  { id: 'today', label: 'Today' },
  { id: 'tomorrow', label: 'Tomorrow' },
  { id: 'week', label: 'Next 7 days' },
  { id: 'month', label: 'Next 30 days' },
] as const

export type ListFilters = { q?: string | null; cat?: string | null; city?: string | null; when?: string | null }

/** Turns free text into a prefix tsquery: "robo work" → "robo:* & work:*". */
export function toPrefixQuery(text: string) {
  const words = text
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
    .slice(0, 8)
  return words.length ? words.map((w) => `${w}:*`).join(' & ') : null
}

function dateRange(when: string | null | undefined): [Date, Date] | null {
  const start = new Date()
  start.setHours(0, 0, 0, 0)
  const day = 86_400_000
  switch (when) {
    case 'today':
      return [start, new Date(start.getTime() + day)]
    case 'tomorrow':
      return [new Date(start.getTime() + day), new Date(start.getTime() + 2 * day)]
    case 'week':
      return [start, new Date(start.getTime() + 7 * day)]
    case 'month':
      return [start, new Date(start.getTime() + 30 * day)]
    default:
      return null
  }
}

/** Upcoming published events, soonest first. */
export async function listPublishedEvents(filters: ListFilters, limit = 60) {
  let query = supabase
    .from('events')
    .select(EVENT_CARD_COLUMNS)
    .eq('status', 'published')
    .gt('starts_at', new Date().toISOString())
    .order('starts_at')
    .limit(limit)

  if (filters.cat) query = query.eq('category', filters.cat)
  if (filters.city) query = query.eq('city', filters.city)
  const range = dateRange(filters.when)
  if (range) query = query.gte('starts_at', range[0].toISOString()).lt('starts_at', range[1].toISOString())
  const tsq = filters.q ? toPrefixQuery(filters.q) : null
  if (tsq) query = query.textSearch('fts', tsq)

  const { data, error } = await query
  if (error) throw error
  return data
}

/** Cities that have upcoming published events, for the filter dropdown. */
export async function listEventCities() {
  const { data, error } = await supabase
    .from('events')
    .select('city')
    .eq('status', 'published')
    .gt('starts_at', new Date().toISOString())
    .limit(1000)
  if (error) throw error
  return [...new Set(data.map((r) => r.city))].sort((a, b) => a.localeCompare(b))
}

export function bannerUrl(path: string | null | undefined) {
  return path ? supabase.storage.from('banners').getPublicUrl(path).data.publicUrl : null
}
