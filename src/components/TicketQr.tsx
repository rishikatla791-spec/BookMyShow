import { useEffect, useState } from 'react'
import { qrDataUrl } from '../lib/ticketImage'

/**
 * The stored QR image through its signed URL; if there is none (or it fails to load), the same
 * QR drawn in the browser from the ticket code.
 */
export function TicketQr({ code, signedUrl }: { code: string; signedUrl?: string | null }) {
  const [fallback, setFallback] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)
  const useFallback = !signedUrl || failed

  useEffect(() => {
    if (!useFallback) return
    let alive = true
    qrDataUrl(code, 360).then((url) => alive && setFallback(url))
    return () => {
      alive = false
    }
  }, [useFallback, code])

  const src = useFallback ? fallback : signedUrl
  return src ? (
    <img
      src={src}
      alt="Ticket QR code"
      width={160}
      height={160}
      onError={() => setFailed(true)}
      className="aspect-square w-full max-w-[160px] rounded-xl border-2 border-ink bg-white"
    />
  ) : (
    <span className="skeleton aspect-square w-full max-w-[160px]" aria-hidden="true" />
  )
}
