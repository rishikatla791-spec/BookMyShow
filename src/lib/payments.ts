import { FunctionsHttpError } from '@supabase/supabase-js'
import { supabase } from './supabase'

export type DemoOrder = {
  demo: true
  free?: false
  booking_id: string
  order_id: string
  amount: number
  currency: string
  expires_at: string
  event_title: string
  email: string | null
}

type CreateOrderResponse =
  | { free: true; demo?: false; booking_id: string; status: string }
  | DemoOrder
  | {
      free?: false
      demo?: false
      booking_id: string
      order_id: string
      amount: number
      currency: string
      key_id: string
      expires_at: string
      event_title: string
      email: string | null
    }

type RazorpaySuccess = { razorpay_order_id: string; razorpay_payment_id: string; razorpay_signature: string }

type RazorpayInstance = { open: () => void; on: (event: string, cb: (r: { error?: { description?: string } }) => void) => void }
declare global {
  interface Window {
    Razorpay?: new (options: Record<string, unknown>) => RazorpayInstance
  }
}

/** Edge Function errors carry a JSON body with { error }: surface that message. */
export async function functionError(error: unknown): Promise<string> {
  if (error instanceof FunctionsHttpError) {
    const body = await error.context.json().catch(() => null)
    if (body?.error) return String(body.error)
  }
  return error instanceof Error ? error.message : 'Something went wrong'
}

let scriptPromise: Promise<void> | null = null
function loadCheckoutScript() {
  scriptPromise ??= new Promise<void>((resolve, reject) => {
    const s = document.createElement('script')
    s.src = 'https://checkout.razorpay.com/v1/checkout.js'
    s.async = true
    s.onload = () => resolve()
    s.onerror = () => {
      scriptPromise = null
      reject(new Error('Could not load the payment window. Check your connection and try again.'))
    }
    document.head.appendChild(s)
  })
  return scriptPromise
}

/** The webhook may confirm before (or instead of) confirm-payment: poll the booking briefly. */
async function waitForConfirmation(bookingId: string, ms = 20_000) {
  const until = Date.now() + ms
  while (Date.now() < until) {
    const { data } = await supabase.from('bookings').select('status').eq('id', bookingId).maybeSingle()
    if (data?.status === 'confirmed') return true
    if (data?.status === 'refund_pending') throw new Error('Those seats were taken before your payment arrived. Your money will be refunded.')
    await new Promise((r) => setTimeout(r, 1500))
  }
  return false
}

export type CheckoutResult = { bookingId: string }
export type RazorpayOrder = Exclude<CreateOrderResponse, { free: true } | DemoOrder>

/**
 * Step 1 of checkout for the seats the user holds on this event. The browser sends only the event
 * id; the server decides the amount and the provider (free, Razorpay, or the built-in test checkout).
 */
export async function createOrder(eventId: string): Promise<CreateOrderResponse> {
  const { data, error } = await supabase.functions.invoke<CreateOrderResponse>('create-order', { body: { event_id: eventId } })
  if (error || !data) throw new Error(await functionError(error))
  return data
}

/** Built-in test checkout: the demo-payment function checks the test card and confirms. */
export async function payDemo(orderId: string, card: { number: string; expiry: string; cvv: string }) {
  const { data, error } = await supabase.functions.invoke<{ booking_id: string; status: string }>('demo-payment', {
    body: { order_id: orderId, card_number: card.number, expiry: card.expiry, cvv: card.cvv },
  })
  if (error || !data) throw new Error(await functionError(error))
  if (data.status !== 'confirmed' && data.status !== 'already_confirmed') {
    throw new Error('Those seats were taken before your payment arrived. Nothing was charged.')
  }
  return { bookingId: data.booking_id }
}

/** Step 2 with Razorpay: opens Razorpay Checkout for a server-created order. */
export async function openRazorpay(order: RazorpayOrder, onWindowClosed: () => void): Promise<CheckoutResult | null> {
  await loadCheckoutScript()
  if (!window.Razorpay) throw new Error('The payment window did not load')

  return new Promise<CheckoutResult | null>((resolve, reject) => {
    const rzp = new window.Razorpay!({
      key: order.key_id,
      order_id: order.order_id,
      amount: order.amount,
      currency: order.currency,
      name: 'SeatSync',
      description: order.event_title,
      prefill: order.email ? { email: order.email } : undefined,
      theme: { color: '#111111' },
      handler: async (res: RazorpaySuccess) => {
        try {
          const confirm = await supabase.functions.invoke<{ status: string }>('confirm-payment', { body: res })
          const status = confirm.data?.status
          if (status === 'confirmed' || status === 'already_confirmed') return resolve({ bookingId: order.booking_id })
          if (status === 'refund_pending' || status === 'amount_mismatch') {
            return reject(new Error('Those seats were taken before your payment arrived. Your money will be refunded.'))
          }
          // confirm-payment failed or is unsure: the webhook is the source of truth.
          if (await waitForConfirmation(order.booking_id)) return resolve({ bookingId: order.booking_id })
          reject(new Error('Payment received. Your tickets will appear in My tickets shortly.'))
        } catch (e) {
          reject(e instanceof Error ? e : new Error(String(e)))
        }
      },
      modal: {
        ondismiss: () => {
          onWindowClosed()
          resolve(null) // closed without paying: the hold stays until its timer runs out
        },
      },
    })
    rzp.on('payment.failed', (r) => {
      // Razorpay keeps the window open so the buyer can retry; just log the reason.
      console.warn('payment failed', r.error?.description)
    })
    rzp.open()
  })
}
