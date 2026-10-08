import { useState } from 'react'
import { Link } from 'react-router'
import type { EventCardData } from '../lib/events'
import { dateStamp } from '../lib/format'
import { EventBanner } from './EventCard'

/**
 * "Up next": a 3D card carousel. The centre card faces you; neighbours turn away and recede.
 * Manual only (buttons, tapping a side card); nothing auto-advances.
 */
export function Coverflow({ events }: { events: EventCardData[] }) {
  const [active, setActive] = useState(0)
  const n = events.length
  const go = (i: number) => setActive(((i % n) + n) % n)

  return (
    <section aria-roledescription="carousel" aria-label="Up next" className="relative overflow-x-clip py-2">
      <div className="relative mx-auto [perspective:1400px]">
        {/* Invisible copy of a card: gives the stage its height at every width. */}
        <div className="invisible mx-auto w-[78%] max-w-[560px] border-2 border-transparent" aria-hidden="true">
          <div className="aspect-[16/9]" />
          <p className="px-4 py-3 font-display text-xl font-extrabold sm:text-2xl">&nbsp;</p>
        </div>
        {events.map((ev, i) => {
          let offset = i - active
          if (offset > n / 2) offset -= n
          if (offset < -n / 2) offset += n
          const abs = Math.abs(offset)
          const stamp = dateStamp(ev.starts_at)
          const style = {
            transform: `translateX(calc(-50% + ${offset * 58}%)) translateZ(${-abs * 140}px) rotateY(${offset * -24}deg)`,
            zIndex: 10 - abs,
            opacity: abs > 2 ? 0 : 1,
          }
          const card = (
            <>
              <div className="@container relative aspect-[16/9] overflow-hidden border-b-2 border-ink">
                <EventBanner event={ev} />
                <span className="sticker absolute top-3 left-3 -rotate-6 flex-col rounded-xl bg-paper px-2.5 py-1 leading-none">
                  <span className="font-mono text-[0.625rem] font-bold tracking-widest">{stamp.mon}</span>
                  <span className="font-display text-2xl font-extrabold">{stamp.day}</span>
                </span>
              </div>
              <p className="truncate px-4 py-3 font-display text-xl font-extrabold tracking-tight sm:text-2xl">{ev.title}</p>
            </>
          )
          return offset === 0 ? (
            <Link
              key={ev.id}
              to={`/events/${ev.id}`}
              style={style}
              className="slab absolute top-0 left-1/2 block w-[78%] max-w-[560px] overflow-hidden transition-[transform,opacity] duration-500 ease-[cubic-bezier(0.25,1,0.3,1)] motion-reduce:transition-none"
            >
              {card}
            </Link>
          ) : (
            <button
              key={ev.id}
              type="button"
              onClick={() => go(i)}
              style={style}
              tabIndex={abs > 2 ? -1 : 0}
              aria-label={`Show ${ev.title}`}
              className="slab absolute top-0 left-1/2 block w-[78%] max-w-[560px] overflow-hidden text-left brightness-95 transition-[transform,opacity] duration-500 ease-[cubic-bezier(0.25,1,0.3,1)] motion-reduce:transition-none"
            >
              {card}
            </button>
          )
        })}
      </div>
      {n > 1 && (
        <div className="mt-4 flex items-center justify-center gap-3">
          <button type="button" onClick={() => go(active - 1)} aria-label="Previous event" className="btn btn-quiet h-11 w-11 rounded-full p-0">
            ‹
          </button>
          <span className="tag bg-paper">
            {active + 1} / {n}
          </span>
          <button type="button" onClick={() => go(active + 1)} aria-label="Next event" className="btn btn-quiet h-11 w-11 rounded-full p-0">
            ›
          </button>
        </div>
      )}
    </section>
  )
}
