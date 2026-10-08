import { useSearchParams } from 'react-router'
import { Coverflow } from '../components/Coverflow'
import { EventCard, EventCardSkeleton } from '../components/EventCard'
import { SearchBar } from '../components/SearchBar'
import { Select } from '../components/Select'
import { Sparkle, TicketStub } from '../components/TicketStub'
import { findCategory } from '../lib/categories'
import { listEventCities, listPublishedEvents, WHEN_OPTIONS } from '../lib/events'
import { useAsync } from '../lib/useAsync'

export function Home() {
  const [params, setParams] = useSearchParams()
  const q = params.get('q')
  const cat = findCategory(params.get('cat'))
  const city = params.get('city')
  const when = params.get('when')
  const filtered = Boolean(q || cat || city || when)

  const events = useAsync(() => listPublishedEvents({ q, cat: cat?.id, city, when }), [q, cat?.id, city, when])
  const cities = useAsync(listEventCities, [])

  function setParam(key: string, value: string) {
    const p = new URLSearchParams(params)
    if (value) p.set(key, value)
    else p.delete(key)
    setParams(p, { replace: true })
  }

  const list = events.data ?? []
  const showCoverflow = !filtered && list.length >= 3

  return (
    <section>
      <div className="mb-4 flex items-end justify-between gap-4 lg:mb-0">
        <h1 className="text-[3.5rem] sm:text-[5rem]">Events</h1>
        <Sparkle className="wobble mb-3 h-10 w-10 sm:h-12 sm:w-12" fill="var(--lemon)" />
      </div>

      <SearchBar />

      <div className="mt-6 flex flex-wrap items-center justify-center gap-3 lg:mt-0">
        <Select aria-label="City" value={city ?? ''} onChange={(e) => setParam('city', e.target.value)} className="min-w-40">
          <option value="">All cities</option>
          {(cities.data ?? []).map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
          {city && !(cities.data ?? []).includes(city) && <option value={city}>{city}</option>}
        </Select>
        <Select aria-label="When" value={when ?? ''} onChange={(e) => setParam('when', e.target.value)} className="min-w-40">
          {WHEN_OPTIONS.map((w) => (
            <option key={w.id} value={w.id}>
              {w.label}
            </option>
          ))}
        </Select>
        {filtered && (
          <button type="button" onClick={() => setParams({}, { replace: true })} className="btn btn-quiet min-h-11 rounded-full">
            Clear
          </button>
        )}
      </div>

      {events.error && (
        <p role="alert" className="mt-8 rounded-xl border-2 border-ink bg-danger-soft px-4 py-3 font-bold text-danger">
          Could not load events: {events.error.message}
        </p>
      )}

      {showCoverflow && (
        <div className="mt-12">
          <h2 className="mb-6 text-3xl sm:text-4xl">Up next</h2>
          <Coverflow events={list.slice(0, 5)} />
        </div>
      )}

      <div className="mt-12">
        {list.length > 0 && (
          <h2 className="mb-6 text-3xl sm:text-4xl">{filtered ? `${list.length} found` : 'All upcoming'}</h2>
        )}
        {events.loading && !events.data ? (
          <div className="grid gap-6 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
            {Array.from({ length: 4 }, (_, i) => (
              <EventCardSkeleton key={i} />
            ))}
          </div>
        ) : list.length > 0 ? (
          <div
            className={`grid gap-6 transition-opacity sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4 ${events.loading ? 'opacity-60' : ''}`}
            aria-busy={events.loading}
          >
            {list.map((ev) => (
              <EventCard key={ev.id} event={ev} />
            ))}
          </div>
        ) : (
          !events.error && (
            <div className="slab grid place-items-center gap-6 bg-paper px-6 py-12 text-center sm:py-16">
              <TicketStub face className="w-full max-w-[300px] rotate-[3deg]" fill="var(--mint)" row="Z" seat="00" />
              <p className="font-display text-3xl font-extrabold tracking-tight">{filtered ? 'No events match' : 'No events yet'}</p>
            </div>
          )
        )}
      </div>
    </section>
  )
}
