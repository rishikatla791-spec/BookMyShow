import { useState, type ReactNode } from 'react'
import { formatPaise } from '../lib/format'
import { tierBg } from '../lib/seats'
import type { MyTicket } from '../lib/tickets'
import { SplitFlap } from './SplitFlap'

/**
 * One seat, one stub: perforated between the seat details and the QR, with punched notches.
 * `qr` is the right-hand part (the QR image, from M7).
 */
type Props = { ticket: MyTicket; highlight?: boolean; qr?: ReactNode; onDownload?: () => Promise<void> }

export function TicketCard({ ticket, highlight = false, qr, onDownload }: Props) {
  const [saving, setSaving] = useState(false)
  const seat = ticket.seats
  const tier = seat?.price_tiers
  const checkedIn = Boolean(ticket.checked_in_at)

  return (
    <article
      className={`relative flex overflow-hidden rounded-2xl border-2 border-ink bg-paper shadow-hard ${highlight ? 'ring-4 ring-lemon ring-offset-2 ring-offset-cream' : ''}`}
      aria-label={`Ticket: row ${seat?.row_label} seat ${seat?.seat_number}`}
    >
      <div className={`flex min-w-0 flex-1 flex-col justify-between gap-4 p-5 ${tierBg(tier?.color)}`}>
        <div className="flex flex-wrap items-center gap-2">
          <span className="tag bg-paper">{tier?.name ?? 'Seat'}</span>
          {tier && <span className="text-sm font-extrabold">{tier.price_paise === 0 ? 'Free' : formatPaise(tier.price_paise)}</span>}
        </div>
        <div className="grid gap-2">
          <span className="font-mono text-xs font-bold tracking-[0.2em]">ADMIT ONE</span>
          <SplitFlap text={`ROW ${seat?.row_label ?? '?'}`} className="text-3xl" />
          <SplitFlap text={`SEAT ${seat?.seat_number ?? '?'}`} className="text-lg" delay={300} />
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="font-mono text-[0.65rem] font-bold tracking-wider opacity-70">#{ticket.code.slice(0, 8).toUpperCase()}</span>
          {onDownload && (
            <button
              type="button"
              disabled={saving}
              onClick={async () => {
                setSaving(true)
                try {
                  await onDownload()
                } finally {
                  setSaving(false)
                }
              }}
              className="btn btn-quiet min-h-8 rounded-full px-3 text-xs"
            >
              {saving && <span className="spinner" aria-hidden="true" />}
              Save image
            </button>
          )}
        </div>
      </div>

      {/* Perforation with punched notches */}
      <div className="relative w-0 border-l-2 border-dashed border-ink" aria-hidden="true">
        <span className="absolute -top-3 -left-3 h-6 w-6 rounded-full border-2 border-ink bg-cream" />
        <span className="absolute -bottom-3 -left-3 h-6 w-6 rounded-full border-2 border-ink bg-cream" />
      </div>

      <div className="relative grid w-[42%] max-w-[200px] shrink-0 place-items-center p-4">
        {qr ?? <span className="text-center text-sm font-bold text-ink-soft">QR code on its way</span>}
        {checkedIn && (
          <span className="absolute inset-0 grid place-items-center bg-paper/70">
            <span className="-rotate-12 rounded-lg border-4 border-success px-3 py-1 font-display text-2xl font-extrabold tracking-tight text-success">
              CHECKED IN
            </span>
          </span>
        )}
      </div>
    </article>
  )
}
