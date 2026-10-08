import { useEffect, useRef, useState, type FormEvent } from 'react'
import { createPortal } from 'react-dom'
import { formatPaise } from '../lib/format'
import { payDemo, type DemoOrder } from '../lib/payments'
import { Roll } from './Roll'

const TEST_CARDS = [
  { number: '4111 1111 1111 1111', label: 'succeeds', tint: 'bg-mint' },
  { number: '4000 0000 0000 0002', label: 'declines', tint: 'bg-pink' },
] as const

const group4 = (digits: string) => digits.replace(/\D/g, '').slice(0, 16).replace(/(\d{4})(?=\d)/g, '$1 ')

/**
 * The built-in test checkout (used while Razorpay keys are not configured). Looks and behaves like
 * a card sheet, but only Razorpay's published test cards work and no money moves. The server
 * (demo-payment) checks the card and confirms the booking.
 */
export function DemoCheckout({ order, onPaid, onClose }: { order: DemoOrder; onPaid: (bookingId: string) => void; onClose: () => void }) {
  const [number, setNumber] = useState<string>(TEST_CARDS[0].number)
  // A safely-future expiry, two years ahead.
  const [expiry, setExpiry] = useState(() => `12/${String((new Date().getFullYear() + 2) % 100).padStart(2, '0')}`)
  const [cvv, setCvv] = useState('123')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<{ text: string; declined: boolean } | null>(null)
  const first = useRef<HTMLInputElement>(null)

  useEffect(() => {
    first.current?.focus()
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !busy && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [busy, onClose])

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    // A beat of "processing" so the flow reads like a real payment; the server does the real work.
    const [result] = await Promise.allSettled([payDemo(order.order_id, { number, expiry, cvv }), new Promise((r) => setTimeout(r, 900))])
    if (result.status === 'fulfilled') return onPaid(result.value.bookingId)
    const text = result.reason instanceof Error ? result.reason.message : 'Payment failed'
    setError({ text, declined: /declined/i.test(text) })
    setBusy(false)
  }

  const digits = number.replace(/\D/g, '')
  const shown = (digits + '•'.repeat(16)).slice(0, 16).replace(/(.{4})(?=.)/g, '$1 ')

  // Portalled to <body>: the checkout bar has a backdrop blur, and a backdrop-filter ancestor would
  // become the containing block for this fixed overlay (squeezing it into the bar).
  return createPortal(
    <div className="fixed inset-0 z-[60] grid place-items-center overflow-y-auto bg-ink/60 p-4" onClick={() => !busy && onClose()}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="demo-pay-title"
        className="enter slab my-auto w-full max-w-md bg-paper p-6 sm:p-7"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <span className="tag -rotate-2 bg-lemon">Test payment</span>
            <p className="mt-2 text-sm font-bold text-ink-soft">No real money. Razorpay&apos;s test cards only.</p>
          </div>
          <button type="button" onClick={onClose} disabled={busy} aria-label="Close" className="sticker h-9 w-9 rounded-full bg-paper text-lg font-extrabold">
            ×
          </button>
        </div>

        <h2 id="demo-pay-title" className="mt-5 text-[2.5rem] leading-none">
          {formatPaise(order.amount)}
        </h2>
        <p className="mt-1 truncate font-bold">{order.event_title}</p>

        {/* The card, filling in as you type. */}
        <div className="relative mt-5 aspect-[1.586] w-full overflow-hidden rounded-2xl border-2 border-ink bg-ink p-5 text-cream shadow-hard" aria-hidden="true">
          <span className="block h-8 w-11 rounded-md border-2 border-cream/60 bg-lemon" />
          <p className="mt-6 font-mono text-[1.35rem] tracking-[0.12em] sm:text-2xl">{shown}</p>
          <div className="mt-4 flex justify-between font-mono text-sm">
            <span>{order.email ?? 'TEST CARDHOLDER'}</span>
            <span>{expiry || 'MM/YY'}</span>
          </div>
          <span className="absolute top-5 right-5 font-display text-xl font-extrabold text-lemon">TEST</span>
        </div>

        <div className="mt-4 flex flex-wrap gap-2">
          {TEST_CARDS.map((c) => (
            <button key={c.number} type="button" onClick={() => setNumber(c.number)} className={`tag cursor-pointer ${c.tint}`}>
              {c.number.slice(-4)} {c.label}
            </button>
          ))}
        </div>

        <form onSubmit={submit} className="mt-5 grid gap-4">
          <label className="field">
            <span>Card number</span>
            <input
              ref={first}
              className="input font-mono tracking-wider"
              inputMode="numeric"
              autoComplete="off"
              value={number}
              onChange={(e) => setNumber(group4(e.target.value))}
              required
            />
          </label>
          <div className="grid grid-cols-2 gap-4">
            <label className="field">
              <span>Expiry</span>
              <input className="input font-mono" inputMode="numeric" autoComplete="off" placeholder="MM/YY" maxLength={5} value={expiry} onChange={(e) => setExpiry(e.target.value)} required />
            </label>
            <label className="field">
              <span>CVV</span>
              <input className="input font-mono" inputMode="numeric" autoComplete="off" maxLength={3} value={cvv} onChange={(e) => setCvv(e.target.value.replace(/\D/g, ''))} required />
            </label>
          </div>
          {error && (
            <p role="alert" className={`rounded-xl border-2 border-ink px-4 py-3 font-bold ${error.declined ? 'bg-danger-soft text-danger' : 'bg-lemon'}`}>
              {error.text}
            </p>
          )}
          <button className="btn btn-primary w-full" disabled={busy}>
            {busy && <span className="spinner" aria-hidden="true" />}
            {busy ? 'Processing…' : <Roll>{`Pay ${formatPaise(order.amount)}`}</Roll>}
          </button>
        </form>
      </div>
    </div>,
    document.body,
  )
}
