import { useState } from 'react'
import { Link, useParams } from 'react-router'
import { FormError } from '../../components/AuthCard'
import { Avatar } from '../../components/Avatar'
import { Folder } from '../../components/Folder'
import { Roll } from '../../components/Roll'
import { TicketStub } from '../../components/TicketStub'
import type { Database } from '../../lib/database.types'
import { formatDateTime, formatPaise } from '../../lib/format'
import { supabase } from '../../lib/supabase'
import { useAsync } from '../../lib/useAsync'

type Tab = 'requests' | 'events' | 'stats'
type RequestStatus = Database['public']['Enums']['request_status']

export function AdminPage() {
  const { tab = 'requests' } = useParams() as { tab?: Tab }
  return (
    <section className="mx-auto max-w-5xl">
      <h1 className="mb-8 text-[3.25rem] sm:text-[4.5rem]">Admin</h1>
      <Folder
        tabs={[
          { label: 'Requests', to: '/admin', active: tab === 'requests', tint: 'bg-lilac' },
          { label: 'Events', to: '/admin/events', active: tab === 'events', tint: 'bg-mint' },
          { label: 'Stats', to: '/admin/stats', active: tab === 'stats', tint: 'bg-lemon' },
        ]}
      >
        <div className="p-5 sm:p-8">{tab === 'events' ? <EventsTab /> : tab === 'stats' ? <StatsTab /> : <RequestsTab />}</div>
      </Folder>
    </section>
  )
}

