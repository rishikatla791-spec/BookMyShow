import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { useAuth } from '../../auth/context'
import { FormError } from '../../components/AuthCard'
import { EventBanner } from '../../components/EventCard'
import { Folder } from '../../components/Folder'
import { Roll } from '../../components/Roll'
import { CATEGORIES } from '../../lib/categories'
import { bannerUrl, type EventRow } from '../../lib/events'
import { fromLocalInput, toLocalInput } from '../../lib/format'
import { resizeImage } from '../../lib/image'
import { supabase } from '../../lib/supabase'
import { editorTabs, useEvent } from '../../lib/eventHooks'
import { useAsync } from '../../lib/useAsync'
import { useNow } from '../../lib/useNow'

/** Create (no id) or edit an event: details, banner, publish state. */
export function EventEditor() {
  const { id } = useParams()
  const navigate = useNavigate()
  const { session, profile } = useAuth()
  const event = useEvent(id)

  if (id && event.loading && !event.data) {
    return <div className="skeleton h-[600px]" aria-busy="true" />
  }
  if (id && !event.loading && (!event.data || event.data.organizer_id !== session?.user.id)) {
    return <NotYours />
  }

  return (
    <section className="mx-auto max-w-4xl">
      <EditorHeader event={event.data ?? null} onChange={event.reload} />
      <Folder tabs={editorTabs(id, 'details')}>
        <EventForm
          key={event.data?.id ?? 'new'}
          event={event.data ?? null}
          defaultHost={profile?.org_name ?? profile?.full_name ?? ''}
          userId={session!.user.id}
          onSaved={(saved, created) => (created ? navigate(`/organizer/events/${saved.id}`, { replace: true }) : event.reload())}
          onDeleted={() => navigate('/organizer', { replace: true })}
        />
      </Folder>
    </section>
  )
}

export function EditorHeader({ event, onChange, refreshKey }: { event: EventRow | null; onChange?: () => void; refreshKey?: unknown }) {
  return (
    <>
      <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <Link to="/organizer" className="tag bg-paper hover:bg-lemon">
            ← Your events
          </Link>
          <h1 className="mt-4 truncate text-[2.75rem] sm:text-[4rem]">{event ? event.title : 'New event'}</h1>
        </div>
        {event && (
          <div className="flex flex-wrap items-center gap-2">
            <span className={`tag ${event.status === 'published' ? 'bg-mint' : event.status === 'cancelled' ? 'bg-danger-soft text-danger' : 'bg-paper'}`}>
              {event.status}
            </span>
            {event.status !== 'draft' && (
              <Link to={`/events/${event.id}`} className="btn btn-quiet min-h-10 px-4 text-sm">
                <Roll>View page</Roll>
              </Link>
            )}
          </div>
        )}
      </div>
      {event?.status === 'draft' && <PublishBar event={event} onChange={onChange} refreshKey={refreshKey} />}
    </>
  )
}

/**
 * Drafts are visible only to their organizer, so every editor tab says so and offers the next
 * step: add a seat map, or publish.
 */
function PublishBar({ event, onChange, refreshKey }: { event: EventRow; onChange?: () => void; refreshKey?: unknown }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const seats = useAsync(async () => {
    const { count, error } = await supabase.from('seats').select('id', { count: 'exact', head: true }).eq('event_id', event.id)
    if (error) throw error
    return count ?? 0
  }, [event.id, event.updated_at, refreshKey])

  async function publish() {
    setBusy(true)
    setError(null)
    const { error } = await supabase.from('events').update({ status: 'published' }).eq('id', event.id)
    setBusy(false)
    if (error) return setError(error.message)
    onChange?.()
  }

  const ready = (seats.data ?? 0) > 0
  return (
    <div className={`mb-8 flex flex-wrap items-center gap-3 rounded-2xl border-2 border-ink px-5 py-4 shadow-hard-sm ${ready ? 'bg-mint' : 'bg-lemon'}`} role="status">
      <p className="min-w-0 flex-1 font-bold">
        <span className="font-extrabold">Draft: only you can see this event.</span>{' '}
        {seats.loading && seats.data === undefined ? '' : ready ? 'It has a seat map, so it is ready to go live.' : 'Next: add a seat map, then publish.'}
      </p>
      {ready ? (
        <button type="button" className="btn btn-primary min-h-10" onClick={publish} disabled={busy}>
          {busy && <span className="spinner" aria-hidden="true" />}
          <Roll>Publish now</Roll>
        </button>
      ) : (
        !seats.loading && (
          <Link to={`/organizer/events/${event.id}/seats`} className="btn btn-quiet min-h-10">
            <Roll>Add seat map</Roll>
          </Link>
        )
      )}
      {error && <p className="w-full font-bold text-danger">{error}</p>}
    </div>
  )
}

