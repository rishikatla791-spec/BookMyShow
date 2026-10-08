import { useState, type FormEvent } from 'react'
import { Navigate } from 'react-router'
import { useAuth } from '../../auth/context'
import { FormError } from '../../components/AuthCard'
import { Folder } from '../../components/Folder'
import { Roll } from '../../components/Roll'
import { Sparkle } from '../../components/TicketStub'
import { formatDateTime } from '../../lib/format'
import { supabase } from '../../lib/supabase'
import { useAsync } from '../../lib/useAsync'

/** Attendees ask to host events here; an admin approves (or rejects) the request. */
export function RequestAccess() {
  const { session, profile, refreshProfile } = useAuth()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const userId = session?.user.id

  const latest = useAsync(async () => {
    const { data, error } = await supabase
      .from('organizer_requests')
      .select('id, org_name, status, created_at, reviewed_at')
      .eq('user_id', userId!)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle()
    if (error) throw error
    return data
  }, [userId])

  if (profile && profile.role !== 'attendee') return <Navigate to="/organizer" replace />

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = new FormData(e.currentTarget)
    setBusy(true)
    setError(null)
    const { error } = await supabase.rpc('request_organizer', {
      p_org_name: String(form.get('org_name')).trim(),
      p_note: String(form.get('note') ?? '').trim() || undefined,
    })
    setBusy(false)
    if (error) return setError(error.message)
    latest.reload()
    await refreshProfile()
  }

  const req = latest.data
  const pending = req?.status === 'pending'

  return (
    <div className="mx-auto max-w-2xl">
      <h1 className="mb-8 text-[3.25rem] sm:text-[4.5rem]">Host events</h1>
      <Folder tabs={[{ label: 'Organizer access', to: '/organizer/request', active: true }]}>
        <div className="p-6 sm:p-9">
          {latest.loading && !latest.data ? (
            <div className="skeleton h-40" aria-busy="true" />
          ) : pending ? (
            <div className="grid justify-items-start gap-4">
              <span className="tag -rotate-2 bg-lemon">Waiting for review</span>
              <p className="font-display text-3xl font-extrabold tracking-tight">{req.org_name}</p>
              <p className="font-semibold text-ink-soft">Sent {formatDateTime(req.created_at)}</p>
              <button
                type="button"
                className="btn btn-quiet"
                onClick={() => {
                  latest.reload()
                  void refreshProfile() // approval changes the role; the page then moves on
                }}
              >
                <Roll>Check again</Roll>
              </button>
            </div>
          ) : (
            <form onSubmit={onSubmit} className="grid gap-5">
              {req?.status === 'rejected' && (
                <p className="rounded-xl border-2 border-ink bg-danger-soft px-4 py-3 font-bold text-danger">
                  Your request for {req.org_name} was not approved. You can send a new one.
                </p>
              )}
              <label className="field">
                <span>Club or organization</span>
                <input className="input" name="org_name" required minLength={2} maxLength={80} placeholder="e.g. Robotics Club" defaultValue={req?.org_name ?? ''} />
              </label>
              <label className="field">
                <span>What will you host? (optional)</span>
                <textarea className="input min-h-28 py-3" name="note" maxLength={500} placeholder="Fests, workshops, meetups..." />
              </label>
              <button className="btn btn-primary justify-self-start" disabled={busy}>
                {busy ? <span className="spinner" aria-hidden="true" /> : <Sparkle className="h-4 w-4" fill="var(--cream)" />}
                <Roll>Send request</Roll>
              </button>
              {error && <FormError message={error} />}
            </form>
          )}
        </div>
      </Folder>
    </div>
  )
}
