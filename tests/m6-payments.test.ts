// M6 "done when": a test payment confirms the booking; sending the webhook twice does not create
// duplicate tickets; a fake webhook with a wrong signature is rejected.
// (A real Razorpay test-mode payment is checked by hand once keys are configured; everything
// around it is covered here against the local Edge Runtime.)
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { signWebhookBody, verifyPaymentSignature, verifyWebhookSignature } from '../supabase/functions/_shared/razorpay.ts'
import { API_URL, browserClient, makeOrganizer, publishWithSeats, sampleEvent, serviceClient, signUp, type TestUser } from './helpers.ts'

const WEBHOOK_SECRET = /RAZORPAY_WEBHOOK_SECRET=(.+)/.exec(readFileSync('supabase/functions/.env', 'utf8'))![1].trim()
const fn = (name: string) => `${API_URL}/functions/v1/${name}`

const MAP = {
  tiers: [
    { name: 'Gold', price_paise: 50000, color: 'lemon' },
    { name: 'Silver', price_paise: 30000, color: 'lilac' },
  ],
  rows: [
    { label: 'A', seats: 4, tier: 'Gold' },
    { label: 'B', seats: 4, tier: 'Silver' },
  ],
}

async function liveEvent(map = MAP) {
  const organizer = await makeOrganizer()
  const { data: ev } = await organizer.client.from('events').insert(sampleEvent()).select().single()
  await publishWithSeats(organizer.client, ev!.id, map)
  const { data: seats } = await browserClient().from('seats').select('id, row_label, seat_number').eq('event_id', ev!.id).order('row_label').order('seat_number')
  return { eventId: ev!.id, seats: seats!, organizer }
}

/** What create-order does once Razorpay is configured: pending booking + an order id. */
async function pendingBooking(buyer: TestUser, eventId: string, seatIds: string[]) {
  await buyer.client.rpc('hold_seats', { p_event_id: eventId, p_seat_ids: seatIds }).throwOnError()
  const { data: booking, error } = await buyer.client.rpc('create_pending_booking', { p_event_id: eventId })
  if (error) throw error
  const orderId = `order_test_${crypto.randomUUID().replaceAll('-', '').slice(0, 14)}`
  await serviceClient().from('bookings').update({ razorpay_order_id: orderId }).eq('id', booking.id).throwOnError()
  return { booking, orderId }
}

function capturedBody(orderId: string, amount: number, event = 'payment.captured') {
  const paymentId = `pay_test_${crypto.randomUUID().replaceAll('-', '').slice(0, 14)}`
  return {
    paymentId,
    body: JSON.stringify({
      entity: 'event',
      event,
      payload: {
        payment: { entity: { id: paymentId, order_id: orderId, amount, currency: 'INR', status: 'captured' } },
        ...(event === 'order.paid' ? { order: { entity: { id: orderId, amount_paid: amount } } } : {}),
      },
    }),
  }
}

async function postWebhook(body: string, signature: string | null) {
  const res = await fetch(fn('payment-webhook'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(signature ? { 'X-Razorpay-Signature': signature } : {}) },
    body,
  })
  return { status: res.status, json: (await res.json()) as { status?: string; error?: string } }
}

async function ticketsFor(bookingId: string) {
  const { data } = await serviceClient().from('tickets').select('id, seat_id, code').eq('booking_id', bookingId)
  return data!
}

