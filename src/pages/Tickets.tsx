import { Link, useSearchParams } from 'react-router'
import { useAuth } from '../auth/context'
import { Roll } from '../components/Roll'
import { TicketCard } from '../components/TicketCard'
import { TicketQr } from '../components/TicketQr'
import { TicketStub } from '../components/TicketStub'
import { formatLongDate, formatPaise, formatTime } from '../lib/format'
import { groupByEvent, listMyTickets, listRefundsDue } from '../lib/tickets'
import { supabase } from '../lib/supabase'
import { downloadTicketImage } from '../lib/ticketImage'
import { useAsync } from '../lib/useAsync'
import { useNow } from '../lib/useNow'

export function Tickets() {
  const { session } = useAuth()
  const [params] = useSearchParams()
  const justBooked = params.get('booking')
  const userId = session!.user.id
  const now = useNow(60_000)

  const tickets = useAsync(() => listMyTickets(userId), [userId])
  const refunds = useAsync(() => listRefundsDue(userId), [userId])
  const { upcoming, past } = groupByEvent(tickets.data ?? [], now)

  // One batch call signs every QR path (private bucket: the storage policy only lets you sign your own).
  const paths = (tickets.data ?? []).map((t) => t.qr_path).filter((p): p is string => Boolean(p))
  const signed = useAsync(async () => {
    if (!paths.length) return new Map<string, string>()
    const { data, error } = await supabase.storage.from('tickets').createSignedUrls(paths, 60 * 60)
    if (error) throw error
    return new Map(data.filter((d) => d.signedUrl).map((d) => [d.path!, d.signedUrl]))
  }, [paths.join('|')])

  return (
    <section className="mx-auto max-w-5xl">
      <h1 className="mb-8 text-[3.25rem] sm:text-[4.5rem]">My tickets</h1>

      {justBooked && (tickets.data ?? []).some((t) => t.booking_id === justBooked) && (
        <p role="status" className="enter mb-8 rounded-2xl border-2 border-ink bg-mint px-5 py-4 font-display text-2xl font-extrabold tracking-tight shadow-hard-sm">
          You&apos;re in! Your tickets are below.
        </p>
      )}

      {(refunds.data ?? []).map((r) => (
        <p key={r.id} className="mb-4 rounded-2xl border-2 border-ink bg-lemon px-5 py-4 font-bold">
          {r.events?.title}: your payment of {formatPaise(r.amount_paise)} arrived after your seats were released. It will be refunded.
        </p>
      ))}

      {tickets.error && (
        <p role="alert" className="rounded-xl border-2 border-ink bg-danger-soft px-4 py-3 font-bold text-danger">
          {tickets.error.message}
        </p>
      )}

      {tickets.loading && !tickets.data ? (
        <div className="grid gap-6" aria-busy="true">
          <div className="skeleton h-56" />
          <div className="skeleton h-56" />
        </div>
      ) : upcoming.length + past.length === 0 ? (
        <div className="slab grid place-items-center gap-6 px-6 py-14 text-center">
          <TicketStub face className="w-full max-w-[300px] -rotate-3" fill="var(--lemon)" row="?" seat="00" />
          <p className="font-display text-3xl font-extrabold tracking-tight">No tickets yet</p>
          <Link to="/" className="btn btn-primary">
            <Roll>Find an event</Roll>
          </Link>
        </div>
      ) : (
        <div className="grid gap-12">
          {[...upcoming, ...past].map(({ event, tickets: list }) => {
            const isPast = new Date(event.starts_at).getTime() < now
            return (
              <section key={event.id} aria-labelledby={`ev-${event.id}`} className={isPast ? 'opacity-70' : ''}>
                <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
                  <div className="min-w-0">
                    <h2 id={`ev-${event.id}`} className="text-3xl break-words sm:text-4xl">
                      <Link to={`/events/${event.id}`} className="hover:underline">
                        {event.title}
                      </Link>
                    </h2>
                    <p className="mt-2 font-bold text-ink-soft">
                      {formatLongDate(event.starts_at)} · {formatTime(event.starts_at)} · {event.venue}, {event.city}
                    </p>
                  </div>
                  {event.status === 'cancelled' ? (
                    <span className="tag bg-danger-soft text-danger">Cancelled</span>
                  ) : isPast ? (
                    <span className="tag bg-paper">Past</span>
                  ) : (
                    <span className="tag bg-mint">
                      {list.length} ticket{list.length > 1 ? 's' : ''}
                    </span>
                  )}
                </div>
                <div className="grid gap-5 md:grid-cols-2">
                  {list.map((t) => (
                    <TicketCard
                      key={t.id}
                      ticket={t}
                      highlight={t.booking_id === justBooked}
                      qr={<TicketQr code={t.code} signedUrl={t.qr_path ? signed.data?.get(t.qr_path) : null} />}
                      onDownload={() => downloadTicketImage(t)}
                    />
                  ))}
                </div>
              </section>
            )
          })}
        </div>
      )}
    </section>
  )
}
