import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { useAuth } from '../../auth/context'
import { FormError } from '../../components/AuthCard'
import { Folder } from '../../components/Folder'
import { Roll } from '../../components/Roll'
import { editorTabs, useEvent } from '../../lib/eventHooks'
import { formatPaise, formatTime } from '../../lib/format'
import { tierBg } from '../../lib/seats'
import { supabase } from '../../lib/supabase'
import { useAsync } from '../../lib/useAsync'
import { EditorHeader, NotYours } from './EventEditor'

type Stats = {
  tiers: { id: string; name: string; color: string; price_paise: number; seats: number; sold: number; held: number; revenue_paise: number }[]
  revenue_paise: number
  bookings: number
  tickets: number
  checked_in: number
  recent_check_ins: { ticket_id: string; row: string; seat: number; tier: string; holder: string; at: string }[]
}

/** Live: seats, bookings and check-ins stream in over Realtime and the numbers refresh. */
export function SalesDashboard() {
  const { id } = useParams()
  const { session } = useAuth()
  const event = useEvent(id)
  const stats = useAsync(async () => {
    const { data, error } = await supabase.rpc('event_stats', { p_event_id: id! })
    if (error) throw error
    return data as unknown as Stats
  }, [id])
  const [live, setLive] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const { reload } = stats

  useEffect(() => {
    if (!id) return
    const filter = `event_id=eq.${id}`
    const refresh = () => {
      clearTimeout(timer.current)
      timer.current = setTimeout(reload, 400)
    }
    const channel = supabase
      .channel(`sales:${id}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'tickets', filter }, refresh)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'seats', filter }, refresh)
      .on('system', {}, (p: { extension?: string; status?: string }) => {
        if (p.extension === 'postgres_changes') setLive(p.status === 'ok')
      })
      .subscribe((status) => status !== 'SUBSCRIBED' && setLive(false))
    return () => {
      clearTimeout(timer.current)
      void supabase.removeChannel(channel)
    }
  }, [id, reload])

  if (event.loading && !event.data) return <div className="skeleton h-[600px]" aria-busy="true" />
  if (!event.data || event.data.organizer_id !== session?.user.id) return <NotYours />

  const s = stats.data
  const seats = s?.tiers.reduce((n, t) => n + t.seats, 0) ?? 0
  const sold = s?.tiers.reduce((n, t) => n + t.sold, 0) ?? 0

  return (
    <section className="mx-auto max-w-5xl">
      <EditorHeader event={event.data} onChange={event.reload} />
      <Folder tabs={editorTabs(id, 'sales')}>
        <div className="grid gap-8 p-6 sm:p-9">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span className={`tag ${live ? 'bg-mint' : 'bg-paper'}`}>
              <span className={`live-dot ${live ? '' : 'live-dot-off'}`} aria-hidden="true" />
              {live ? 'Live' : 'Connecting'}
            </span>
            {event.data.status !== 'cancelled' && (
              <Link to={`/organizer/events/${id}/scan`} className="btn btn-primary">
                <Roll>Open door scanner</Roll>
              </Link>
            )}
          </div>

          {stats.error && <FormError message={stats.error.message} />}
          {!s ? (
            <div className="skeleton h-40" aria-busy="true" />
          ) : (
            <>
              <div className="grid gap-4 sm:grid-cols-3">
                <StatCard label="Seats sold" value={`${sold} / ${seats}`} tint="bg-lemon" />
                <StatCard label="Revenue" value={formatPaise(s.revenue_paise)} tint="bg-mint" />
                <StatCard label="Checked in" value={`${s.checked_in} / ${s.tickets}`} tint="bg-lilac" />
              </div>

              <div className="grid gap-3">
                <h2 className="text-2xl">By tier</h2>
                {s.tiers.map((t) => (
                  <div key={t.id} className="grid gap-2 rounded-2xl border-2 border-ink bg-cream p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="flex items-center gap-2 font-extrabold">
                        <span className={`h-5 w-5 rounded-md border-2 border-ink ${tierBg(t.color)}`} aria-hidden="true" />
                        {t.name} · {t.price_paise === 0 ? 'Free' : formatPaise(t.price_paise)}
                      </span>
                      <span className="text-sm font-bold">
                        {t.sold} sold · {t.held} on hold · {t.seats - t.sold - t.held} left · {formatPaise(t.revenue_paise)}
                      </span>
                    </div>
                    <div className="flex h-5 overflow-hidden rounded-full border-2 border-ink bg-paper" role="img" aria-label={`${t.sold} of ${t.seats} sold`}>
                      <span className={`${tierBg(t.color)} border-r-2 border-ink transition-[width] duration-500`} style={{ width: `${(t.sold / Math.max(1, t.seats)) * 100}%` }} />
                      <span className="seat-held transition-[width] duration-500" style={{ width: `${(t.held / Math.max(1, t.seats)) * 100}%` }} />
                    </div>
                  </div>
                ))}
              </div>

              <div className="grid gap-3">
                <h2 className="text-2xl">Recent check-ins</h2>
                {s.recent_check_ins.length === 0 ? (
                  <p className="font-bold text-ink-soft">Nobody yet.</p>
                ) : (
                  <ul className="divide-y-2 divide-ink overflow-hidden rounded-2xl border-2 border-ink">
                    {s.recent_check_ins.map((c) => (
                      <li key={c.ticket_id} className="enter flex flex-wrap items-center justify-between gap-2 bg-paper px-4 py-3">
                        <span className="font-extrabold">
                          {c.holder} · Row {c.row} seat {c.seat}
                        </span>
                        <span className="text-sm font-bold text-ink-soft">
                          {c.tier} · {formatTime(c.at)}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </>
          )}

          {event.data.status !== 'cancelled' && <CancelEvent eventId={id!} onCancelled={event.reload} />}
        </div>
      </Folder>
    </section>
  )
}

function StatCard({ label, value, tint }: { label: string; value: string; tint: string }) {
  return (
    <div className={`slab p-5 ${tint}`}>
      <p className="tag bg-paper">{label}</p>
      <p className="mt-3 font-display text-4xl font-extrabold tracking-tight">{value}</p>
    </div>
  )
}

function CancelEvent({ eventId, onCancelled }: { eventId: string; onCancelled: () => void }) {
  const navigate = useNavigate()
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function cancel() {
    if (!window.confirm('Cancel this event? Every ticket holder is emailed and paid bookings are marked for refund. This cannot be undone.')) return
    setBusy(true)
    setError(null)
    const { error } = await supabase.rpc('cancel_event', { p_event_id: eventId, p_reason: reason.trim() || undefined })
    setBusy(false)
    if (error) return setError(error.message)
    onCancelled()
    navigate(`/organizer/events/${eventId}`, { replace: true })
  }

  return (
    <details className="rounded-2xl border-2 border-dashed border-danger p-4">
      <summary className="cursor-pointer font-extrabold text-danger">Cancel event</summary>
      <div className="mt-4 grid gap-3">
        <label className="field">
          <span>Message to ticket holders (optional)</span>
          <textarea className="input min-h-24 py-3" maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
        </label>
        <button type="button" className="btn justify-self-start border-danger bg-danger text-cream" onClick={cancel} disabled={busy}>
          {busy && <span className="spinner" aria-hidden="true" />}
          Cancel event and notify everyone
        </button>
        {error && <FormError message={error} />}
      </div>
    </details>
  )
}
