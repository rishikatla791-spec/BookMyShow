// payment-webhook: Razorpay calls this after a payment. It sends no Supabase login token, so
// the function runs with verify_jwt = false and auth 'none': the HMAC signature over the raw
// body is its only security, and it is checked before anything is parsed or trusted.
//
// Retries are safe: confirm_booking() locks the booking and returns 'already_confirmed' the
// second time; tickets.seat_id is UNIQUE as a last line of defence. A 5xx makes Razorpay retry.
import '@supabase/functions-js/edge-runtime.d.ts'
import { withSupabase } from '@supabase/server'
import { verifyWebhookSignature } from '../_shared/razorpay.ts'
import { issueQrCodesSafely } from '../_shared/tickets.ts'

type RazorpayWebhook = {
  event?: string
  payload?: {
    payment?: { entity?: { id?: string; order_id?: string; amount?: number; status?: string } }
    order?: { entity?: { id?: string; amount_paid?: number } }
  }
}

export default {
  fetch: withSupabase({ auth: 'none', cors: 'disabled' }, async (req, ctx) => {
    if (req.method !== 'POST') return Response.json({ error: 'Use POST' }, { status: 405 })

    // Read the exact bytes Razorpay signed. Re-serialising parsed JSON would change them.
    const raw = await req.text()
    const signature = req.headers.get('x-razorpay-signature')
    if (!(await verifyWebhookSignature(raw, signature, Deno.env.get('RAZORPAY_WEBHOOK_SECRET')))) {
      return Response.json({ error: 'Invalid signature' }, { status: 401 })
    }

    let hook: RazorpayWebhook
    try {
      hook = JSON.parse(raw)
    } catch {
      return Response.json({ error: 'Body is not JSON' }, { status: 400 })
    }

    if (hook.event !== 'payment.captured' && hook.event !== 'order.paid') {
      return Response.json({ ignored: hook.event ?? 'unknown' })
    }

    const payment = hook.payload?.payment?.entity
    const order = hook.payload?.order?.entity
    const orderId = order?.id ?? payment?.order_id
    const paymentId = payment?.id
    const amount = payment?.amount ?? order?.amount_paid
    if (!orderId || !paymentId) return Response.json({ error: 'Missing order or payment id' }, { status: 400 })

    const { data: status, error } = await ctx.supabaseAdmin.rpc('confirm_booking', {
      p_razorpay_order_id: orderId,
      p_razorpay_payment_id: paymentId,
      p_amount_paise: typeof amount === 'number' ? amount : undefined,
    })
    if (error) {
      console.error('confirm_booking failed', error)
      return Response.json({ error: 'Temporary failure' }, { status: 500 }) // Razorpay will retry
    }
    if (status === 'not_found') console.warn('webhook for unknown order', orderId)
    if (status === 'confirmed' || status === 'already_confirmed') {
      // QR images now, so the buyer's tickets page has them; the email follows via pg_net.
      const { data: b } = await ctx.supabaseAdmin.from('bookings').select('id').eq('razorpay_order_id', orderId).single()
      if (b) await issueQrCodesSafely(ctx.supabaseAdmin, b.id)
    }
    return Response.json({ status })
  }),
}
