import { Link, useParams } from 'react-router'
import { useAuth } from '../auth/context'
import { EventBanner } from '../components/EventCard'
import { SeatPicker } from '../components/SeatPicker'
import { Reviews } from '../components/Reviews'
import { Roll } from '../components/Roll'
import { Sparkle, TicketStub } from '../components/TicketStub'
import { findCategory } from '../lib/categories'
import { formatLongDate, formatPaise, formatTime } from '../lib/format'
import { isFree, priceLabel } from '../lib/seats'
import { useLiveSeatMap } from '../lib/useLiveSeatMap'
import { useEvent } from '../lib/eventHooks'
import { useNow } from '../lib/useNow'

export function EventPage() {
  const { id } = useParams()
  const { session } = useAuth()
  const event = useEvent(id)
  const now = useNow()
  const map = useLiveSeatMap(id)

  if (event.loading && !event.data) {
    return (
      <div className="mx-auto grid max-w-6xl gap-6" aria-busy="true">
        <div className="skeleton aspect-[16/9] max-h-[560px]" />
        <div className="skeleton h-14 w-2/3" />
      </div>
    )
  }

  const ev = event.data
  if (!ev) {
    return (
      <div className="mx-auto grid max-w-md place-items-center gap-6 py-10 text-center">
        <TicketStub face className="w-full max-w-[300px] -rotate-6" fill="var(--lilac)" row="?" seat="00" />
        <h1 className="text-[2.75rem]">Event not found</h1>
        <p className="font-semibold text-ink-soft">It may have been unpublished.</p>
        <Link to="/" className="btn btn-primary">
          <Roll>Back to events</Roll>
        </Link>
      </div>
    )
  }

  const cat = findCategory(ev.category)
  const { tiers, seats } = map
  const price = priceLabel(tiers, formatPaise)
  const seatsLeft = seats.filter((s) => isFree(s, now)).length
  const isOwner = session?.user.id === ev.organizer_id
  const past = new Date(ev.starts_at).getTime() < now

  return (
    <article className="mx-auto max-w-6xl">
      <div className="mb-6 flex flex-wrap items-center gap-2">
        <Link to="/" className="tag bg-paper hover:bg-lemon">
          ← Events
        </Link>
        <span className={`tag ${cat?.tint ?? 'bg-paper'}`}>{cat?.label ?? ev.category}</span>
        {ev.status !== 'published' && (
          <span className={`tag ${ev.status === 'cancelled' ? 'bg-danger-soft text-danger' : 'bg-paper'}`}>{ev.status}</span>
        )}
        {isOwner && (
          <Link to={`/organizer/events/${ev.id}`} className="btn btn-quiet ml-auto min-h-10 px-4 text-sm">
            <Roll>Manage event</Roll>
          </Link>
        )}
      </div>

      {ev.status === 'draft' && isOwner && (
        <p role="status" className="mb-6 flex flex-wrap items-center gap-3 rounded-2xl border-2 border-ink bg-lemon px-5 py-4 font-bold shadow-hard-sm">
          <span className="flex-1">This is a draft: only you can see this page. Publish it to put it on sale.</span>
          <Link to={`/organizer/events/${ev.id}`} className="btn btn-primary min-h-10">
            <Roll>Publish</Roll>
          </Link>
        </p>
      )}

      {/* Big and whole: the banner keeps its 16:9 frame at every width. */}
      <div className="slab @container relative aspect-[16/9] max-h-[620px] w-full overflow-hidden">
        <EventBanner event={ev} />
      </div>

      <div className="mt-10 grid gap-10 lg:grid-cols-[1.4fr_1fr]">
        <div className="min-w-0">
          <h1 className="text-[2.75rem] break-words sm:text-[4.25rem]">{ev.title}</h1>
          <p className="mt-4 text-lg font-bold text-ink-soft">by {ev.host_name}</p>
          {ev.status === 'cancelled' && (
            <p className="mt-6 rounded-xl border-2 border-ink bg-danger-soft px-4 py-3 font-bold text-danger">
              This event has been cancelled.
            </p>
          )}
          {ev.description && <p className="mt-8 text-lg leading-relaxed font-medium whitespace-pre-line">{ev.description}</p>}
        </div>

        <aside className="grid content-start gap-4">
          <div className="slab bg-lemon p-5">
            <p className="tag bg-paper">When</p>
            <p className="mt-3 font-display text-2xl font-extrabold tracking-tight">{formatLongDate(ev.starts_at)}</p>
            <p className="mt-1 text-lg font-bold">{formatTime(ev.starts_at)}</p>
            {past && <p className="mt-2 font-bold text-ink-soft">This event has already started.</p>}
          </div>
          <div className="slab bg-mint p-5">
            <p className="tag bg-paper">Where</p>
            <p className="mt-3 font-display text-2xl font-extrabold tracking-tight">{ev.venue}</p>
            <p className="mt-1 text-lg font-bold">{ev.city}</p>
          </div>
          {tiers.length > 0 && (
            <div className="slab relative overflow-hidden bg-lilac p-5">
              <Sparkle className="absolute -right-4 -bottom-4 h-20 w-20 opacity-80" fill="var(--paper)" />
              <p className="tag bg-paper">Tickets</p>
              <p className="mt-3 font-display text-2xl font-extrabold tracking-tight">
                {price === 'Free' ? 'Free entry' : price && price.charAt(0).toUpperCase() + price.slice(1)}
              </p>
              <p className="mt-1 text-lg font-bold">{seatsLeft} of {seats.length} seats left</p>
            </div>
          )}
        </aside>
      </div>

      {seats.length > 0 && (
        <section className="mt-14" aria-labelledby="seats-heading">
          <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
            <h2 id="seats-heading" className="text-[2.25rem] sm:text-[3rem]">
              Seats
            </h2>
            <div className="flex flex-wrap items-center gap-2" aria-live="polite">
              {map.viewers > 0 && (
                <span className="tag bg-paper">{map.viewers === 1 ? 'Only you here' : `${map.viewers} people viewing`}</span>
              )}
              <span className={`tag ${map.live ? 'bg-mint' : 'bg-paper'}`} title={map.live ? 'Seats update as people pick them' : 'Connecting'}>
                <span className={`live-dot ${map.live ? '' : 'live-dot-off'}`} aria-hidden="true" />
                {map.live ? 'Live' : 'Connecting'}
              </span>
            </div>
          </div>
          <SeatPicker
            eventId={ev.id}
            onSale={ev.status === 'published' && !past}
            tiers={tiers}
            seats={seats}
            reloadSeats={map.reload}
          />
        </section>
      )}

      {ev.status !== 'draft' && <Reviews eventId={ev.id} />}
    </article>
  )
}
