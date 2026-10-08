import { useState } from 'react'
import { useNavigate } from 'react-router'
import { formatPaise } from '../lib/format'
import { createOrder, openRazorpay, type DemoOrder } from '../lib/payments'
import { DemoCheckout } from './DemoCheckout'
import { Roll } from './Roll'

/**
 * "Pay ₹X" in the checkout bar while a hold is active. The server picks the path: free seats are
 * confirmed at once, Razorpay opens when it is configured, otherwise the built-in test checkout.
 */
export function PayButton({ eventId, totalPaise, onError }: { eventId: string; totalPaise: number; onError: (message: string) => void }) {
  const navigate = useNavigate()
  const [busy, setBusy] = useState(false)
  const [demo, setDemo] = useState<DemoOrder | null>(null)
  const done = (bookingId: string) => navigate(`/tickets?booking=${bookingId}`)

  async function pay() {
    setBusy(true)
    try {
      const order = await createOrder(eventId)
      if (order.free) return done(order.booking_id)
      if (order.demo) {
        setDemo(order)
        setBusy(false)
        return
      }
      const result = await openRazorpay(order, () => setBusy(false))
      if (result) done(result.bookingId)
    } catch (e) {
      onError(e instanceof Error ? e.message : String(e))
      setBusy(false)
    }
  }

  return (
    <>
      <button type="button" className="btn btn-primary min-h-11" onClick={pay} disabled={busy}>
        {busy && <span className="spinner" aria-hidden="true" />}
        <Roll>{totalPaise === 0 ? 'Get free tickets' : `Pay ${formatPaise(totalPaise)}`}</Roll>
      </button>
      {demo && <DemoCheckout order={demo} onPaid={done} onClose={() => setDemo(null)} />}
    </>
  )
}
