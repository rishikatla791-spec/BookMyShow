import { useState, type FormEvent } from 'react'
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router'
import { useAuth } from '../auth/context'
import { AuthCard, FormError, GoogleButton } from '../components/AuthCard'
import { safeNext } from '../lib/nav'
import { supabase } from '../lib/supabase'

export function Signup() {
  const { session } = useAuth()
  const [params] = useSearchParams()
  const next = safeNext(params.get('next'))
  const navigate = useNavigate()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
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
      },
    })
    setBusy(false)
    if (error) setError(error.message)
    else if (!data.session) setConfirmEmail(email) // project requires email confirmation
    else navigate(next, { replace: true })
  }

  const qs = next === '/' ? '' : `?next=${encodeURIComponent(next)}`
  const footer = (
    <>
      Have an account?{' '}
      <Link to={`/login${qs}`} className="font-bold text-action hover:underline">
        Sign in
      </Link>
    </>
  )

  if (confirmEmail) {
    return (
      <AuthCard title="Check your inbox" footer={footer}>
        <p className="text-muted">
          We sent a confirmation link to <strong className="text-ink">{confirmEmail}</strong>.
        </p>
      </AuthCard>
    )
  }

  return (
    <AuthCard title="Create account" footer={footer}>
      <GoogleButton next={next} />
      <form onSubmit={onSubmit} className="grid gap-4">
        <label className="field">
          <span>Name</span>
          <input className="input" name="full_name" autoComplete="name" maxLength={80} required />
        </label>
        <label className="field">
          <span>Email</span>
          <input className="input" name="email" type="email" autoComplete="email" required />
        </label>
        <label className="field">
          <span>Password</span>
          <input className="input" name="password" type="password" autoComplete="new-password" minLength={6} required />
        </label>
        <button className="btn btn-primary mt-1 w-full" disabled={busy}>
          {busy && <span className="spinner" aria-hidden="true" />}
          Create account
        </button>
        {error && <FormError message={error} />}
      </form>
    </AuthCard>
  )
}