describe('M6: the price comes from the server', () => {
  it('create_pending_booking prices the held seats from their tiers', async () => {
    const { eventId, seats } = await liveEvent()
    const buyer = await signUp()
    // A1, A2 (Gold) + B1 (Silver)
    await buyer.client.rpc('hold_seats', { p_event_id: eventId, p_seat_ids: [seats[0].id, seats[1].id, seats[4].id] })
    const { data: booking } = await buyer.client.rpc('create_pending_booking', { p_event_id: eventId })
    expect(booking).toMatchObject({ status: 'pending', amount_paise: 50000 * 2 + 30000, user_id: buyer.id })
    expect(booking!.seat_ids).toHaveLength(3)
  })

  it('there is nothing to buy without a hold, and nobody can write bookings directly', async () => {
    const { eventId } = await liveEvent()
    const buyer = await signUp()
    const none = await buyer.client.rpc('create_pending_booking', { p_event_id: eventId })
    expect(none.error?.message).toMatch(/Hold your seats first/)
    const forged = await buyer.client.from('bookings').insert({ user_id: buyer.id, event_id: eventId, seat_ids: [], amount_paise: 1, expires_at: new Date().toISOString() } as never)
    expect(forged.error?.code).toBe('42501')
    const confirm = await buyer.client.rpc('confirm_booking', { p_booking_id: crypto.randomUUID() })
    expect(confirm.error?.code).toBe('42501')
  })

  it('create-order needs a signed-in user and refuses paid orders until Razorpay is configured', async () => {
    const { eventId, seats } = await liveEvent()
    const anonymous = await fetch(fn('create-order'), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ event_id: eventId }) })
    expect(anonymous.status).toBe(401)

    const buyer = await signUp()
    await buyer.client.rpc('hold_seats', { p_event_id: eventId, p_seat_ids: [seats[0].id] })
    const { data, error } = await buyer.client.functions.invoke('create-order', { body: { event_id: eventId, amount: 1 } })
    if (process.env.RAZORPAY_CONFIGURED) {
      expect(error).toBeNull()
      expect(data.amount).toBe(50000) // never the "amount: 1" the client sent
    } else {
      expect(error).not.toBeNull()
      const res = (error as { context?: Response }).context
      expect(res?.status).toBe(503)
    }
  })

  it('free seats are confirmed immediately with tickets', async () => {
    const { eventId, seats } = await liveEvent({ tiers: [{ name: 'Free', price_paise: 0, color: 'mint' }], rows: [{ label: 'A', seats: 4, tier: 'Free' }] })
    const buyer = await signUp()
    await buyer.client.rpc('hold_seats', { p_event_id: eventId, p_seat_ids: [seats[0].id, seats[1].id] })
    const { data, error } = await buyer.client.functions.invoke('create-order', { body: { event_id: eventId } })
    expect(error).toBeNull()
    expect(data).toMatchObject({ free: true, status: 'confirmed' })
    expect(await ticketsFor(data.booking_id)).toHaveLength(2)
    const { data: seat } = await serviceClient().from('seats').select('status, booking_id').eq('id', seats[0].id).single()
    expect(seat).toEqual({ status: 'booked', booking_id: data.booking_id })
    const { data: ev } = await serviceClient().from('events').select('first_sale_at').eq('id', eventId).single()
    expect(ev?.first_sale_at).not.toBeNull()
  })
})

