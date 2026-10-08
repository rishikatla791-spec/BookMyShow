// demo-payment: settles a built-in test order (created by create-order when Razorpay is not
// configured and DEMO_PAYMENTS is 'on'). No money moves. It accepts only published test cards:
//   4111 1111 1111 1111  -> succeeds
//   4000 0000 0000 0002  -> declined
// It is off whenever real Razorpay keys exist, so a configured Razorpay can never be bypassed.
// The booking must be the caller's, and confirmation goes through the same confirm_booking().
import '@supabase/functions-js/edge-runtime.d.ts'
import { withSupabase } from '@supabase/server'
import { issueQrCodesSafely } from '../_shared/tickets.ts'

const SUCCEEDS = '4111111111111111'
const DECLINES = '4000000000000002'

export default {
  fetch: withSupabase({ auth: 'user' }, async (req, ctx) => {
    if (req.method !== 'POST') return Response.json({ error: 'Use POST' }, { status: 405 })
    const razorpayConfigured = Boolean(Deno.env.get('RAZORPAY_KEY_ID') && Deno.env.get('RAZORPAY_KEY_SECRET'))
    if (Deno.env.get('DEMO_PAYMENTS') !== 'on' || razorpayConfigured) {
      return Response.json({ error: 'Test payments are turned off' }, { status: 403 })
    }

    const body = (await req.json().catch(() => null)) as { order_id?: unknown; card_number?: unknown; expiry?: unknown; cvv?: unknown } | null
    const orderId = typeof body?.order_id === 'string' ? body.order_id : ''
    const card = String(body?.card_number ?? '').replace(/\D/g, '')
    const expiry = String(body?.expiry ?? '').trim()
    const cvv = String(body?.cvv ?? '').trim()
    if (!orderId.startsWith('demo_order_')) return Response.json({ error: 'Unknown order' }, { status: 400 })

    const m = /^(\d{2})\s*\/\s*(\d{2})$/.exec(expiry)
    const month = m ? Number(m[1]) : 0
    const expired = !m || month < 1 || month > 12 || new Date(2000 + Number(m[2]), month, 1).getTime() <= Date.now()
    if (expired) return Response.json({ error: 'Enter a future expiry date as MM/YY' }, { status: 400 })
    if (!/^\d{3}$/.test(cvv)) return Response.json({ error: 'Enter a 3-digit CVV' }, { status: 400 })
    if (card === DECLINES) return Response.json({ error: 'Card declined (this test card always declines)', declined: true }, { status: 402 })
    if (card !== SUCCEEDS) return Response.json({ error: 'Use the test card 4111 1111 1111 1111' }, { status: 400 })

    // The caller's own booking (RLS-scoped read), and only a test order.
    const { data: booking } = await ctx.supabase.from('bookings').select('id, payment_provider').eq('razorpay_order_id', orderId).maybeSingle()
    if (!booking || booking.payment_provider !== 'demo') return Response.json({ error: 'Booking not found' }, { status: 404 })

    const paymentId = `demo_pay_${crypto.randomUUID().replaceAll('-', '').slice(0, 16)}`
    const { data: status, error } = await ctx.supabaseAdmin.rpc('confirm_booking', { p_razorpay_order_id: orderId, p_razorpay_payment_id: paymentId })
    if (error) {
      console.error('confirm_booking failed', error)
      return Response.json({ error: 'Could not confirm the booking' }, { status: 500 })
    }
    if (status === 'confirmed' || status === 'already_confirmed') await issueQrCodesSafely(ctx.supabaseAdmin, booking.id)
    return Response.json({ booking_id: booking.id, status })
  }),
}
