import { useState } from 'react'
import { useNavigate } from 'react-router'
import { formatPaise } from '../lib/format'
import { checkout } from '../lib/payments'
import { Roll } from './Roll'

/** "Pay ₹X" in the checkout bar while a hold is active. */
export function PayButton({ eventId, totalPaise, onError }: { eventId: string; totalPaise: number; onError: (message: string) => void }) {
  const navigate = useNavigate()
  const [busy, setBusy] = useState(false)

  async function pay() {
    setBusy(true)
    try {
      const result = await checkout(eventId, () => setBusy(false))
      if (result) navigate(`/tickets?booking=${result.bookingId}`)
    } catch (e) {
      onError(e instanceof Error ? e.message : String(e))
      setBusy(false)
    }
  }

  return (
    <button type="button" className="btn btn-primary min-h-11" onClick={pay} disabled={busy}>
      {busy && <span className="spinner" aria-hidden="true" />}
      <Roll>{totalPaise === 0 ? 'Get free tickets' : `Pay ${formatPaise(totalPaise)}`}</Roll>
    </button>
  )
}
