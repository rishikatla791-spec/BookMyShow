// Sending mail through Resend (https://resend.com/docs/api-reference/emails/send-email).
// Without RESEND_API_KEY the send is skipped (logged), so local development and a fresh
// deployment work before mail is configured.

export type Attachment = { filename: string; content: string /* base64 */; content_id?: string }

export async function sendEmail(opts: { to: string; subject: string; html: string; text: string; attachments?: Attachment[] }) {
  const key = Deno.env.get('RESEND_API_KEY')
  if (!key) {
    console.log(`email skipped (no RESEND_API_KEY): "${opts.subject}" to ${opts.to}`)
    return { skipped: true as const }
  }
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from: Deno.env.get('MAIL_FROM') ?? 'SeatSync <onboarding@resend.dev>',
      to: [opts.to],
      subject: opts.subject,
      html: opts.html,
      text: opts.text,
      attachments: opts.attachments,
    }),
  })
  if (!res.ok) throw new Error(`Resend ${res.status}: ${await res.text()}`)
  return { skipped: false as const, id: ((await res.json()) as { id?: string }).id }
}

export function escapeHtml(s: string) {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)
}

export function appUrl(path = '') {
  return `${(Deno.env.get('APP_URL') ?? 'https://bookmyshow-chi-umber.vercel.app').replace(/\/$/, '')}${path}`
}

export function formatWhen(iso: string) {
  return new Intl.DateTimeFormat('en-IN', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    hour: 'numeric',
    minute: '2-digit',
    timeZone: 'Asia/Kolkata',
  }).format(new Date(iso))
}

/** The house style in email-safe HTML: cream page, ink outlines, a hard shadow, one button. */
export function layout(opts: { heading: string; intro: string; body: string; cta?: { label: string; href: string } }) {
  const cta = opts.cta
    ? `<p style="margin:28px 0 0"><a href="${opts.cta.href}" style="display:inline-block;background:#111111;color:#fff6e0;font-weight:800;text-decoration:none;padding:14px 22px;border-radius:14px;border:2px solid #111111;box-shadow:4px 4px 0 #ff8fc7">${escapeHtml(opts.cta.label)}</a></p>`
    : ''
  return `<!doctype html><html><body style="margin:0;background:#fff6e0;font-family:Helvetica,Arial,sans-serif;color:#111111">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#fff6e0;padding:32px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#fffdf6;border:2px solid #111111;border-radius:18px;box-shadow:6px 6px 0 #111111">
<tr><td style="padding:28px">
<p style="margin:0 0 18px;font-weight:800;font-size:18px"><span style="display:inline-block;background:#ffe14d;border:2px solid #111111;border-radius:8px;padding:2px 8px">SeatSync</span></p>
<h1 style="margin:0 0 10px;font-size:30px;line-height:1.05;letter-spacing:-0.5px">${escapeHtml(opts.heading)}</h1>
<p style="margin:0 0 20px;font-size:16px;line-height:1.5">${escapeHtml(opts.intro)}</p>
${opts.body}
${cta}
</td></tr></table>
</td></tr></table></body></html>`
}

export function toBase64(bytes: Uint8Array) {
  let bin = ''
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(bin)
}
