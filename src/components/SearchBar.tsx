import { useLayoutEffect, useRef, type FormEvent } from 'react'
import { useSearchParams } from 'react-router'
import { CATEGORIES, findCategory } from '../lib/categories'
import { prefersReducedMotion } from '../lib/motion'
import { Roll } from './Roll'

// Where each sticker floats around the bar on wide screens (percent of the stage).
// Full class strings so Tailwind can see them.
const SPOTS = [
  'lg:absolute lg:left-[3%] lg:top-[10%]',
  'lg:absolute lg:right-[5%] lg:top-[6%]',
  'lg:absolute lg:left-[13%] lg:bottom-[6%]',
  'lg:absolute lg:right-[15%] lg:bottom-[10%]',
  'lg:absolute lg:left-[38%] lg:top-[2%]',
  'lg:absolute lg:right-[38%] lg:bottom-[1%]',
]

/**
 * A chunky search pill with category stickers floating around it. Tapping a sticker
 * makes it jump into the bar as the active filter. Query and category live in the URL.
 */
export function SearchBar() {
  const [params, setParams] = useSearchParams()
  const active = findCategory(params.get('cat'))
  const chipRef = useRef<HTMLButtonElement>(null)
  const from = useRef<DOMRect | null>(null)

  // FLIP: start the chip where the sticker was, then let it fly into place.
  useLayoutEffect(() => {
    const chip = chipRef.current
    const start = from.current
    from.current = null
    if (!chip || !start || prefersReducedMotion()) return
    const end = chip.getBoundingClientRect()
    chip.animate(
      [
        { transform: `translate(${start.left - end.left}px, ${start.top - end.top}px) rotate(${active?.tilt ?? 0}deg) scale(1.1)` },
        { transform: 'translate(0, 0) rotate(0) scale(1)' },
      ],
      { duration: 420, easing: 'cubic-bezier(0.3, 1.35, 0.5, 1)' },
    )
  }, [active])

  function update(next: { q?: string | null; cat?: string | null }) {
    const p = new URLSearchParams(params)
    for (const [k, v] of Object.entries(next)) {
      if (v) p.set(k, v)
      else p.delete(k)
    }
    setParams(p, { replace: true })
  }

  function pick(id: string, el: HTMLElement) {
    from.current = el.getBoundingClientRect()
    update({ cat: active?.id === id ? null : id })
  }

  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    update({ q: String(new FormData(e.currentTarget).get('q')).trim() || null })
  }

  const stickers = CATEGORIES.map((c, i) => {
    const isActive = active?.id === c.id
    return (
      <button
        key={c.id}
        type="button"
        onClick={(e) => pick(c.id, e.currentTarget)}
        aria-pressed={isActive}
        style={{ rotate: `${c.tilt}deg` }}
        className={`sticker rounded-full px-4 py-2 text-sm font-extrabold transition-[translate,box-shadow] duration-150 hover:-translate-y-1 hover:shadow-hard active:translate-y-0.5 active:shadow-none ${c.tint} ${
          isActive ? 'invisible' : ''
        } ${SPOTS[i]}`}
      >
        {c.label}
      </button>
    )
  })

  return (
    <div className="relative lg:px-6 lg:py-20">
      <div className="hidden lg:block">
        {stickers}
      </div>
      <form role="search" onSubmit={onSubmit} className="relative z-10 mx-auto max-w-3xl">
        <div className="slab flex items-center gap-2 rounded-full p-1.5 pl-4 sm:p-2 sm:pl-5">
          <svg viewBox="0 0 24 24" className="h-6 w-6 shrink-0" fill="none" stroke="currentColor" strokeWidth="2.6" aria-hidden="true">
            <circle cx="10.5" cy="10.5" r="6.5" />
            <path d="m15.5 15.5 5 5" strokeLinecap="round" />
          </svg>
          {active && (
            <button
              ref={chipRef}
              type="button"
              onClick={() => update({ cat: null })}
              className={`sticker shrink-0 rounded-full px-3 py-1 text-sm font-extrabold whitespace-nowrap ${active.tint}`}
              aria-label={`Remove ${active.label} filter`}
            >
              {active.label} <span aria-hidden="true">×</span>
            </button>
          )}
          <input
            name="q"
            defaultValue={params.get('q') ?? ''}
            key={params.get('q') ?? ''}
            placeholder="Search events"
            aria-label="Search events"
            className="min-w-0 flex-1 bg-transparent text-base font-bold outline-none placeholder:text-ink-soft/70 sm:text-lg"
          />
          <button className="btn btn-primary min-h-11 rounded-full px-5 sm:min-h-12 sm:px-6">
            <Roll>Search</Roll>
          </button>
        </div>
      </form>
      {/* Phones and tablets: the stickers sit in a row under the bar. */}
      <div className="mt-6 flex flex-wrap justify-center gap-3 lg:hidden">{stickers}</div>
    </div>
  )
}
