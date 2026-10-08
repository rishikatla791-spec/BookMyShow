// notify-cancellation: called by Postgres (pg_net) from cancel_event(). Emails every ticket
// holder once. Only the database may call it (shared secret from Vault).
import '@supabase/functions-js/edge-runtime.d.ts'
import { withSupabase } from '@supabase/server'
import { appUrl, escapeHtml, formatWhen, layout, sendEmail } from '../_shared/email.ts'
import { isInternalCall } from '../_shared/tickets.ts'

export default {
  fetch: withSupabase({ auth: 'none', cors: 'disabled' }, async (req, ctx) => {
    if (!isInternalCall(req)) return Response.json({ error: 'Forbidden' }, { status: 403 })
    const { event_id: eventId, reason } = (await req.json().catch(() => ({}))) as { event_id?: string; reason?: string | null }
    if (!eventId) return Response.json({ error: 'event_id is required' }, { status: 400 })

    const admin = ctx.supabaseAdmin
    const { data: ev } = await admin.from('events').select('id, title, starts_at, status, cancel_notified_at').eq('id', eventId).maybeSingle()
    if (!ev || ev.status !== 'cancelled') return Response.json({ skipped: 'not cancelled' })
    if (ev.cancel_notified_at) return Response.json({ skipped: 'already notified' })

    const { data: bookings } = await admin.from('bookings').select('user_id, amount_paise').eq('event_id', eventId).in('status', ['refund_pending', 'cancelled', 'refunded'])
    const holders = new Map<string, number>()
    for (const b of bookings ?? []) holders.set(b.user_id, (holders.get(b.user_id) ?? 0) + b.amount_paise)

    let sent = 0
    for (const [userId, paid] of holders) {
      const { data: user } = await admin.auth.admin.getUserById(userId)
      const email = user?.user?.email
      if (!email) continue
      const refundLine = paid > 0 ? 'Your payment will be refunded to the original payment method.' : 'Your tickets were free, so there is nothing to refund.'
      const html = layout({
        heading: `${ev.title} is cancelled`,
        intro: `The organizer cancelled the event planned for ${formatWhen(ev.starts_at)}. ${refundLine}`,
        body: reason ? `<p style="margin:0;padding:14px;border:2px solid #111111;border-radius:12px;background:#ffe14d"><strong>From the organizer:</strong> ${escapeHtml(reason)}</p>` : '',
        cta: { label: 'Find another event', href: appUrl('/') },
      })
      const text = `${ev.title} is cancelled (it was planned for ${formatWhen(ev.starts_at)}). ${refundLine}${reason ? `\n\nFrom the organizer: ${reason}` : ''}`
      try {
        const res = await sendEmail({ to: email, subject: `Cancelled: ${ev.title}`, html, text })
        if (!res.skipped) sent++
      } catch (e) {
        console.error('cancellation email failed for', userId, e)
      }
    }

    if (sent > 0 || holders.size === 0) {
      await admin.from('events').update({ cancel_notified_at: new Date().toISOString() }).eq('id', eventId)
    }
    return Response.json({ holders: holders.size, sent })
  }),
}
