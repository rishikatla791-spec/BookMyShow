import { useState, type FormEvent } from 'react'
import { Navigate, useNavigate, useSearchParams } from 'react-router'
import { useAuth } from '../auth/context'
import { AuthCard, FormError, GoogleButton } from '../components/AuthCard'
import { Captcha } from '../components/Captcha'
import { Roll } from '../components/Roll'
import { TURNSTILE_SITE_KEY } from '../lib/captcha'
import { safeNext } from '../lib/nav'
import { supabase } from '../lib/supabase'

export function Signup() {
  const { session } = useAuth()
  const [params] = useSearchParams()
  const next = safeNext(params.get('next'))
  const navigate = useNavigate()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [captchaToken, setCaptchaToken] = useState<string | null>(null)
  const [resetKey, setResetKey] = useState(0)
  const waitingForCaptcha = Boolean(TURNSTILE_SITE_KEY) && !captchaToken
  const [confirmEmail, setConfirmEmail] = useState<string | null>(null)

  if (session) return <Navigate to={next} replace />

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = new FormData(e.currentTarget)
    const email = String(form.get('email')).trim()
    setBusy(true)
    setError(null)
    const { data, error } = await supabase.auth.signUp({
      email,
      password: String(form.get('password')),
      // Display name only. The role is never read from metadata: the profiles trigger sets 'attendee'.
      options: {
        data: { full_name: String(form.get('full_name')).trim() },
        emailRedirectTo: `${window.location.origin}${next}`,
        captchaToken: captchaToken ?? undefined,
      },
    })
    setBusy(false)
    setResetKey((k) => k + 1) // tokens are single-use
    if (error) setError(error.message)
    else if (!data.session) setConfirmEmail(email) // project requires email confirmation
    else navigate(next, { replace: true })
  }

  if (confirmEmail) {
    return (
      <AuthCard mode="signup" next={next}>
        <p className="font-display text-3xl font-extrabold tracking-tight">Check your inbox</p>
        <p className="mt-3 font-semibold text-ink-soft">
          We sent a confirmation link to <strong className="text-ink">{confirmEmail}</strong>.
        </p>
      </AuthCard>
    )
  }

  return (
    <AuthCard mode="signup" next={next}>
      <GoogleButton next={next} />
      <form onSubmit={onSubmit} className="grid gap-5">
        <label className="field">
          <span>Name</span>
          <input className="input" name="full_name" autoComplete="name" maxLength={80} placeholder="Your name" required />
        </label>
        <label className="field">
          <span>Email</span>
          <input className="input" name="email" type="email" autoComplete="email" placeholder="you@college.edu" required />
        </label>
        <label className="field">
          <span>Password</span>
          <input className="input" name="password" type="password" autoComplete="new-password" minLength={6} placeholder="6+ characters" required />
        </label>
        <Captcha onToken={setCaptchaToken} resetKey={resetKey} />
        <button className="btn btn-primary mt-2 w-full" disabled={busy || waitingForCaptcha}>
          {busy ? <span className="spinner" aria-hidden="true" /> : null}
          <Roll>Create account</Roll>
        </button>
        {error && <FormError message={error} />}
      </form>
    </AuthCard>
  )
}
