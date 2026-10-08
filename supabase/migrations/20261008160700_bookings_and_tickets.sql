-- M6: bookings, tickets and the payment state machine.
--
-- Hard problem 2, "never trust the price": the browser sends only the event id.
-- create_pending_booking() finds the seats the caller holds and adds up their tier prices in
-- paise, inside Postgres. The Edge Function creates the Razorpay order with that amount.
--
-- Hard problem 4, "the same webhook twice": confirm_booking() locks the booking row, returns
-- 'already_confirmed' if it is, and tickets.seat_id is UNIQUE, so even buggy code cannot issue
-- two tickets for one seat. If the payment arrives after the hold expired and someone else took
-- a seat, nothing is booked and the booking becomes 'refund_pending'.

-- Razorpay's smallest charge is ₹1: a paid tier must cost at least 100 paise.
alter table public.price_tiers add constraint price_tiers_chargeable check (price_paise = 0 or price_paise >= 100);

-- ---------------------------------------------------------------------------
-- bookings: one payment for one or more seats of one event.
-- ---------------------------------------------------------------------------
create type public.booking_status as enum ('pending', 'confirmed', 'expired', 'cancelled', 'refund_pending', 'refunded');

create table public.bookings (
  id                   uuid primary key default gen_random_uuid(),
  user_id              uuid not null references public.profiles (id) on delete restrict,
  event_id             uuid not null references public.events (id) on delete restrict,
  status               public.booking_status not null default 'pending',
  seat_ids             uuid[] not null check (cardinality(seat_ids) between 1 and 6),
  amount_paise         integer not null check (amount_paise >= 0),
  currency             text not null default 'INR',
  razorpay_order_id    text unique,
  razorpay_payment_id  text unique,
  expires_at           timestamptz not null,
  confirmed_at         timestamptz,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now()
);

create index bookings_user_idx on public.bookings (user_id, created_at desc);
create index bookings_event_idx on public.bookings (event_id, status);
create index bookings_pending_idx on public.bookings (expires_at) where status = 'pending';

alter table public.seats
  add constraint seats_booking_fk foreign key (booking_id) references public.bookings (id) on delete restrict;

create trigger bookings_set_updated_at
  before update on public.bookings
  for each row execute function private.set_updated_at();

-- ---------------------------------------------------------------------------
-- tickets: one per seat. `code` is the random secret encoded in the QR.
-- ---------------------------------------------------------------------------
create table public.tickets (
  id              uuid primary key default gen_random_uuid(),
  booking_id      uuid not null references public.bookings (id) on delete restrict,
  seat_id         uuid not null unique references public.seats (id) on delete restrict,
  user_id         uuid not null references public.profiles (id) on delete restrict,
  event_id        uuid not null references public.events (id) on delete restrict,
  code            uuid not null unique default gen_random_uuid(),
  qr_path         text,
  checked_in_at   timestamptz,
  checked_in_by   uuid references public.profiles (id),
  created_at      timestamptz not null default now()
);

create index tickets_user_idx on public.tickets (user_id, created_at desc);
create index tickets_event_idx on public.tickets (event_id);
create index tickets_booking_idx on public.tickets (booking_id);