export function NotYours() {
  return (
    <div className="slab mx-auto max-w-xl p-8 text-center">
      <p className="font-display text-3xl font-extrabold">Event not found</p>
      <p className="mt-2 font-semibold text-ink-soft">It does not exist, or it belongs to another organizer.</p>
      <Link to="/organizer" className="btn btn-primary mt-6">
        <Roll>Your events</Roll>
      </Link>
    </div>
  )
}

type FormProps = {
  event: EventRow | null
  defaultHost: string
  userId: string
  onSaved: (event: EventRow, created: boolean) => void
  onDeleted: () => void
}

function EventForm({ event, defaultHost, userId, onSaved, onDeleted }: FormProps) {
  const [busy, setBusy] = useState<null | 'save' | 'publish' | 'delete'>(null)
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)
  const [file, setFile] = useState<File | null>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  const now = useNow()
  const locked = Boolean(event?.first_sale_at)
  const cancelled = event?.status === 'cancelled'
  const readOnly = locked || cancelled

  const preview = useMemo(() => (file ? URL.createObjectURL(file) : null), [file])
  useEffect(() => () => {
    if (preview) URL.revokeObjectURL(preview)
  }, [preview])

  async function uploadBanner(eventId: string) {
    if (!file) return event?.banner_path ?? null
    const blob = await resizeImage(file)
    const ext = blob.type === 'image/webp' ? 'webp' : 'png'
    const path = `${userId}/${eventId}/banner-${Date.now()}.${ext}`
    const { error } = await supabase.storage.from('banners').upload(path, blob, { contentType: blob.type, cacheControl: '31536000' })
    if (error) throw error
    return path
  }

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = new FormData(e.currentTarget)
    const startsLocal = String(form.get('starts_at'))
    if (!startsLocal || new Date(startsLocal).getTime() <= Date.now()) {
      return setError('Pick a date and time in the future')
    }
    const values = {
      title: String(form.get('title')).trim(),
      category: String(form.get('category')),
      host_name: String(form.get('host_name')).trim(),
      starts_at: fromLocalInput(startsLocal),
      city: String(form.get('city')).trim(),
      venue: String(form.get('venue')).trim(),
      description: String(form.get('description') ?? '').trim(),
    }
    setBusy('save')
    setError(null)
    setSaved(false)
    try {
      if (!event) {
        const { data: created, error } = await supabase.from('events').insert(values).select().single()
        if (error) throw error
        if (file) {
          const banner_path = await uploadBanner(created.id)
          const { error: upErr } = await supabase.from('events').update({ banner_path }).eq('id', created.id)
          if (upErr) throw upErr
        }
        onSaved(created, true)
      } else {
        const oldPath = event.banner_path
        const banner_path = await uploadBanner(event.id)
        const { data: updated, error } = await supabase
          .from('events')
          .update({ ...values, banner_path })
          .eq('id', event.id)
          .select()
          .single()
        if (error) throw error
        if (file && oldPath && oldPath !== banner_path) {
          await supabase.storage.from('banners').remove([oldPath]) // best effort: the old file is unused now
        }
        setFile(null)
        setSaved(true)
        onSaved(updated, false)
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String((err as { message?: string }).message ?? err))
    } finally {
      setBusy(null)
    }
  }

  async function setStatus(status: 'draft' | 'published') {
    if (!event) return
    setBusy('publish')
    setError(null)
    const { data, error } = await supabase.from('events').update({ status }).eq('id', event.id).select().single()
    setBusy(null)
    if (error) return setError(error.message)
    onSaved(data, false)
  }

  async function onDelete() {
    if (!event || !window.confirm(`Delete "${event.title}"? This cannot be undone.`)) return
    setBusy('delete')
    setError(null)
    const { data, error } = await supabase.from('events').delete().eq('id', event.id).select()
    setBusy(null)
    if (error) return setError(error.message)
    if (!data?.length) return setError('Only unsold drafts can be deleted')
    if (event.banner_path) await supabase.storage.from('banners').remove([event.banner_path])
    onDeleted()
  }

  const banner = preview ?? bannerUrl(event?.banner_path)
  const minStart = toLocalInput(new Date(now + 5 * 60_000).toISOString())

  return (
    <form onSubmit={onSubmit} className="grid gap-6 p-6 sm:p-9">
      {locked && !cancelled && (
        <p className="rounded-xl border-2 border-ink bg-lemon px-4 py-3 font-bold">
          Tickets have been sold, so the details are locked. You can still publish or unpublish.
        </p>
      )}
      {cancelled && (
        <p className="rounded-xl border-2 border-ink bg-danger-soft px-4 py-3 font-bold text-danger">This event was cancelled.</p>
      )}

      {/* Banner: shown whole at 16:9, the same frame the cards use. */}
      <div className="grid gap-2">
        <span className="text-sm font-extrabold">Banner</span>
        <button
          type="button"
          disabled={readOnly}
          onClick={() => fileInput.current?.click()}
          className="group @container relative aspect-[16/9] overflow-hidden rounded-2xl border-2 border-ink bg-cream text-left shadow-hard-sm disabled:cursor-not-allowed"
        >
          {banner ? (
            <img src={banner} alt="Banner preview" className="h-full w-full object-cover" />
          ) : event ? (
            <EventBanner event={event} />
          ) : (
            <span className="grid h-full place-items-center font-display text-2xl font-extrabold text-ink-soft">Add a banner</span>
          )}
          {!readOnly && (
            <span className="tag absolute right-3 bottom-3 bg-lemon transition-transform group-hover:-rotate-3">
              {banner ? 'Replace' : 'Upload'} · 16:9
            </span>
          )}
        </button>
        <input
          ref={fileInput}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0]
            if (f && f.size > 15 * 1024 * 1024) return setError('Pick an image under 15 MB')
            if (f) setFile(f)
            e.target.value = ''
          }}
        />
      </div>

      <fieldset disabled={readOnly} className="grid gap-5 sm:grid-cols-2">
        <label className="field sm:col-span-2">
          <span>Title</span>
          <input className="input" name="title" required minLength={3} maxLength={120} defaultValue={event?.title} />
        </label>
        <label className="field">
          <span>Category</span>
          <select className="input cursor-pointer" name="category" required defaultValue={event?.category ?? 'fest'}>
            {CATEGORIES.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Hosted by</span>
          <input className="input" name="host_name" required minLength={2} maxLength={80} defaultValue={event?.host_name ?? defaultHost} />
        </label>
        <label className="field">
          <span>Starts</span>
          <input
            className="input"
            type="datetime-local"
            name="starts_at"
            required
            min={minStart}
            defaultValue={event ? toLocalInput(event.starts_at) : ''}
          />
        </label>
        <label className="field">
          <span>City</span>
          <input className="input" name="city" required minLength={2} maxLength={60} placeholder="Hyderabad" defaultValue={event?.city} />
        </label>
        <label className="field sm:col-span-2">
          <span>Venue</span>
          <input className="input" name="venue" required minLength={2} maxLength={120} placeholder="Main Auditorium, CMRCET" defaultValue={event?.venue} />
        </label>
        <label className="field sm:col-span-2">
          <span>Description</span>
          <textarea className="input min-h-36 py-3" name="description" maxLength={5000} defaultValue={event?.description} />
        </label>
      </fieldset>

      <div className="flex flex-wrap items-center gap-3">
        {!readOnly && (
          <button className="btn btn-primary" disabled={busy !== null}>
            {busy === 'save' && <span className="spinner" aria-hidden="true" />}
            <Roll>{event ? 'Save changes' : 'Create draft'}</Roll>
          </button>
        )}
        {event && !cancelled && (
          <button
            type="button"
            className={`btn ${event.status === 'published' ? 'btn-quiet' : 'btn-lemon'}`}
            disabled={busy !== null}
            onClick={() => setStatus(event.status === 'published' ? 'draft' : 'published')}
          >
            {busy === 'publish' && <span className="spinner" aria-hidden="true" />}
            <Roll>{event.status === 'published' ? 'Unpublish' : 'Publish'}</Roll>
          </button>
        )}
        {saved && <span role="status" className="tag bg-mint">Saved</span>}
        {event && event.status === 'draft' && !locked && (
          <button type="button" className="btn btn-quiet ml-auto text-danger" disabled={busy !== null} onClick={onDelete}>
            {busy === 'delete' && <span className="spinner" aria-hidden="true" />}
            Delete draft
          </button>
        )}
      </div>
      {error && <FormError message={error} />}
    </form>
  )
}
