import { memo } from 'react'
import { formatPaise } from '../lib/format'
import { groupRows, isFree, tierBg, type Seat, type Tier } from '../lib/seats'

type Props = {
  tiers: Tier[]
  seats: Seat[]
  now: number
  /** Seats the viewer has picked (before holding) or holds. */
  selected?: ReadonlySet<string>
  /** Seats held by the viewer right now (from my_holds()). */
  mine?: ReadonlySet<string>
  onToggle?: (seat: Seat) => void
  compact?: boolean
}

/**
 * The stage is at the top; rows run A (front) to the back. Seats are tier-coloured;
 * held-by-others seats are hatched, booked ones solid ink. Hovering a seat swells it and its
 * neighbours (CSS only, see .seat-row in index.css).
 */
export const SeatMap = memo(function SeatMap({ tiers, seats, now, selected, mine, onToggle, compact = false }: Props) {
  const tierById = new Map(tiers.map((t) => [t.id, t]))
  const rows = groupRows(seats)
  const size = compact ? 'h-5 w-5 sm:h-6 sm:w-6' : 'h-6 w-6 sm:h-7 sm:w-7'

  return (
    <div className="overflow-x-auto overscroll-x-contain pb-2">
      <div className="mx-auto w-max min-w-full px-2">
        <div className="mx-auto mb-6 max-w-md rounded-b-[2rem] border-2 border-t-0 border-ink bg-ink py-2 text-center font-mono text-xs font-bold tracking-[0.4em] text-cream">
          STAGE
        </div>
        <div className="grid gap-1.5">
          {rows.map((row) => (
            <div key={row.label} className="flex items-center justify-center gap-2">
              <span className="w-6 shrink-0 text-right font-mono text-xs font-bold">{row.label}</span>
              <div className="seat-row flex gap-1">
                {row.seats.map((seat) => {
                  const tier = tierById.get(seat.tier_id)
                  const isMine = mine?.has(seat.id) ?? false
                  const isSelected = (selected?.has(seat.id) ?? false) || isMine
                  const free = isFree(seat, now)
                  const taken = !free && !isMine
                  const label = `Row ${seat.row_label} seat ${seat.seat_number}, ${tier?.name ?? ''} ${tier ? formatPaise(tier.price_paise) : ''}, ${
                    isSelected ? 'selected' : taken ? (seat.status === 'booked' ? 'sold' : 'on hold') : 'available'
                  }`
                  return (
                    <button
                      key={seat.id}
                      type="button"
                      data-seat={seat.id}
                      aria-label={label}
                      aria-pressed={onToggle ? isSelected : undefined}
                      disabled={!onToggle || taken}
                      onClick={onToggle ? () => onToggle(seat) : undefined}
                      className={`seat relative grid shrink-0 place-items-center rounded-t-[0.55rem] rounded-b-[0.25rem] border-2 border-ink text-[0.6rem] font-extrabold ${size} ${
                        isSelected
                          ? 'bg-ink text-cream'
                          : taken
                            ? seat.status === 'booked'
                              ? 'seat-booked'
                              : 'seat-held'
                            : tierBg(tier?.color)
                      } ${onToggle && !taken ? 'cursor-pointer' : 'cursor-default'}`}
                    >
                      {isSelected ? '✓' : null}
                    </button>
                  )
                })}
              </div>
              <span className="w-6 shrink-0 font-mono text-xs font-bold">{row.label}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
})

export function SeatLegend({ tiers, seats, now }: { tiers: Tier[]; seats: Seat[]; now: number }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      {tiers.map((t) => {
        const left = seats.filter((s) => s.tier_id === t.id && isFree(s, now)).length
        return (
          <span key={t.id} className="inline-flex items-center gap-2 rounded-full border-2 border-ink bg-paper py-1 pr-3 pl-1.5 text-sm font-extrabold">
            <span className={`h-5 w-5 rounded-t-[0.45rem] rounded-b-[0.2rem] border-2 border-ink ${tierBg(t.color)}`} aria-hidden="true" />
            {t.name} {t.price_paise === 0 ? 'Free' : formatPaise(t.price_paise)}
            <span className="font-semibold text-ink-soft">· {left} left</span>
          </span>
        )
      })}
      <span className="inline-flex items-center gap-2 text-sm font-bold">
        <span className="seat-held h-5 w-5 rounded-t-[0.45rem] rounded-b-[0.2rem] border-2 border-ink" aria-hidden="true" /> On hold
      </span>
      <span className="inline-flex items-center gap-2 text-sm font-bold">
        <span className="seat-booked h-5 w-5 rounded-t-[0.45rem] rounded-b-[0.2rem] border-2 border-ink" aria-hidden="true" /> Sold
      </span>
    </div>
  )
}
