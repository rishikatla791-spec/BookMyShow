// confirm-payment: called by the browser right after Razorpay Checkout succeeds, so the buyer
// sees tickets immediately. Checkout's razorpay_signature is an HMAC of "order_id|payment_id"
// with our key secret, so it cannot be forged by the browser. The webhook confirms the same
// booking independently (for closed tabs); confirm_booking() is idempotent, so whichever
// arrives second is a no-op.
import '@supabase/functions-js/edge-runtime.d.ts'
import { withSupabase } from '@supabase/server'
import { issueQrCodesSafely } from '../_shared/tickets.ts'
import { verifyPaymentSignature } from '../_shared/razorpay.ts'

export default {
  fetch: withSupabase({ auth: 'user' }, async (req, ctx) => {
    if (req.method !== 'POST') return Response.json({ error: 'Use POST' }, { status: 405 })

    const body = await req.json().catch(() => null)
    const orderId = body?.razorpay_order_id
    const paymentId = body?.razorpay_payment_id
    const signature = body?.razorpay_signature
    if (![orderId, paymentId, signature].every((v) => typeof v === 'string' && v.length > 0 && v.length < 200)) {
      return Response.json({ error: 'Missing payment details' }, { status: 400 })
    }

    const keySecret = Deno.env.get('RAZORPAY_KEY_SECRET')
    if (!keySecret) return Response.json({ error: 'Payments are not set up yet' }, { status: 503 })
    if (!(await verifyPaymentSignature(orderId, paymentId, signature, keySecret))) {
      return Response.json({ error: 'Payment signature did not match' }, { status: 400 })
    }

    // The booking must be the caller's own: read it with their RLS-scoped client.
    const { data: booking } = await ctx.supabase.from('bookings').select('id').eq('razorpay_order_id', orderId).maybeSingle()
    if (!booking) return Response.json({ error: 'Booking not found' }, { status: 404 })

    const { data: status, error } = await ctx.supabaseAdmin.rpc('confirm_booking', {
      p_razorpay_order_id: orderId,
      p_razorpay_payment_id: paymentId,
    })
    if (error) {
      console.error('confirm_booking failed', error)
      return Response.json({ error: 'Could not confirm the booking' }, { status: 500 })
    }
    if (status === 'confirmed' || status === 'already_confirmed') await issueQrCodesSafely(ctx.supabaseAdmin, booking.id)
    return Response.json({ booking_id: booking.id, status })
  }),
}
