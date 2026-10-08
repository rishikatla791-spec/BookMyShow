import { useEffect, useRef, useState } from 'react'
import { loadTurnstile, TURNSTILE_SITE_KEY } from '../lib/captcha'

/**
 * Turnstile widget. Reports a token (or null when it expires or fails). Tokens are single-use:
 * bump `resetKey` after every submit and a fresh challenge runs. Renders nothing without a site key.
 */
export function Captcha({ onToken, resetKey }: { onToken: (token: string | null) => void; resetKey: number }) {
  const box = useRef<HTMLDivElement>(null)
  const widget = useRef<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const latest = useRef(onToken)
  useEffect(() => {
    latest.current = onToken
  }, [onToken])

  useEffect(() => {
    if (!TURNSTILE_SITE_KEY || !box.current) return
    let cancelled = false
    loadTurnstile()
      .then((t) => {
        if (cancelled || !box.current) return
        widget.current = t.render(box.current, {
          sitekey: TURNSTILE_SITE_KEY,
          theme: 'light',
          callback: (token: string) => latest.current(token),
          'expired-callback': () => latest.current(null),
          'error-callback': () => latest.current(null),
        })
      })
      .catch((e: Error) => !cancelled && setError(e.message))
    return () => {
      cancelled = true
      if (widget.current) window.turnstile?.remove(widget.current)
      widget.current = null
    }
  }, [])

  // A used token cannot be reused: run a new challenge after each attempt.
  useEffect(() => {
    if (resetKey > 0 && widget.current) {
      window.turnstile?.reset(widget.current)
      latest.current(null)
    }
  }, [resetKey])

  if (!TURNSTILE_SITE_KEY) return null
  return (
    <div className="grid gap-2">
      <div ref={box} className="min-h-[65px]" aria-label="Security check" />
      {error && <p className="text-sm font-bold text-danger">{error}</p>}
    </div>
  )
}