-- ---------------------------------------------------------------------------
-- RLS: read-only through the API. Buyers see their own; organizers see their events'; admins all.
-- ---------------------------------------------------------------------------
create function private.is_event_organizer(p_event_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  -- security definer: reads events without re-entering events/bookings policies.
  select exists (select 1 from public.events where id = p_event_id and organizer_id = (select auth.uid()));
$$;

revoke all on function private.is_event_organizer(uuid) from public;
grant execute on function private.is_event_organizer(uuid) to authenticated;

alter table public.bookings enable row level security;
alter table public.tickets enable row level security;

revoke all on table public.bookings from anon, authenticated;
revoke all on table public.tickets from anon, authenticated;
grant select on table public.bookings to authenticated;
grant select on table public.tickets to authenticated;
grant all on table public.bookings to service_role;
grant all on table public.tickets to service_role;

create policy "bookings: buyers read their own"
  on public.bookings for select to authenticated
  using ((select auth.uid()) = user_id);

create policy "bookings: organizers read their events'"
  on public.bookings for select to authenticated
  using ((select private.is_event_organizer(event_id)));

create policy "bookings: admins read all"
  on public.bookings for select to authenticated
  using ((select private.is_admin()));

create policy "tickets: holders read their own"
  on public.tickets for select to authenticated
  using ((select auth.uid()) = user_id);

create policy "tickets: organizers read their events'"
  on public.tickets for select to authenticated
  using ((select private.is_event_organizer(event_id)));

create policy "tickets: admins read all"
  on public.tickets for select to authenticated
  using ((select private.is_admin()));

-- Ticket holders can still open an event that was later unpublished.
create policy "events: ticket holders read their events"
  on public.events for select to authenticated
  using (exists (select 1 from public.tickets t where t.event_id = id and t.user_id = (select auth.uid())));

-- ---------------------------------------------------------------------------
-- create_pending_booking: called by the create-order Edge Function with the buyer's JWT.
-- ---------------------------------------------------------------------------
create function public.create_pending_booking(p_event_id uuid)
returns public.bookings
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  held uuid[];
  total integer;
  soonest timestamptz;
  b public.bookings;
begin
  if uid is null then
    raise exception 'Sign in to book' using errcode = '42501';
  end if;
  if not exists (select 1 from public.events where id = p_event_id and status = 'published' and starts_at > now()) then
    raise exception 'This event is not on sale';
  end if;

  -- The seats this user holds right now, priced from their tiers. Nothing comes from the client.
  select array_agg(s.id order by s.row_label, s.seat_number), sum(t.price_paise), min(s.held_until)
    into held, total, soonest
    from public.seats s
    join public.price_tiers t on t.id = s.tier_id
   where s.event_id = p_event_id and s.status = 'held' and s.held_by = uid and s.held_until > now();

  if held is null then
    raise exception 'Hold your seats first (holds last 10 minutes)';
  end if;

  -- One open booking per user and event: an older pending one is superseded.
  update public.bookings set status = 'expired'
   where user_id = uid and event_id = p_event_id and status = 'pending';

  insert into public.bookings (user_id, event_id, seat_ids, amount_paise, expires_at)
  values (uid, p_event_id, held, total, soonest)
  returning * into b;
  return b;
end;
$$;

revoke all on function public.create_pending_booking(uuid) from public, anon;
grant execute on function public.create_pending_booking(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- confirm_booking: the only way seats become booked and tickets exist. Service role only
-- (Edge Functions, after verifying Razorpay's signature or for free bookings).
--   returns 'confirmed' | 'already_confirmed' | 'refund_pending' | 'not_found' | 'amount_mismatch'
-- ---------------------------------------------------------------------------
create function public.confirm_booking(
  p_booking_id uuid default null,
  p_razorpay_order_id text default null,
  p_razorpay_payment_id text default null,
  p_amount_paise integer default null
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  b public.bookings;
  free_count int;
begin
  select * into b
    from public.bookings
   where (p_booking_id is not null and id = p_booking_id)
      or (p_razorpay_order_id is not null and razorpay_order_id = p_razorpay_order_id)
   limit 1
     for update;
  if not found then
    return 'not_found';
  end if;

  if b.status = 'confirmed' then
    return 'already_confirmed';
  end if;
  if b.status in ('refund_pending', 'refunded', 'cancelled') then
    return b.status::text;
  end if;
  if p_amount_paise is not null and p_amount_paise <> b.amount_paise then
    update public.bookings set status = 'refund_pending', razorpay_payment_id = coalesce(p_razorpay_payment_id, razorpay_payment_id) where id = b.id;
    return 'amount_mismatch';
  end if;
  if b.amount_paise > 0 and p_razorpay_payment_id is null then
    raise exception 'A paid booking needs a payment id';
  end if;

  -- Lock the seats in id order, then check every one is still this buyer's (or free again).
  perform 1 from public.seats where id = any (b.seat_ids) order by id for update;

  select count(*) into free_count
    from public.seats s
   where s.id = any (b.seat_ids)
     and (s.status = 'available'
          or (s.status = 'held' and (s.held_by = b.user_id or s.held_until <= now())));

  if free_count <> cardinality(b.seat_ids) then
    -- Paid, but someone else got a seat after the hold ran out: book nothing, flag for refund.
    update public.bookings
       set status = 'refund_pending', razorpay_payment_id = coalesce(p_razorpay_payment_id, razorpay_payment_id)
     where id = b.id;
    insert into public.audit_log (action, entity, entity_id, details)
    values ('booking.refund_needed', 'bookings', b.id, jsonb_build_object('reason', 'seats taken after hold expired'));
    return 'refund_pending';
  end if;

  update public.seats
     set status = 'booked', booking_id = b.id, held_by = null, held_until = null
   where id = any (b.seat_ids);

  insert into public.tickets (booking_id, seat_id, user_id, event_id)
  select b.id, s, b.user_id, b.event_id from unnest(b.seat_ids) as s;

  update public.bookings
     set status = 'confirmed', confirmed_at = now(), razorpay_payment_id = coalesce(p_razorpay_payment_id, razorpay_payment_id)
   where id = b.id;

  update public.events set first_sale_at = coalesce(first_sale_at, now()) where id = b.event_id;

  insert into public.audit_log (actor_id, action, entity, entity_id, details)
  values (b.user_id, 'booking.confirmed', 'bookings', b.id,
          jsonb_build_object('seats', cardinality(b.seat_ids), 'amount_paise', b.amount_paise, 'payment_id', p_razorpay_payment_id));
  return 'confirmed';
end;
$$;

revoke all on function public.confirm_booking(uuid, text, text, integer) from public, anon, authenticated;
grant execute on function public.confirm_booking(uuid, text, text, integer) to service_role;

-- ---------------------------------------------------------------------------
-- Holds and pending bookings expire together. Re-holding supersedes a pending booking.
-- ---------------------------------------------------------------------------
create or replace function public.release_expired_holds()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  freed int;
begin
  with released as (
    update public.seats
       set status = 'available', held_by = null, held_until = null
     where status = 'held' and held_until <= now()
    returning 1
  )
  select count(*)::int into freed from released;

  update public.bookings set status = 'expired' where status = 'pending' and expires_at <= now();
  return freed;
end;
$$;

-- hold_seats from M4, plus: a changed selection supersedes the buyer's pending booking.
create or replace function public.hold_seats(p_event_id uuid, p_seat_ids uuid[])
returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  ev public.events;
  wanted uuid[];
  locked_count int;
  taken record;
  until timestamptz := now() + interval '10 minutes';
begin
  if uid is null then
    raise exception 'Sign in to hold seats' using errcode = '42501';
  end if;

  wanted := array(select distinct unnest(p_seat_ids));
  if coalesce(array_length(wanted, 1), 0) not between 1 and 6 then
    raise exception 'Pick between 1 and 6 seats';
  end if;

  select * into ev from public.events where id = p_event_id;
  if not found or ev.status <> 'published' then
    raise exception 'This event is not on sale';
  end if;
  if ev.starts_at <= now() then
    raise exception 'This event has already started';
  end if;

  perform 1
     from public.seats s
    where s.event_id = p_event_id
      and (s.id = any (wanted) or (s.status = 'held' and s.held_by = uid))
    order by s.id
      for update;

  select count(*) into locked_count from public.seats s where s.event_id = p_event_id and s.id = any (wanted);
  if locked_count <> array_length(wanted, 1) then
    raise exception 'Some of those seats do not exist for this event';
  end if;

  select s.row_label, s.seat_number into taken
    from public.seats s
   where s.id = any (wanted)
     and not (
          s.status = 'available'
       or (s.status = 'held' and (s.held_by = uid or s.held_until <= now()))
     )
   order by s.row_label, s.seat_number
   limit 1;
  if found then
    raise exception 'Row % seat % was just taken', taken.row_label, taken.seat_number
      using errcode = 'P0001', hint = 'SEAT_TAKEN';
  end if;

  update public.seats
     set status = 'available', held_by = null, held_until = null
   where event_id = p_event_id and status = 'held' and held_by = uid and not (id = any (wanted));

  update public.seats
     set status = 'held', held_by = uid, held_until = until
   where id = any (wanted);

  update public.bookings set status = 'expired'
   where user_id = uid and event_id = p_event_id and status = 'pending';

  return until;
end;
$$;

-- Releasing a hold also drops the pending booking for it.
create or replace function public.release_my_holds(p_event_id uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  freed int;
begin
  with released as (
    update public.seats
       set status = 'available', held_by = null, held_until = null
     where event_id = p_event_id and status = 'held' and held_by = auth.uid()
    returning 1
  )
  select count(*)::int into freed from released;
  update public.bookings set status = 'expired'
   where user_id = auth.uid() and event_id = p_event_id and status = 'pending';
  return freed;
end;
$$;

-- Bookings and tickets change live on the organizer dashboard (M8).
alter publication supabase_realtime add table public.bookings, public.tickets;
