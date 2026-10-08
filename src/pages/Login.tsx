import { useState, type FormEvent } from 'react'
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router'
import { useAuth } from '../auth/context'
import { AuthCard, FormError, GoogleButton } from '../components/AuthCard'
import { safeNext } from '../lib/nav'
import { supabase } from '../lib/supabase'

export function Login() {
  const { session } = useAuth()
  const [params] = useSearchParams()
  const next = safeNext(params.get('next'))
  const navigate = useNavigate()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  if (session) return <Navigate to={next} replace />

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = new FormData(e.currentTarget)
    setBusy(true)
    setError(null)
    const { error } = await supabase.auth.signInWithPassword({
      email: String(form.get('email')).trim(),
      password: String(form.get('password')),
    })
    setBusy(false)
    if (error) setError(error.message)
    else navigate(next, { replace: true })
  }

  const qs = next === '/' ? '' : `?next=${encodeURIComponent(next)}`

  return (
    <AuthCard
      title="Sign in"
      footer={
        <>
          New here?{' '}
          <Link to={`/signup${qs}`} className="font-bold text-action hover:underline">
            Create an account
          </Link>
        </>
      }
    >
      <GoogleButton next={next} />
      <form onSubmit={onSubmit} className="grid gap-4">
        <label className="field">
          <span>Email</span>
          <input className="input" name="email" type="email" autoComplete="email" required />
        </label>
        <label className="field">
          <span>Password</span>
          <input className="input" name="password" type="password" autoComplete="current-password" required />
        </label>
        <button className="btn btn-primary mt-1 w-full" disabled={busy}>
          {busy && <span className="spinner" aria-hidden="true" />}
          Sign in
        </button>
        {error && <FormError message={error} />}
      </form>
    </AuthCard>
  )
}
