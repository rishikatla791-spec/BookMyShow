import { useState, type FormEvent } from 'react'
import { useAuth } from '../auth/context'
import { formatDateTime } from '../lib/format'
import { supabase } from '../lib/supabase'
import { useAsync } from '../lib/useAsync'
import { FormError } from './AuthCard'
import { Avatar } from './Avatar'
import { Roll } from './Roll'

function Stars({ value, size = 'text-xl' }: { value: number; size?: string }) {
  return (
    <span className={`${size} leading-none tracking-tight`} aria-label={`${value.toFixed(1)} out of 5`} role="img">
      {[1, 2, 3, 4, 5].map((n) => (
        <span key={n} className={n <= Math.round(value) ? 'text-ink' : 'text-ink/20'} aria-hidden="true">
          ★
        </span>
      ))}
    </span>
  )
}

/** Reviews: everyone reads them; only people whose ticket was scanned at the door can write one. */
export function Reviews({ eventId }: { eventId: string }) {
  const { session } = useAuth()
  const userId = session?.user.id
  const list = useAsync(async () => {
    const { data, error } = await supabase.rpc('event_reviews', { p_event_id: eventId })
    if (error) throw error
    return data
  }, [eventId, userId])
  const attended = useAsync(async () => {
    if (!userId) return false
    const { count } = await supabase
      .from('tickets')
      .select('id', { count: 'exact', head: true })
      .eq('event_id', eventId)
      .eq('user_id', userId)
      .not('checked_in_at', 'is', null)
    return (count ?? 0) > 0
  }, [eventId, userId])

  const reviews = list.data ?? []
  const mine = reviews.find((r) => r.mine)
  const average = reviews.length ? reviews.reduce((s, r) => s + r.rating, 0) / reviews.length : 0

  if (!reviews.length && !attended.data) return null

  return (
    <section className="mt-14" aria-labelledby="reviews-heading">
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <h2 id="reviews-heading" className="text-[2.25rem] sm:text-[3rem]">
          Reviews
        </h2>
        {reviews.length > 0 && (
          <span className="flex items-center gap-2 font-extrabold">
            <Stars value={average} />
            {average.toFixed(1)} · {reviews.length} review{reviews.length > 1 ? 's' : ''}
          </span>
        )}
      </div>

      {attended.data && <ReviewForm eventId={eventId} existing={mine ?? null} onSaved={list.reload} />}

      <ul className="mt-5 grid gap-4 md:grid-cols-2">
        {reviews.map((r) => (
          <li key={r.id} className="slab grid gap-3 p-5">
            <div className="flex items-center gap-3">
              <Avatar url={r.avatar_url} name={r.author} size={40} />
              <div className="min-w-0">
                <p className="truncate font-extrabold">
                  {r.author}
                  {r.mine && <span className="tag ml-2 bg-lemon">You</span>}
                </p>
                <p className="text-xs font-bold text-ink-soft">{formatDateTime(r.created_at)}</p>
              </div>
              <Stars value={r.rating} size="ml-auto text-lg" />
            </div>
            {r.body && <p className="font-medium break-words whitespace-pre-line">{r.body}</p>}
          </li>
        ))}
      </ul>
    </section>
  )
}

function ReviewForm({ eventId, existing, onSaved }: { eventId: string; existing: { id: string; rating: number; body: string } | null; onSaved: () => void }) {
  const [rating, setRating] = useState(existing?.rating ?? 0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!rating) return setError('Pick 1 to 5 stars')
    const body = String(new FormData(e.currentTarget).get('body') ?? '').trim()
    setBusy(true)
    setError(null)
    const { error } = existing
      ? await supabase.from('reviews').update({ rating, body }).eq('id', existing.id)
      : await supabase.from('reviews').insert({ event_id: eventId, rating, body })
    setBusy(false)
    if (error) return setError(error.message)
    onSaved()
  }

  return (
    <form onSubmit={onSubmit} className="slab grid gap-4 bg-lemon p-5">
      <p className="font-display text-2xl font-extrabold tracking-tight">{existing ? 'Your review' : 'You were there. How was it?'}</p>
      <div className="flex gap-1" role="radiogroup" aria-label="Rating">
        {[1, 2, 3, 4, 5].map((n) => (
          <button
            key={n}
            type="button"
            role="radio"
            aria-checked={rating === n}
            aria-label={`${n} star${n > 1 ? 's' : ''}`}
            onClick={() => setRating(n)}
            className={`sticker h-11 w-11 rounded-xl text-2xl transition-transform hover:-translate-y-0.5 ${n <= rating ? 'bg-ink text-lemon' : 'bg-paper text-ink/30'}`}
          >
            ★
          </button>
        ))}
      </div>
      <textarea className="input min-h-24 py-3" name="body" maxLength={1000} defaultValue={existing?.body} placeholder="What stood out? (optional)" />
      <button className="btn btn-primary justify-self-start" disabled={busy}>
        {busy && <span className="spinner" aria-hidden="true" />}
        <Roll>{existing ? 'Update review' : 'Post review'}</Roll>
      </button>
      {error && <FormError message={error} />}
    </form>
  )
}
