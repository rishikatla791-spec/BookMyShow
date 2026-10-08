import { useCallback, useEffect, useRef, useState } from 'react'
import { loadSeatMap, type Seat, type Tier } from './seats'
import { supabase } from './supabase'
import { toError } from './useAsync'

type MapState = { key: string; tiers: Tier[]; seats: Seat[] }

/**
 * The seat map of one event, kept live:
 * - Postgres changes on `seats` (filtered to this event) patch seats in place. Payloads only
 *   carry columns the viewer may read, so `held_by` never reaches the browser.
 * - Presence on the same channel counts open tabs ("12 people viewing"), signed in or not.
 * - After a reconnect the map is reloaded, so nothing missed while offline sticks.
 */
export function useLiveSeatMap(eventId: string | undefined) {
  const [tick, setTick] = useState(0)
  const [state, setState] = useState<MapState | null>(null)
  const [error, setError] = useState<Error | null>(null)
  const [live, setLive] = useState(false)
  const [viewers, setViewers] = useState(0)
  const key = `${eventId}#${tick}`
  const reloadTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  const reload = useCallback(() => setTick((t) => t + 1), [])

  useEffect(() => {
    if (!eventId) return
    let alive = true
    loadSeatMap(eventId).then(
      (d) => alive && (setState({ key, ...d }), setError(null)),
      (e: unknown) => alive && setError(toError(e)),
    )
    return () => {
      alive = false
    }
    // `key` covers eventId and reloads.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [key])

  useEffect(() => {
    if (!eventId) return
    const filter = `event_id=eq.${eventId}`
    const tabKey = crypto.randomUUID()
    let joinedBefore = false
    const debouncedReload = () => {
      clearTimeout(reloadTimer.current)
      reloadTimer.current = setTimeout(() => setTick((t) => t + 1), 300)
    }

    const channel = supabase
      .channel(`event:${eventId}`, { config: { presence: { key: tabKey } } })
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'seats', filter }, (payload) => {
        const row = payload.new as Partial<Seat> & { id: string }
        setState((s) =>
          s && {
            ...s,
            seats: s.seats.map((seat) =>
              seat.id === row.id
                ? { ...seat, status: row.status ?? seat.status, held_until: row.held_until ?? null, tier_id: row.tier_id ?? seat.tier_id }
                : seat,
            ),
          },
        )
      })
      // A re-saved map arrives as inserts: reload once it settles. (DELETEs cannot be filtered.)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'seats', filter }, debouncedReload)
      .on('presence', { event: 'sync' }, () => setViewers(Object.keys(channel.presenceState()).length))
      .on('system', {}, (payload: { extension?: string; status?: string }) => {
        if (payload.extension === 'postgres_changes') setLive(payload.status === 'ok')
      })
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') {
          void channel.track({ joined_at: Date.now() })
          if (joinedBefore) debouncedReload() // reconnected: catch up on anything missed
          joinedBefore = true
        } else {
          setLive(false)
        }
      })

    return () => {
      clearTimeout(reloadTimer.current)
      void supabase.removeChannel(channel)
    }
  }, [eventId])

  const current = state && state.key.startsWith(`${eventId}#`) ? state : null
  return {
    tiers: current?.tiers ?? [],
    seats: current?.seats ?? [],
    loading: !current && !error,
    error,
    live,
    viewers,
    reload,
  }
}
