import { useSearchParams } from 'react-router'
import { SearchBar } from '../components/SearchBar'
import { Sparkle, TicketStub } from '../components/TicketStub'
import { findCategory } from '../lib/categories'

export function Home() {
  const [params] = useSearchParams()
  const q = params.get('q')
  const cat = findCategory(params.get('cat'))
  const filtered = Boolean(q || cat)

  return (
    <section>
      <div className="mb-4 flex items-end justify-between gap-4 lg:mb-0">
        <h1 className="text-[3.5rem] sm:text-[5rem]">Events</h1>
        <Sparkle className="wobble mb-3 h-10 w-10 sm:h-12 sm:w-12" fill="var(--lemon)" />
      </div>

      <SearchBar />

      {/* Events arrive in M2; until then the list is honestly empty. */}
      <div className="slab mt-10 grid place-items-center gap-6 bg-paper px-6 py-12 text-center sm:py-16">
        <TicketStub face className="w-full max-w-[300px] rotate-[3deg]" fill="var(--mint)" row="Z" seat="00" />
        <div>
          <p className="font-display text-3xl font-extrabold tracking-tight">{filtered ? 'No events match' : 'No events yet'}</p>
          {filtered && (
            <p className="mt-2 font-semibold text-ink-soft">
              {[q && `"${q}"`, cat?.label].filter(Boolean).join(' in ')}
            </p>
          )}
        </div>
      </div>
    </section>
  )
}
