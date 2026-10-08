/**
 * Cloudflare Turnstile. The site key is public (it ships in the page); the secret lives only in
 * Supabase (Authentication → Attack Protection). With no site key configured the widget is not
 * shown and no token is sent, which is what Supabase expects while CAPTCHA is switched off.
 * Order when turning it on: deploy the site key first, THEN enable CAPTCHA in Supabase.
 */
export const TURNSTILE_SITE_KEY = (import.meta.env.VITE_TURNSTILE_SITE_KEY as string | undefined)?.trim() || null

type Turnstile = {
  render: (el: HTMLElement, opts: Record<string, unknown>) => string
  reset: (id: string) => void
  remove: (id: string) => void
}

declare global {
  interface Window {
    turnstile?: Turnstile
  }
}

let loading: Promise<Turnstile> | null = null

export function loadTurnstile(): Promise<Turnstile> {
  if (window.turnstile) return Promise.resolve(window.turnstile)
  loading ??= new Promise<Turnstile>((resolve, reject) => {
    const s = document.createElement('script')
    s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'
    s.async = true
    s.onload = () => (window.turnstile ? resolve(window.turnstile) : reject(new Error('Turnstile did not load')))
    s.onerror = () => {
      loading = null
      reject(new Error('Could not load the CAPTCHA. Check your connection and reload.'))
    }
    document.head.appendChild(s)
  })
  return loading
}
