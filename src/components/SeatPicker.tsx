import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router'
import { useAuth } from '../auth/context'
import { formatPaise } from '../lib/format'
import { compareRows, isFree, type Seat, type Tier } from '../lib/seats'
import { supabase } from '../lib/supabase'
import { useNow } from '../lib/useNow'
import { Countdown } from './Countdown'
import { Roll } from './Roll'
import { SeatLegend, SeatMap } from './SeatMap'

const MAX_SEATS = 6

type Hold = { until: string; seatIds: string[] }

type Props = {
  eventId: string
  onSale: boolean
  tiers: Tier[]
  seats: Seat[]
  /** Re-read the seat map (after a hold, a release or a lost race). */
  reloadSeats: () => void
  /** Rendered in the checkout bar while a hold is active (the pay button, from M6). */
  checkout?: (hold: Hold, totalPaise: number, done: () => void) => React.ReactNode
}

/**
 * Pick up to 6 seats, hold them for 10 minutes. The hold lives in the database (hold_seats with
 * row locks), so reopening the tab restores it via my_holds().
 */
export function SeatPicker({ eventId, onSale, tiers, seats, reloadSeats, checkout }: Props) {
  const { session } = useAuth()
  const navigate = useNavigate()
  const now = useNow(1000)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [hold, setHold] = useState<Hold | null>(null)
  const [busy, setBusy] = useState<null | 'hold' | 'release'>(null)
  const [message, setMessage] = useState<{ tone: 'error' | 'info'; text: string } | null>(null)
  const userId = session?.user.id

  // Restore an existing hold (tab reopened, page reloaded).
  useEffect(() => {
    if (!userId) return
    let alive = true
    supabase.rpc('my_holds', { p_event_id: eventId }).then(({ data }) => {
      if (!alive || !data?.length) return
      setHold({ until: data[0].held_until, seatIds: data.map((h) => h.seat_id) })
      setSelected(new Set(data.map((h) => h.seat_id)))
    })
    return () => {
      alive = false
    }
  }, [eventId, userId])

  const remaining = hold ? new Date(hold.until).getTime() - now : 0
  const holdActive = Boolean(hold) && remaining > 0
  const holdExpired = Boolean(hold) && remaining <= 0
  const mine = useMemo(() => new Set(holdActive ? hold!.seatIds : []), [hold, holdActive])
  const tierById = useMemo(() => new Map(tiers.map((t) => [t.id, t])), [tiers])
  const seatById = useMemo(() => new Map(seats.map((s) => [s.id, s])), [seats])

  // Picks someone else took meanwhile (seen after a reload or a realtime update) drop out.
  const visibleSelected = useMemo(
    () => new Set([...selected].filter((id) => mine.has(id) || (seatById.has(id) && isFree(seatById.get(id)!, now)))),
    [selected, mine, seatById, now],
  )
  const picked = [...visibleSelected].map((id) => seatById.get(id)!).sort((a, b) => compareRows(a.row_label, b.row_label) || a.seat_number - b.seat_number)
  const total = picked.reduce((sum, s) => sum + (tierById.get(s.tier_id)?.price_paise ?? 0), 0)
  const sameAsHold = holdActive && picked.length === hold!.seatIds.length && picked.every((s) => mine.has(s.id))

  // A hold that ran out while the page was open: the sweeper frees the seats; show the map as it is now.
  useEffect(() => {
    if (holdExpired) reloadSeats()
  }, [holdExpired, reloadSeats])

  const toggle = useCallback(
    (seat: Seat) => {
      if (!userId) {
        navigate(`/login?next=${encodeURIComponent(`/events/${eventId}`)}`)
        return
      }
      setMessage(null)
      if (visibleSelected.has(seat.id)) {
        setSelected(new Set([...visibleSelected].filter((id) => id !== seat.id)))
      } else if (visibleSelected.size >= MAX_SEATS) {
        setMessage({ tone: 'info', text: `You can pick up to ${MAX_SEATS} seats.` })
      } else {
        setSelected(new Set([...visibleSelected, seat.id]))
      }
    },
    [userId, navigate, eventId, visibleSelected],
  )

  async function holdSeats() {
    setBusy('hold')
    setMessage(null)
    const ids = picked.map((s) => s.id)
    const { data, error } = await supabase.rpc('hold_seats', { p_event_id: eventId, p_seat_ids: ids })
    setBusy(null)
    if (error) {
      setMessage({ tone: 'error', text: error.hint === 'SEAT_TAKEN' ? `${error.message}. Pick another one.` : error.message })
      reloadSeats()
      return
    }
    setHold({ until: data, seatIds: ids })
    reloadSeats()
  }

  async function release() {
    setBusy('release')
    await supabase.rpc('release_my_holds', { p_event_id: eventId })
    setBusy(null)
    setHold(null)
    setSelected(new Set())
    reloadSeats()
  }

  const label = (s: Seat) => `${s.row_label}${s.seat_number}`

  return (
    <>
      <div className="slab grid gap-5 p-4 sm:p-6">
        <SeatLegend tiers={tiers} seats={seats} now={now} />
        <div className="rounded-2xl border-2 border-ink bg-cream p-3 sm:p-5">
          <SeatMap tiers={tiers} seats={seats} now={now} selected={visibleSelected} mine={mine} onToggle={onSale ? toggle : undefined} />
        </div>
        {!onSale && <p className="font-bold text-ink-soft">Tickets are not on sale.</p>}
        {holdExpired && !message && (
          <p role="status" className="rounded-xl border-2 border-ink bg-lemon px-4 py-3 font-bold">
            Your hold ran out and the seats were released. Pick again.
          </p>
        )}
        {message && (
          <p role={message.tone === 'error' ? 'alert' : 'status'} className={`rounded-xl border-2 border-ink px-4 py-3 font-bold ${message.tone === 'error' ? 'bg-danger-soft text-danger' : 'bg-lemon'}`}>
            {message.text}
          </p>
        )}
      </div>

      {/* Checkout bar: appears with the first pick. The spacer keeps it off the page's last lines. */}
      {onSale && picked.length > 0 && <div className="h-28" aria-hidden="true" />}
      {onSale && picked.length > 0 && (
        <div className="enter fixed inset-x-0 bottom-0 z-40 border-t-2 border-ink bg-paper/95 backdrop-blur-sm">
          <div className="mx-auto flex max-w-[1600px] flex-wrap items-center gap-3 px-4 py-3 sm:px-6">
            <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
              {picked.map((s) => (
                <span key={s.id} className="tag bg-paper">
                  {label(s)}
                </span>
              ))}
              <span className="ml-1 font-display text-xl font-extrabold">{total === 0 ? 'Free' : formatPaise(total)}</span>
            </div>
            {holdActive && (
              <span className="flex items-center gap-2 font-bold">
                <span className="hidden sm:inline">Held for</span>
                <Countdown ms={remaining} className="text-lg" />
              </span>
            )}
            <div className="flex flex-wrap items-center gap-2">
              {holdActive && (
                <button type="button" className="btn btn-quiet min-h-11" onClick={release} disabled={busy !== null}>
                  {busy === 'release' && <span className="spinner" aria-hidden="true" />}
                  Release
                </button>
              )}
              {!sameAsHold && picked.length > 0 && (
                <button type="button" className="btn btn-primary min-h-11" onClick={holdSeats} disabled={busy !== null}>
                  {busy === 'hold' && <span className="spinner" aria-hidden="true" />}
                  <Roll>{holdActive ? 'Update hold' : `Hold ${picked.length} seat${picked.length > 1 ? 's' : ''}`}</Roll>
                </button>
              )}
              {sameAsHold && !checkout && <span className="tag bg-lemon">Checkout coming soon</span>}
              {sameAsHold && checkout?.(hold!, total, () => {
                setHold(null)
                setSelected(new Set())
                reloadSeats()
              })}
            </div>
          </div>
        </div>
      )}
    </>
  )
}
