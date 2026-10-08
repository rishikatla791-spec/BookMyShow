import { Link } from 'react-router'
import { findCategory } from '../lib/categories'
import { bannerUrl, type EventCardData } from '../lib/events'
import { dateStamp, formatPaise, formatTime } from '../lib/format'
import { fromPrice } from '../lib/seats'
import { Sparkle } from './TicketStub'

const STATUS_TAG = {
  draft: 'bg-paper',
  published: 'bg-mint',
  cancelled: 'bg-danger-soft text-danger',
} as const

/** Banner or, when there is none, a poster in the category's colour. */
export function EventBanner({ event, className = '' }: { event: Pick<EventCardData, 'banner_path' | 'category' | 'title'>; className?: string }) {
  const url = bannerUrl(event.banner_path)
  const cat = findCategory(event.category)
  if (url) {
    return <img src={url} alt="" loading="lazy" className={`h-full w-full object-cover ${className}`} />
  }
  return (
    <div className={`relative grid h-full w-full place-items-center overflow-hidden ${cat?.tint ?? 'bg-lemon'} ${className}`} aria-hidden="true">
      <Sparkle className="absolute -top-6 -left-6 h-28 w-28 opacity-90" fill="var(--paper)" />
      <Sparkle className="absolute right-6 bottom-5 h-10 w-10" fill="var(--ink)" />
      <span className="px-6 text-center font-display text-[clamp(1.75rem,5cqw,3rem)] leading-none font-extrabold tracking-tight">
        {cat?.label ?? 'Event'}
      </span>
    </div>
  )
}

export function EventCard({ event, to, showStatus = false }: { event: EventCardData; to?: string; showStatus?: boolean }) {
  const stamp = dateStamp(event.starts_at)
  const cat = findCategory(event.category)
  const from = fromPrice(event.price_tiers)
  return (
    <Link
      to={to ?? `/events/${event.id}`}
      className="group slab block overflow-hidden transition-[translate,box-shadow] duration-200 hover:-translate-x-0.5 hover:-translate-y-1 hover:shadow-hard-lg active:translate-x-0 active:translate-y-0.5 active:shadow-hard-sm"
    >
      <div className="@container relative aspect-[16/9] overflow-hidden border-b-2 border-ink">
        <EventBanner event={event} className="transition-transform duration-500 group-hover:scale-[1.03]" />
        <span className="sticker absolute top-3 left-3 -rotate-6 flex-col rounded-xl bg-paper px-2.5 py-1 leading-none">
          <span className="font-mono text-[0.625rem] font-bold tracking-widest">{stamp.mon}</span>
          <span className="font-display text-2xl font-extrabold">{stamp.day}</span>
        </span>
        <span className={`tag absolute top-3 right-3 ${cat?.tint ?? 'bg-paper'}`}>{cat?.label ?? event.category}</span>
        {showStatus ? (
          <span className={`tag absolute right-3 bottom-3 ${STATUS_TAG[event.status]}`}>{event.status}</span>
        ) : (
          from !== null && (
            <span className="sticker absolute right-3 bottom-3 rotate-3 rounded-full bg-paper px-3 py-1 text-sm font-extrabold">
              {from === 0 ? 'Free' : `from ${formatPaise(from)}`}
            </span>
          )
        )}
      </div>
      <div className="p-4 sm:p-5">
        <h3 className="line-clamp-2 text-[1.5rem] leading-[1.05]">{event.title}</h3>
        <p className="mt-2 truncate text-sm font-bold text-ink-soft">by {event.host_name}</p>
        <p className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm font-semibold">
          <span>{formatTime(event.starts_at)}</span>
          <span aria-hidden="true">·</span>
          <span className="truncate">
            {event.venue}, {event.city}
          </span>
        </p>
      </div>
    </Link>
  )
}

export function EventCardSkeleton() {
  return (
    <div className="slab overflow-hidden" aria-hidden="true">
      <div className="skeleton aspect-[16/9] rounded-none border-0 border-b-2" />
      <div className="grid gap-3 p-5">
        <div className="skeleton h-7 w-3/4" />
        <div className="skeleton h-4 w-1/2" />
      </div>
    </div>
  )
}
