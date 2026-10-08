import { useState, type FormEvent } from 'react'
import { Navigate, useNavigate, useSearchParams } from 'react-router'
import { useAuth } from '../auth/context'
import { AuthCard, FormError, GoogleButton } from '../components/AuthCard'
import { Captcha } from '../components/Captcha'
import { Roll } from '../components/Roll'
import { TURNSTILE_SITE_KEY } from '../lib/captcha'
import { safeNext } from '../lib/nav'
import { supabase } from '../lib/supabase'

export function Login() {
  const { session } = useAuth()
  const [params] = useSearchParams()
  const next = safeNext(params.get('next'))
  const navigate = useNavigate()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [captchaToken, setCaptchaToken] = useState<string | null>(null)
  const [resetKey, setResetKey] = useState(0)
  const waitingForCaptcha = Boolean(TURNSTILE_SITE_KEY) && !captchaToken

  if (session) return <Navigate to={next} replace />

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = new FormData(e.currentTarget)
    setBusy(true)
    setError(null)
    const { error } = await supabase.auth.signInWithPassword({
      email: String(form.get('email')).trim(),
      password: String(form.get('password')),
      options: { captchaToken: captchaToken ?? undefined },
    })
    setBusy(false)
    setResetKey((k) => k + 1) // tokens are single-use
    if (error) setError(error.message)
    else navigate(next, { replace: true })
  }

  return (
    <AuthCard mode="signin" next={next}>
      <GoogleButton next={next} />
      <form onSubmit={onSubmit} className="grid gap-5">
        <label className="field">
          <span>Email</span>
          <input className="input" name="email" type="email" autoComplete="email" placeholder="you@college.edu" required />
        </label>
        <label className="field">
          <span>Password</span>
          <input className="input" name="password" type="password" autoComplete="current-password" required />
        </label>
        <Captcha onToken={setCaptchaToken} resetKey={resetKey} />
        <button className="btn btn-primary mt-2 w-full" disabled={busy || waitingForCaptcha}>
          {busy ? <span className="spinner" aria-hidden="true" /> : null}
          <Roll>Sign in</Roll>
        </button>
        {error && <FormError message={error} />}
      </form>
    </AuthCard>
  )
}
