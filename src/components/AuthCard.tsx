import { useEffect, useState, type ReactNode } from 'react'
import { fetchEnabledProviders, supabase } from '../lib/supabase'
import { Folder } from './Folder'
import { Sparkle, TicketStub } from './TicketStub'

type Mode = 'signin' | 'signup'
type Props = { mode: Mode; next: string; children: ReactNode }

const POSTER = {
  signin: { bg: 'bg-lilac', line1: 'Back for', line2: 'more?', ticket: 'var(--lemon)', row: 'C', seat: '12' },
  signup: { bg: 'bg-mint', line1: 'Grab your', line2: 'seat.', ticket: 'var(--pink)', row: 'A', seat: '01' },
} as const

export function AuthCard({ mode, next, children }: Props) {
  const p = POSTER[mode]
  const qs = next === '/' ? '' : `?next=${encodeURIComponent(next)}`
  const tabs = [
    { label: 'Sign in', to: `/login${qs}`, active: mode === 'signin', tint: 'bg-lilac' },
    { label: 'Create account', to: `/signup${qs}`, active: mode === 'signup', tint: 'bg-mint' },
  ]

  return (
    <div className="mx-auto grid w-full max-w-[1120px] items-stretch gap-10 lg:min-h-[calc(100svh-12rem)] lg:grid-cols-[1.08fr_1fr] lg:content-center">
      {/* Poster panel: desktop only. Poke the ticket. */}
      <div className={`slab relative hidden min-h-[540px] overflow-hidden ${p.bg} p-10 lg:flex lg:flex-col lg:justify-between`}>
        <div className="flex flex-wrap gap-2" aria-hidden="true">
          <span className="tag bg-paper">Fests</span>
          <span className="tag bg-paper">Workshops</span>
          <span className="tag bg-paper">Meetups</span>
        </div>
        <p className="font-display text-[5.5rem] leading-[0.86] font-extrabold tracking-[-0.045em]" aria-hidden="true">
          {p.line1}
          <br />
          {p.line2}
        </p>
        <div className="relative">
          <TicketStub key={mode} face className="w-[82%] -rotate-[4deg]" fill={p.ticket} row={p.row} seat={p.seat} />
          <Sparkle className="wobble pointer-events-none absolute -top-12 right-6 h-16 w-16" fill="var(--paper)" />
          <Sparkle className="pointer-events-none absolute right-0 bottom-0 h-9 w-9" fill="var(--tangerine)" />
        </div>
      </div>

      <div className="flex flex-col justify-center">
        {/* Phones get the poster line instead of the panel. */}
        <p className="mb-6 font-display text-[3.25rem] leading-[0.88] font-extrabold tracking-[-0.04em] lg:hidden" aria-hidden="true">
          {p.line1} <span className={`inline-block -rotate-2 rounded-xl border-2 border-ink px-2 ${p.bg}`}>{p.line2}</span>
        </p>
        <Folder tabs={tabs}>
          <div className="p-6 sm:p-8">
            <h1 className="sr-only">{mode === 'signin' ? 'Sign in' : 'Create account'}</h1>
            {children}
          </div>
        </Folder>
        {/* Below the form when the poster panel is hidden: the page never ends in empty paper. */}
        <TicketStub key={`m-${mode}`} face className="mx-auto mt-12 w-[80%] max-w-[360px] rotate-[3deg] lg:hidden" fill={p.ticket} row={p.row} seat={p.seat} />
      </div>
    </div>
  )
}

/** Shown only when Google is switched on for the project, so a disabled provider never dead-ends. */
export function GoogleButton({ next }: { next: string }) {
  const [enabled, setEnabled] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    fetchEnabledProviders().then((p) => setEnabled(p.google))
  }, [])

  if (!enabled) return null

  async function go() {
    setBusy(true)
    setError(null)
    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: `${window.location.origin}${next}` },
    })
    if (error) {
      setError(error.message)
      setBusy(false)
    }
  }

  return (
    <>
      <button type="button" className="btn btn-quiet w-full" onClick={go} disabled={busy}>
        {busy ? (
          <span className="spinner" aria-hidden="true" />
        ) : (
          <svg viewBox="0 0 48 48" className="h-5 w-5" aria-hidden="true">
            <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
            <path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
            <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z" />
            <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
          </svg>
        )}
        Continue with Google
      </button>
      {error && <FormError message={error} />}
      <div className="my-6 flex items-center gap-3">
        <span className="h-0.5 flex-1 bg-ink" />
        <span className="tag bg-cream">or</span>
        <span className="h-0.5 flex-1 bg-ink" />
      </div>
    </>
  )
}

export function FormError({ message }: { message: string }) {
  return (
    <p role="alert" className="mt-3 rounded-xl border-2 border-ink bg-danger-soft px-3.5 py-2.5 text-sm font-bold text-danger">
      {message}
    </p>
  )
}
