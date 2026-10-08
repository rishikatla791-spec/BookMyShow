// send-reminders: pg_cron calls this every hour through pg_net. Emails every confirmed booking
// whose event starts 22-24 hours from now, once (reminder_sent_at). Only the database may call it.
import '@supabase/functions-js/edge-runtime.d.ts'
import { withSupabase } from '@supabase/server'
import { appUrl, formatWhen, layout, sendEmail, toBase64, type Attachment } from '../_shared/email.ts'
import { isInternalCall, issueQrCodes } from '../_shared/tickets.ts'

const HOUR = 3_600_000

export default {
  fetch: withSupabase({ auth: 'none', cors: 'disabled' }, async (req, ctx) => {
    if (!isInternalCall(req)) return Response.json({ error: 'Forbidden' }, { status: 403 })
    const admin = ctx.supabaseAdmin
    const now = Date.now()

    const { data: events, error } = await admin
      .from('events')
      .select('id, title, starts_at, venue, city')
      .eq('status', 'published')
      .gt('starts_at', new Date(now + 22 * HOUR).toISOString())
      .lte('starts_at', new Date(now + 24 * HOUR).toISOString())
    if (error) throw error

    let due = 0
    let sent = 0
    for (const ev of events ?? []) {
      const { data: bookings } = await admin
        .from('bookings')
        .select('id, user_id')
        .eq('event_id', ev.id)
        .eq('status', 'confirmed')
        .is('reminder_sent_at', null)
      for (const b of bookings ?? []) {
        due++
        try {
          const { data: user } = await admin.auth.admin.getUserById(b.user_id)
          const email = user?.user?.email
          if (!email) continue
          await issueQrCodes(admin, b.id)
          const { data: tickets } = await admin.from('tickets').select('id, code, qr_path, seats ( row_label, seat_number )').eq('booking_id', b.id)
          const attachments: Attachment[] = []
          for (const t of tickets ?? []) {
            if (!t.qr_path) continue
            const { data: file } = await admin.storage.from('tickets').download(t.qr_path)
            if (file) {
              attachments.push({
                filename: `ticket-row-${t.seats?.row_label}-seat-${t.seats?.seat_number}.png`,
                content: toBase64(new Uint8Array(await file.arrayBuffer())),
              })
            }
          }
          const seatList = (tickets ?? []).map((t) => `Row ${t.seats?.row_label} seat ${t.seats?.seat_number}`).join(', ')
          const html = layout({
            heading: `Tomorrow: ${ev.title}`,
            intro: `${formatWhen(ev.starts_at)} at ${ev.venue}, ${ev.city}. Your seats: ${seatList}. Your QR codes are attached; each one works once at the door.`,
            body: `<p style="margin:0;padding:12px;border:2px solid #111111;border-radius:12px;background:#a9f0c8">See you there. Doors scan the QR on your phone or a printout.</p>`,
            cta: { label: 'Open my tickets', href: appUrl('/tickets') },
          })
          const text = `Tomorrow: ${ev.title}\n${formatWhen(ev.starts_at)} at ${ev.venue}, ${ev.city}\nSeats: ${seatList}\nTickets: ${appUrl('/tickets')}`
          const res = await sendEmail({ to: email, subject: `Tomorrow: ${ev.title}`, html, text, attachments })
          if (!res.skipped) {
            sent++
            await admin.from('bookings').update({ reminder_sent_at: new Date().toISOString() }).eq('id', b.id)
          }
        } catch (e) {
          console.error('reminder failed for booking', b.id, e)
        }
      }
    }
    return Response.json({ events: events?.length ?? 0, due, sent })
  }),
}
