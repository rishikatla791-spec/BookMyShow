-- M9: 24-hour reminders, reviews by people who were actually there, and admin platform totals.

-- ---------------------------------------------------------------------------
-- Reminders: pg_cron runs every hour and asks pg_net to call send-reminders. The function emails
-- confirmed bookings for events starting 22-24 hours from now and stamps reminder_sent_at, so a
-- booking is reminded exactly once however often the job runs.
-- ---------------------------------------------------------------------------
alter table public.bookings add column reminder_sent_at timestamptz;

create index bookings_reminder_due_idx on public.bookings (event_id) where status = 'confirmed' and reminder_sent_at is null;

select cron.schedule(
  'send-reminders',
  '0 * * * *',
  $$select private.call_edge_function('send-reminders', '{}'::jsonb)$$
);

-- ---------------------------------------------------------------------------
-- reviews: one per person per event, and only if their ticket was scanned at the door.
-- ---------------------------------------------------------------------------
create table public.reviews (
  id          uuid primary key default gen_random_uuid(),
  event_id    uuid not null references public.events (id) on delete cascade,
  user_id     uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  rating      smallint not null check (rating between 1 and 5),
  body        text not null default '' check (char_length(body) <= 1000),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (event_id, user_id)
);

create index reviews_event_idx on public.reviews (event_id, created_at desc);

create trigger reviews_set_updated_at
  before update on public.reviews
  for each row execute function private.set_updated_at();

alter table public.reviews enable row level security;

revoke all on table public.reviews from anon, authenticated;
grant select on table public.reviews to anon, authenticated;
grant insert (event_id, rating, body) on table public.reviews to authenticated;
grant update (rating, body) on table public.reviews to authenticated;
grant delete on table public.reviews to authenticated;
grant all on table public.reviews to service_role;

-- Attended = holds a ticket for this event that was checked in.
create function private.attended(p_event_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.tickets
     where event_id = p_event_id and user_id = (select auth.uid()) and checked_in_at is not null
  );
$$;

revoke all on function private.attended(uuid) from public;
grant execute on function private.attended(uuid) to authenticated;

create policy "reviews: readable with their event"
  on public.reviews for select
  to anon, authenticated
  using (exists (select 1 from public.events e where e.id = event_id));

create policy "reviews: attendees who were checked in write their own"
  on public.reviews for insert
  to authenticated
  with check ((select auth.uid()) = user_id and (select private.attended(event_id)));

create policy "reviews: authors edit their own"
  on public.reviews for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "reviews: authors delete their own"
  on public.reviews for delete
  to authenticated
  using ((select auth.uid()) = user_id);

-- Reviews with their authors' display names (profiles are private, so this is a function).
create function public.event_reviews(p_event_id uuid)
returns table (id uuid, rating smallint, body text, created_at timestamptz, author text, avatar_url text, mine boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select r.id, r.rating, r.body, r.created_at, coalesce(p.full_name, 'Guest'), p.avatar_url, coalesce(r.user_id = (select auth.uid()), false)
    from public.reviews r
    join public.profiles p on p.id = r.user_id
   where r.event_id = p_event_id
     and exists (select 1 from public.events e where e.id = p_event_id and e.status <> 'draft')
   order by r.created_at desc
   limit 200;
$$;

revoke all on function public.event_reviews(uuid) from public;
grant execute on function public.event_reviews(uuid) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- Admin: platform totals.
-- ---------------------------------------------------------------------------
create function public.admin_platform_stats()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.is_admin() then
    raise exception 'Admins only' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'users', (select count(*) from public.profiles),
    'organizers', (select count(*) from public.profiles where role = 'organizer'),
    'pending_requests', (select count(*) from public.organizer_requests where status = 'pending'),
    'events', (select count(*) from public.events),
    'events_published', (select count(*) from public.events where status = 'published'),
    'events_cancelled', (select count(*) from public.events where status = 'cancelled'),
    'tickets_sold', (select count(*) from public.tickets),
    'checked_in', (select count(*) from public.tickets where checked_in_at is not null),
    'revenue_paise', coalesce((select sum(amount_paise) from public.bookings where status = 'confirmed'), 0),
    'refunds_pending', (select count(*) from public.bookings where status = 'refund_pending')
  );
end;
$$;

revoke all on function public.admin_platform_stats() from public, anon;
grant execute on function public.admin_platform_stats() to authenticated;