describe('M6: the webhook', () => {
  it('rejects a fake webhook with a wrong signature, and one with none', async () => {
    const { eventId, seats } = await liveEvent()
    const buyer = await signUp()
    const { booking, orderId } = await pendingBooking(buyer, eventId, [seats[0].id])
    const { body } = capturedBody(orderId, booking.amount_paise)

    const wrong = await postWebhook(body, await signWebhookBody(body, 'not-the-secret'))
    expect(wrong.status).toBe(401)
    const missing = await postWebhook(body, null)
    expect(missing.status).toBe(401)
    // Signed correctly, but for a different body (tampered amount after signing).
    const tampered = await postWebhook(body.replace('"amount":50000', '"amount":100'), await signWebhookBody(body, WEBHOOK_SECRET))
    expect(tampered.status).toBe(401)

    const { data } = await serviceClient().from('bookings').select('status').eq('id', booking.id).single()
    expect(data?.status).toBe('pending')
    expect(await ticketsFor(booking.id)).toHaveLength(0)
  })

  it('a signed payment confirms the booking; the same webhook twice creates no duplicate tickets', async () => {
    const { eventId, seats, organizer } = await liveEvent()
    const buyer = await signUp()
    const { booking, orderId } = await pendingBooking(buyer, eventId, [seats[0].id, seats[1].id])
    const { body, paymentId } = capturedBody(orderId, booking.amount_paise)
    const signature = await signWebhookBody(body, WEBHOOK_SECRET)

    const first = await postWebhook(body, signature)
    expect(first).toEqual({ status: 200, json: { status: 'confirmed' } })
    const tickets = await ticketsFor(booking.id)
    expect(tickets).toHaveLength(2)

    const again = await postWebhook(body, signature)
    expect(again).toEqual({ status: 200, json: { status: 'already_confirmed' } })
    // Razorpay also sends order.paid for the same payment.
    const { body: orderPaid } = capturedBody(orderId, booking.amount_paise, 'order.paid')
    const third = await postWebhook(orderPaid, await signWebhookBody(orderPaid, WEBHOOK_SECRET))
    expect(third.json.status).toBe('already_confirmed')
    expect(await ticketsFor(booking.id)).toEqual(tickets)

    const { data: b } = await serviceClient().from('bookings').select('status, razorpay_payment_id, confirmed_at').eq('id', booking.id).single()
    expect(b).toMatchObject({ status: 'confirmed', razorpay_payment_id: paymentId })
    // The buyer and the organizer can read it; nobody else.
    expect((await buyer.client.from('tickets').select('id').eq('booking_id', booking.id)).data).toHaveLength(2)
    expect((await organizer.client.from('bookings').select('id').eq('id', booking.id)).data).toHaveLength(1)
    const stranger = await signUp()
    expect((await stranger.client.from('tickets').select('id').eq('booking_id', booking.id)).data).toEqual([])
    expect((await stranger.client.from('bookings').select('id').eq('id', booking.id)).data).toEqual([])
    const anon = await browserClient().from('tickets').select('id').eq('booking_id', booking.id)
    expect(anon.error?.code).toBe('42501')
  })

  it('a ticket per seat is unique even if code slips', async () => {
    const { eventId, seats } = await liveEvent()
    const buyer = await signUp()
    const { booking, orderId } = await pendingBooking(buyer, eventId, [seats[0].id])
    const { body } = capturedBody(orderId, booking.amount_paise)
    await postWebhook(body, await signWebhookBody(body, WEBHOOK_SECRET))
    const dup = await serviceClient().from('tickets').insert({ booking_id: booking.id, seat_id: seats[0].id, user_id: buyer.id, event_id: eventId })
    expect(dup.error?.code).toBe('23505')
  })

  it('a wrong amount is flagged for refund instead of booking seats', async () => {
    const { eventId, seats } = await liveEvent()
    const buyer = await signUp()
    const { booking, orderId } = await pendingBooking(buyer, eventId, [seats[0].id])
    const { body } = capturedBody(orderId, 100)
    const res = await postWebhook(body, await signWebhookBody(body, WEBHOOK_SECRET))
    expect(res.json.status).toBe('amount_mismatch')
    expect(await ticketsFor(booking.id)).toHaveLength(0)
  })

  it('payment after the hold expired: confirmed if the seats are still free, refund if someone took them', async () => {
    const { eventId, seats } = await liveEvent()
    const [late, lucky, rival] = await Promise.all([signUp(), signUp(), signUp()])

    // Still free: confirm.
    const free = await pendingBooking(lucky, eventId, [seats[2].id])
    await serviceClient().from('seats').update({ held_until: new Date(Date.now() - 1000).toISOString() }).eq('id', seats[2].id).throwOnError()
    await serviceClient().rpc('release_expired_holds')
    const ok = capturedBody(free.orderId, free.booking.amount_paise)
    expect((await postWebhook(ok.body, await signWebhookBody(ok.body, WEBHOOK_SECRET))).json.status).toBe('confirmed')

    // Taken by someone else meanwhile: book nothing, flag a refund.
    const lost = await pendingBooking(late, eventId, [seats[0].id])
    await serviceClient().from('seats').update({ held_until: new Date(Date.now() - 1000).toISOString() }).eq('id', seats[0].id).throwOnError()
    await rival.client.rpc('hold_seats', { p_event_id: eventId, p_seat_ids: [seats[0].id] }).throwOnError()
    const late1 = capturedBody(lost.orderId, lost.booking.amount_paise)
    const res = await postWebhook(late1.body, await signWebhookBody(late1.body, WEBHOOK_SECRET))
    expect(res.json.status).toBe('refund_pending')
    expect(await ticketsFor(lost.booking.id)).toHaveLength(0)
    const { data: seat } = await serviceClient().from('seats').select('status, held_by').eq('id', seats[0].id).single()
    expect(seat).toEqual({ status: 'held', held_by: rival.id }) // the rival's hold is untouched
  })

  it('ignores other events and unknown orders without failing', async () => {
    const other = JSON.stringify({ event: 'refund.created', payload: {} })
    expect((await postWebhook(other, await signWebhookBody(other, WEBHOOK_SECRET))).json).toEqual({ ignored: 'refund.created' })
    const { body } = capturedBody('order_does_not_exist', 100)
    expect((await postWebhook(body, await signWebhookBody(body, WEBHOOK_SECRET))).json.status).toBe('not_found')
  })
})

describe('M6: signature helpers', () => {
  it('checkout signatures are HMAC(order|payment) with the key secret', async () => {
    const secret = 'key_secret_for_test'
    const sig = await signWebhookBody('order_1|pay_1', secret) // same HMAC construction
    expect(await verifyPaymentSignature('order_1', 'pay_1', sig, secret)).toBe(true)
    expect(await verifyPaymentSignature('order_1', 'pay_2', sig, secret)).toBe(false)
    expect(await verifyWebhookSignature('{}', null, secret)).toBe(false)
  })
})
