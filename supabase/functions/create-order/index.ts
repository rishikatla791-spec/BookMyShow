// create-order: the browser sends ONLY { event_id }. The price is computed in Postgres from the
// seats this user holds (create_pending_booking), then a Razorpay order is created for exactly
// that amount. Free bookings (₹0) are confirmed right away with no payment step.
// Without Razorpay keys, and with the DEMO_PAYMENTS secret 'on', the order is a built-in test
// order instead (settled by demo-payment); the server decides which, never the browser.
import '@supabase/functions-js/edge-runtime.d.ts'
import { withSupabase } from '@supabase/server'
import { issueQrCodesSafely } from '../_shared/tickets.ts'
import { createRazorpayOrder } from '../_shared/razorpay.ts'

export default {
  fetch: withSupabase({ auth: 'user' }, async (req, ctx) => {
    if (req.method !== 'POST') return Response.json({ error: 'Use POST' }, { status: 405 })

    const body = await req.json().catch(() => null)
    const eventId = body?.event_id
    if (typeof eventId !== 'string' || !/^[0-9a-f-]{36}$/i.test(eventId)) {
      return Response.json({ error: 'event_id is required' }, { status: 400 })
    }

    // Runs as the buyer (RLS + auth.uid()): finds their held seats and prices them.
    const { data: booking, error } = await ctx.supabase.rpc('create_pending_booking', { p_event_id: eventId })
    if (error) return Response.json({ error: error.message }, { status: 409 })

    if (booking.amount_paise === 0) {
      await ctx.supabaseAdmin.from('bookings').update({ payment_provider: 'free' }).eq('id', booking.id)
      const { data: status, error: confirmError } = await ctx.supabaseAdmin.rpc('confirm_booking', { p_booking_id: booking.id })
      if (confirmError) {
        console.error('confirm free booking failed', confirmError)
        return Response.json({ error: 'Could not confirm the booking' }, { status: 500 })
      }
      if (status === 'confirmed' || status === 'already_confirmed') await issueQrCodesSafely(ctx.supabaseAdmin, booking.id)
      return Response.json({ free: true, booking_id: booking.id, status })
    }

    const keyId = Deno.env.get('RAZORPAY_KEY_ID')
    const keySecret = Deno.env.get('RAZORPAY_KEY_SECRET')
    if (!keyId || !keySecret) {
      if (Deno.env.get('DEMO_PAYMENTS') !== 'on') {
        return Response.json({ error: 'Payments are not set up yet. Free tickets still work.' }, { status: 503 })
      }
      // Built-in test checkout: a server-made order id the demo-payment function will settle.
      const orderId = `demo_order_${crypto.randomUUID().replaceAll('-', '').slice(0, 16)}`
      const { error: demoError } = await ctx.supabaseAdmin
        .from('bookings')
        .update({ razorpay_order_id: orderId, payment_provider: 'demo' })
        .eq('id', booking.id)
      if (demoError) {
        console.error('attach demo order failed', demoError)
        return Response.json({ error: 'Could not start the payment' }, { status: 500 })
      }
      const { data: ev } = await ctx.supabaseAdmin.from('events').select('title').eq('id', eventId).single()
      return Response.json({
        demo: true,
        booking_id: booking.id,
        order_id: orderId,
        amount: booking.amount_paise,
        currency: 'INR',
        expires_at: booking.expires_at,
        event_title: ev?.title ?? 'SeatSync tickets',
        email: ctx.userClaims?.email ?? null,
      })
    }

    let order
    try {
      order = await createRazorpayOrder({
        keyId,
        keySecret,
        amountPaise: booking.amount_paise,
        receipt: booking.id.replaceAll('-', '').slice(0, 40),
        notes: { booking_id: booking.id, event_id: eventId },
      })
    } catch (e) {
      console.error(e)
      return Response.json({ error: 'The payment provider is not responding. Try again in a moment.' }, { status: 502 })
    }

    const { error: attachError } = await ctx.supabaseAdmin.from('bookings').update({ razorpay_order_id: order.id }).eq('id', booking.id)
    if (attachError) {
      console.error('attach order failed', attachError)
      return Response.json({ error: 'Could not start the payment' }, { status: 500 })
    }

    const { data: event } = await ctx.supabaseAdmin.from('events').select('title').eq('id', eventId).single()
    return Response.json({
      booking_id: booking.id,
      order_id: order.id,
      amount: order.amount,
      currency: order.currency,
      key_id: keyId, // the public key id; the secret never leaves this function
      expires_at: booking.expires_at,
      event_title: event?.title ?? 'SeatSync tickets',
      email: ctx.userClaims?.email ?? null,
    })
  }),
}