function RequestsTab() {
  const [status, setStatus] = useState<RequestStatus>('pending')
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const list = useAsync(async () => {
    const { data, error } = await supabase.rpc('admin_organizer_requests', { p_status: status })
    if (error) throw error
    return data
  }, [status])

  async function review(id: string, approve: boolean) {
    setBusy(id)
    setError(null)
    const { error } = await supabase.rpc('review_organizer_request', { p_request_id: id, p_approve: approve })
    setBusy(null)
    if (error) setError(error.message)
    list.reload()
  }

  const rows = list.data ?? []
  return (
    <div className="grid gap-5">
      <div className="flex flex-wrap gap-2" role="group" aria-label="Request status">
        {(['pending', 'approved', 'rejected'] as const).map((s) => (
          <button
            key={s}
            type="button"
            aria-pressed={status === s}
            onClick={() => setStatus(s)}
            className={`tag cursor-pointer px-3 py-1 text-xs ${status === s ? 'bg-ink text-cream' : 'bg-paper hover:bg-lemon'}`}
          >
            {s}
          </button>
        ))}
      </div>
      {error && <FormError message={error} />}
      {list.error && <FormError message={list.error.message} />}
      {list.loading && !list.data ? (
        <div className="skeleton h-40" aria-busy="true" />
      ) : rows.length === 0 ? (
        <div className="grid place-items-center gap-4 py-10 text-center">
          <TicketStub face className="w-full max-w-[240px] rotate-3" fill="var(--mint)" row="0" seat="00" />
          <p className="font-display text-2xl font-extrabold">Nothing {status}</p>
        </div>
      ) : (
        <ul className="grid gap-4">
          {rows.map((r) => (
            <li key={r.id} className="flex flex-wrap items-center gap-4 rounded-2xl border-2 border-ink bg-cream p-4">
              <Avatar url={r.avatar_url} name={r.full_name} size={52} />
              <div className="min-w-0 flex-1">
                <p className="font-display text-2xl leading-tight font-extrabold tracking-tight break-words">{r.org_name}</p>
                <p className="truncate text-sm font-bold text-ink-soft">
                  {r.full_name ?? 'No name'} · {r.email}
                </p>
                {r.note && <p className="mt-2 font-medium">{r.note}</p>}
                <p className="mt-1 text-xs font-bold text-ink-soft">
                  Sent {formatDateTime(r.created_at)}
                  {r.reviewed_at && ` · reviewed ${formatDateTime(r.reviewed_at)}`}
                </p>
              </div>
              {r.status === 'pending' && (
                <div className="flex gap-2">
                  <button type="button" className="btn btn-primary min-h-10" disabled={busy !== null} onClick={() => review(r.id, true)}>
                    {busy === r.id && <span className="spinner" aria-hidden="true" />}
                    <Roll>Approve</Roll>
                  </button>
                  <button type="button" className="btn btn-quiet min-h-10" disabled={busy !== null} onClick={() => review(r.id, false)}>
                    Reject
                  </button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function EventsTab() {
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const list = useAsync(async () => {
    const { data, error } = await supabase
      .from('events')
      .select('id, title, status, starts_at, city, host_name')
      .order('starts_at', { ascending: false })
      .limit(200)
    if (error) throw error
    return data
  }, [])

  async function unpublish(id: string, title: string) {
    if (!window.confirm(`Unpublish "${title}"? It disappears from the public site.`)) return
    setBusy(id)
    setError(null)
    const { error } = await supabase.rpc('admin_unpublish_event', { p_event_id: id })
    setBusy(null)
    if (error) setError(error.message)
    list.reload()
  }

  const rows = list.data ?? []
  return (
    <div className="grid gap-4">
      {error && <FormError message={error} />}
      {list.error && <FormError message={list.error.message} />}
      {list.loading && !list.data ? (
        <div className="skeleton h-40" aria-busy="true" />
      ) : rows.length === 0 ? (
        <p className="py-8 text-center font-display text-2xl font-extrabold">No events yet</p>
      ) : (
        <ul className="divide-y-2 divide-ink overflow-hidden rounded-2xl border-2 border-ink">
          {rows.map((ev) => (
            <li key={ev.id} className="flex flex-wrap items-center gap-3 bg-paper px-4 py-3">
              <div className="min-w-0 flex-1">
                <Link to={`/events/${ev.id}`} className="font-extrabold break-words hover:underline">
                  {ev.title}
                </Link>
                <p className="truncate text-sm font-semibold text-ink-soft">
                  {ev.host_name} · {ev.city} · {formatDateTime(ev.starts_at)}
                </p>
              </div>
              <span className={`tag ${ev.status === 'published' ? 'bg-mint' : ev.status === 'cancelled' ? 'bg-danger-soft text-danger' : 'bg-cream'}`}>
                {ev.status}
              </span>
              {ev.status === 'published' && (
                <button type="button" className="btn btn-quiet min-h-9 px-3 text-sm" disabled={busy !== null} onClick={() => unpublish(ev.id, ev.title)}>
                  {busy === ev.id && <span className="spinner" aria-hidden="true" />}
                  Unpublish
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

type PlatformStats = {
  users: number
  organizers: number
  pending_requests: number
  events: number
  events_published: number
  events_cancelled: number
  tickets_sold: number
  checked_in: number
  revenue_paise: number
  refunds_pending: number
}

function StatsTab() {
  const stats = useAsync(async () => {
    const { data, error } = await supabase.rpc('admin_platform_stats')
    if (error) throw error
    return data as unknown as PlatformStats
  }, [])
  const s = stats.data
  if (stats.error) return <FormError message={stats.error.message} />
  if (!s) return <div className="skeleton h-48" aria-busy="true" />
  const cards: [string, string, string][] = [
    ['Users', String(s.users), 'bg-lilac'],
    ['Organizers', `${s.organizers}${s.pending_requests ? ` (+${s.pending_requests} waiting)` : ''}`, 'bg-mint'],
    ['Events', `${s.events_published} live / ${s.events}`, 'bg-lemon'],
    ['Tickets sold', String(s.tickets_sold), 'bg-pink'],
    ['Checked in', String(s.checked_in), 'bg-paper'],
    ['Revenue', formatPaise(s.revenue_paise), 'bg-tangerine'],
  ]
  return (
    <div className="grid gap-4">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {cards.map(([label, value, tint]) => (
          <div key={label} className={`slab p-5 ${tint}`}>
            <p className="tag bg-paper">{label}</p>
            <p className="mt-3 font-display text-4xl font-extrabold tracking-tight">{value}</p>
          </div>
        ))}
      </div>
      {(s.refunds_pending > 0 || s.events_cancelled > 0) && (
        <p className="rounded-xl border-2 border-ink bg-lemon px-4 py-3 font-bold">
          {s.events_cancelled} cancelled event{s.events_cancelled === 1 ? '' : 's'} · {s.refunds_pending} refund{s.refunds_pending === 1 ? '' : 's'} to process
        </p>
      )}
    </div>
  )
}
