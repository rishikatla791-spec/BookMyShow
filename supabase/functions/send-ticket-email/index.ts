// send-ticket-email: called by Postgres (pg_net) when a booking becomes confirmed. Makes sure the
// QR images exist, then emails the buyer their tickets with the QRs attached. Only the database
// may call it (shared secret from Vault), and each booking is emailed at most once.
import '@supabase/functions-js/edge-runtime.d.ts'
import { withSupabase } from '@supabase/server'
import { appUrl, escapeHtml, formatWhen, layout, sendEmail, toBase64, type Attachment } from '../_shared/email.ts'
import { isInternalCall, issueQrCodes } from '../_shared/tickets.ts'

export default {
  fetch: withSupabase({ auth: 'none', cors: 'disabled' }, async (req, ctx) => {
    if (!isInternalCall(req)) return Response.json({ error: 'Forbidden' }, { status: 403 })
    const { booking_id: bookingId } = (await req.json().catch(() => ({}))) as { booking_id?: string }
    if (!bookingId) return Response.json({ error: 'booking_id is required' }, { status: 400 })

    const admin = ctx.supabaseAdmin
    const { data: booking, error } = await admin
      .from('bookings')
      .select('id, user_id, status, amount_paise, email_sent_at, events ( title, starts_at, venue, city, host_name )')
      .eq('id', bookingId)
      .maybeSingle()
    if (error) throw error
    if (!booking || booking.status !== 'confirmed') return Response.json({ skipped: 'not confirmed' })
    if (booking.email_sent_at) return Response.json({ skipped: 'already sent' })

    await issueQrCodes(admin, bookingId)

    const { data: tickets } = await admin
      .from('tickets')
      .select('id, code, qr_path, seats ( row_label, seat_number, price_tiers ( name ) )')
      .eq('booking_id', bookingId)
    const { data: user } = await admin.auth.admin.getUserById(booking.user_id)
    const email = user?.user?.email
    if (!email) return Response.json({ skipped: 'no email' })

    const ev = booking.events as { title: string; starts_at: string; venue: string; city: string; host_name: string }
    const sorted = (tickets ?? []).sort((a, b) => `${a.seats?.row_label}${String(a.seats?.seat_number).padStart(3, '0')}`.localeCompare(`${b.seats?.row_label}${String(b.seats?.seat_number).padStart(3, '0')}`))

    const attachments: Attachment[] = []
    for (const t of sorted) {
      if (!t.qr_path) continue
      const { data: file } = await admin.storage.from('tickets').download(t.qr_path)
      if (!file) continue
      attachments.push({
        filename: `ticket-row-${t.seats?.row_label}-seat-${t.seats?.seat_number}.png`,
        content: toBase64(new Uint8Array(await file.arrayBuffer())),
        content_id: `qr-${t.id}`,
      })
    }

    const rows = sorted
      .map(
        (t) =>
          `<tr><td style="padding:10px 0;border-top:2px dashed #111111"><img src="cid:qr-${t.id}" width="96" height="96" alt="QR code" style="display:block;border:2px solid #111111;border-radius:10px"></td>` +
          `<td style="padding:10px 0 10px 14px;border-top:2px dashed #111111"><strong style="font-size:20px">Row ${escapeHtml(String(t.seats?.row_label))} · Seat ${t.seats?.seat_number}</strong><br>` +
          `<span style="font-size:13px">${escapeHtml(t.seats?.price_tiers?.name ?? '')} · #${t.code.slice(0, 8).toUpperCase()}</span></td></tr>`,
      )
      .join('')

    const html = layout({
      heading: `You're in: ${ev.title}`,
      intro: `${formatWhen(ev.starts_at)} at ${ev.venue}, ${ev.city}. Show these QR codes at the door; each one works once.`,
      body: `<table role="presentation" width="100%" cellpadding="0" cellspacing="0">${rows}</table>`,
      cta: { label: 'Open my tickets', href: appUrl('/tickets') },
    })
    const text =
      `You're in: ${ev.title}\n${formatWhen(ev.starts_at)} at ${ev.venue}, ${ev.city}\n\n` +
      sorted.map((t) => `Row ${t.seats?.row_label} seat ${t.seats?.seat_number} (#${t.code.slice(0, 8).toUpperCase()})`).join('\n') +
      `\n\nYour QR codes are attached and in My tickets: ${appUrl('/tickets')}`

    const sent = await sendEmail({ to: email, subject: `Your tickets for ${ev.title}`, html, text, attachments })
    if (!sent.skipped) await admin.from('bookings').update({ email_sent_at: new Date().toISOString() }).eq('id', bookingId)
    return Response.json({ sent: !sent.skipped, tickets: sorted.length })
  }),
}
