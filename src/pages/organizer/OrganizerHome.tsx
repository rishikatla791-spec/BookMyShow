import { Link } from 'react-router'
import { useAuth } from '../../auth/context'
import { EventCard, EventCardSkeleton } from '../../components/EventCard'
import { Roll } from '../../components/Roll'
import { Sparkle, TicketStub } from '../../components/TicketStub'
import { EVENT_CARD_COLUMNS } from '../../lib/events'
import { supabase } from '../../lib/supabase'
import { useAsync } from '../../lib/useAsync'

export function OrganizerHome() {
  const { session, profile } = useAuth()
  const userId = session?.user.id

  const events = useAsync(async () => {
    const { data, error } = await supabase
      .from('events')
      .select(EVENT_CARD_COLUMNS)
      .eq('organizer_id', userId!)
      .order('starts_at', { ascending: false })
    if (error) throw error
    return data
  }, [userId])

  const list = events.data ?? []

  return (
    <section>
      <div className="mb-10 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[3.25rem] sm:text-[4.5rem]">Your events</h1>
          {profile?.org_name && <span className="tag mt-3 -rotate-2 bg-lilac">{profile.org_name}</span>}
        </div>
        <Link to="/organizer/events/new" className="btn btn-primary">
          <Sparkle className="h-4 w-4" fill="var(--cream)" />
          <Roll>New event</Roll>
        </Link>
      </div>

      {events.error && (
        <p role="alert" className="mb-6 rounded-xl border-2 border-ink bg-danger-soft px-4 py-3 font-bold text-danger">
          {events.error.message}
        </p>
      )}

      {events.loading && !events.data ? (
        <div className="grid gap-6 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
          {Array.from({ length: 3 }, (_, i) => (
            <EventCardSkeleton key={i} />
          ))}
        </div>
      ) : list.length ? (
        <div className="grid gap-6 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
          {list.map((ev) => (
            <EventCard key={ev.id} event={ev} to={`/organizer/events/${ev.id}`} showStatus />
          ))}
        </div>
      ) : (
        <div className="slab grid place-items-center gap-6 px-6 py-14 text-center">
          <TicketStub face className="w-full max-w-[300px] -rotate-3" fill="var(--lilac)" row="A" seat="01" />
          <p className="font-display text-3xl font-extrabold tracking-tight">No events yet</p>
          <Link to="/organizer/events/new" className="btn btn-primary">
            <Roll>Create your first event</Roll>
          </Link>
        </div>
      )}
    </section>
  )
}
