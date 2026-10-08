// QR images for tickets: one PNG per ticket, encoding the ticket's random `code` (a uuid that
// check_in() looks up). Stored privately at tickets/<user_id>/<ticket_id>.png by the service role.
// Idempotent: tickets that already have a qr_path are skipped.
import QRCode from 'qrcode'

// deno-lint-ignore no-explicit-any
type AdminClient = any

export async function issueQrCodes(admin: AdminClient, bookingId: string): Promise<number> {
  const { data: tickets, error } = await admin.from('tickets').select('id, code, user_id, qr_path').eq('booking_id', bookingId)
  if (error) throw error
  let made = 0
  for (const t of tickets ?? []) {
    if (t.qr_path) continue
    const png: Uint8Array = await QRCode.toBuffer(t.code, {
      type: 'png',
      width: 512,
      margin: 2,
      errorCorrectionLevel: 'M',
      color: { dark: '#111111', light: '#ffffff' },
    })
    const path = `${t.user_id}/${t.id}.png`
    const { error: uploadError } = await admin.storage.from('tickets').upload(path, png, { contentType: 'image/png', upsert: true })
    if (uploadError) throw uploadError
    const { error: updateError } = await admin.from('tickets').update({ qr_path: path }).eq('id', t.id)
    if (updateError) throw updateError
    made++
  }
  return made
}

/** Never let a QR hiccup fail a confirmed payment: the app can draw the QR from the code too. */
export async function issueQrCodesSafely(admin: AdminClient, bookingId: string) {
  try {
    return await issueQrCodes(admin, bookingId)
  } catch (e) {
    console.error('QR generation failed for booking', bookingId, e)
    return 0
  }
}

/** Shared-secret check for functions only Postgres (pg_net) may call. */
export function isInternalCall(req: Request): boolean {
  const expected = Deno.env.get('INTERNAL_FUNCTION_SECRET')
  const given = req.headers.get('x-internal-secret')
  if (!expected || !given || expected.length !== given.length) return false
  let diff = 0
  for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ given.charCodeAt(i)
  return diff === 0
}
