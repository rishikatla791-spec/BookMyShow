// M7 "done when": user A cannot open user B's QR image, even with its exact path.
import { execSync } from 'node:child_process'
import jsQRImport from 'jsqr'
import { PNG } from 'pngjs'
import { describe, expect, it } from 'vitest'
import { API_URL, browserClient, makeOrganizer, publishWithSeats, sampleEvent, serviceClient, signUp, type TestUser } from './helpers.ts'

// jsqr ships CommonJS; under nodenext its default import is typed as the module object.
const jsQR = ((jsQRImport as unknown as { default?: unknown }).default ?? jsQRImport) as (
  data: Uint8ClampedArray,
  width: number,
  height: number,
) => { data: string } | null

const FREE_MAP = { tiers: [{ name: 'Free', price_paise: 0, color: 'mint' }], rows: [{ label: 'A', seats: 6, tier: 'Free' }] }

/** A confirmed booking through the real create-order function (free event, no payment step). */
async function bookFree(buyer: TestUser, seatCount = 2) {
  const organizer = await makeOrganizer()
  const { data: ev } = await organizer.client.from('events').insert(sampleEvent()).select().single()
  await publishWithSeats(organizer.client, ev!.id, FREE_MAP)
  const { data: seats } = await browserClient().from('seats').select('id').eq('event_id', ev!.id).order('seat_number').limit(seatCount)
  await buyer.client.rpc('hold_seats', { p_event_id: ev!.id, p_seat_ids: seats!.map((s) => s.id) }).throwOnError()
  const { data, error } = await buyer.client.functions.invoke('create-order', { body: { event_id: ev!.id } })
  if (error) throw error
  const { data: tickets } = await buyer.client.from('tickets').select('id, code, qr_path, user_id').eq('booking_id', data.booking_id)
  return { bookingId: data.booking_id as string, eventId: ev!.id, tickets: tickets! }
}

function decodeQr(png: Buffer) {
  const img = PNG.sync.read(png)
  return jsQR(new Uint8ClampedArray(img.data), img.width, img.height)?.data
}

describe('M7: QR tickets', () => {
  it('each ticket gets a private QR image that encodes its code', async () => {
    const buyer = await signUp()
    const { tickets } = await bookFree(buyer, 2)
    expect(tickets).toHaveLength(2)
    for (const t of tickets) {
      expect(t.qr_path).toBe(`${buyer.id}/${t.id}.png`)
      const { data: blob, error } = await buyer.client.storage.from('tickets').download(t.qr_path!)
      expect(error).toBeNull()
      expect(decodeQr(Buffer.from(await blob!.arrayBuffer()))).toBe(t.code)
    }

    // The owner opens it through a short-lived signed URL.
    const { data: signed } = await buyer.client.storage.from('tickets').createSignedUrl(tickets[0].qr_path!, 60)
    const res = await fetch(signed!.signedUrl)
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toBe('image/png')
  })

  it("user A cannot open user B's QR image, even with its exact path", async () => {
    const owner = await signUp()
    const intruder = await signUp()
    const { tickets } = await bookFree(owner, 1)
    const path = tickets[0].qr_path!

    const signed = await intruder.client.storage.from('tickets').createSignedUrl(path, 60)
    expect(signed.data).toBeNull()
    expect(signed.error).not.toBeNull()
    const download = await intruder.client.storage.from('tickets').download(path)
    expect(download.data).toBeNull()
    const listing = await intruder.client.storage.from('tickets').list(owner.id)
    expect(listing.data ?? []).toEqual([])

    // Private bucket: no public URL works, signed in or not.
    const publicUrl = await fetch(`${API_URL}/storage/v1/object/public/tickets/${path}`)
    expect(publicUrl.status).not.toBe(200)
    const anon = await browserClient().storage.from('tickets').download(path)
    expect(anon.data).toBeNull()
  })

  it('nobody but the service role writes QR images', async () => {
    const user = await signUp()
    const fake = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64')
    const upload = await user.client.storage.from('tickets').upload(`${user.id}/forged.png`, fake, { contentType: 'image/png' })
    expect(upload.error).not.toBeNull()
  })

  it('confirming a booking asks pg_net to call send-ticket-email', async () => {
    const buyer = await signUp()
    const { bookingId } = await bookFree(buyer, 1)
    // pg_net queues the request after commit; the response lands in net._http_response.
    let found = ''
    for (let i = 0; i < 30 && !found; i++) {
      await new Promise((r) => setTimeout(r, 500))
      const out = execSync(
        `npx supabase db query --local -o json "select status_code, content from net._http_response where created > now() - interval '2 minutes' and content like '%tickets%' order by id desc limit 5"`,
        { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] },
      )
      if (out.includes('"status_code": 200')) found = out
    }
    expect(found).toContain('"status_code": 200')
    // Without RESEND_API_KEY the function confirms the booking's tickets but skips the send.
    expect(found).toMatch(/\\"sent\\":false|"sent":false/)
    const { data } = await serviceClient().from('bookings').select('email_sent_at').eq('id', bookingId).single()
    expect(data?.email_sent_at).toBeNull()
  })

  it('send-ticket-email only answers the database and never emails twice', async () => {
    const buyer = await signUp()
    const { bookingId } = await bookFree(buyer, 1)
    const call = (secret?: string) =>
      fetch(`${API_URL}/functions/v1/send-ticket-email`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(secret ? { 'x-internal-secret': secret } : {}) },
        body: JSON.stringify({ booking_id: bookingId }),
      })
    expect((await call()).status).toBe(403)
    expect((await call('guess')).status).toBe(403)

    await serviceClient().from('bookings').update({ email_sent_at: new Date().toISOString() }).eq('id', bookingId).throwOnError()
    const again = await call('local-internal-secret')
    expect(await again.json()).toEqual({ skipped: 'already sent' })
  })
})
