-- M3: price tiers and seats.
--
-- Design decision (README, question 3): everyone may read the seats of events they can see, but
-- never who holds a seat. Instead of a view we use column privileges: anon/authenticated may
-- SELECT every seat column except held_by and booking_id. Realtime (M5) applies the same column
-- privileges to change payloads, so a live seat map cannot leak holders either.

-- ---------------------------------------------------------------------------
-- price_tiers
-- ---------------------------------------------------------------------------
create table public.price_tiers (
  id          uuid primary key default gen_random_uuid(),
  event_id    uuid not null references public.events (id) on delete cascade,
  name        text not null check (char_length(btrim(name)) between 1 and 40),
  -- Money is integer paise, never a decimal: ₹500 = 50000. Capped at ₹1,00,000.
  price_paise integer not null check (price_paise between 0 and 10000000),
  color       text not null default 'lemon' check (color in ('lemon', 'lilac', 'mint', 'pink', 'tangerine', 'paper')),
  sort        smallint not null default 0,
  unique (event_id, name)
);

create index price_tiers_event_idx on public.price_tiers (event_id, sort);

-- ---------------------------------------------------------------------------
-- seats: status moves available -> held -> booked; the check keeps the columns consistent.
-- ---------------------------------------------------------------------------
create type public.seat_status as enum ('available', 'held', 'booked');

create table public.seats (
  id           uuid primary key default gen_random_uuid(),
  event_id     uuid not null references public.events (id) on delete cascade,
  tier_id      uuid not null references public.price_tiers (id) on delete cascade,
  row_label    text not null check (row_label ~ '^[A-Z]{1,2}$'),
  seat_number  smallint not null check (seat_number between 1 and 60),
  status       public.seat_status not null default 'available',
  held_by      uuid references public.profiles (id),
  held_until   timestamptz,
  booking_id   uuid, -- foreign key added with bookings (M6)
  unique (event_id, row_label, seat_number),
  constraint seats_state_consistent check (
       (status = 'available' and held_by is null and held_until is null and booking_id is null)
    or (status = 'held'      and held_by is not null and held_until is not null and booking_id is null)
    or (status = 'booked'    and booking_id is not null and held_by is null and held_until is null)
  )
);

create index seats_event_idx on public.seats (event_id);
create index seats_expiring_idx on public.seats (held_until) where status = 'held';
create index seats_holder_idx on public.seats (held_by, event_id) where status = 'held';

-- ---------------------------------------------------------------------------
-- Privileges and RLS: read-only through the API; writes only via save_seat_map() (and, later,
-- hold_seats() and the booking functions).
-- ---------------------------------------------------------------------------
alter table public.price_tiers enable row level security;
alter table public.seats enable row level security;

revoke all on table public.price_tiers from anon, authenticated;
revoke all on table public.seats from anon, authenticated;
grant select on table public.price_tiers to anon, authenticated;
grant select (id, event_id, tier_id, row_label, seat_number, status, held_until) on table public.seats to anon, authenticated;
grant all on table public.price_tiers to service_role;
grant all on table public.seats to service_role;

-- "Events you can see" is exactly the events RLS: the subquery runs with the caller's policies,
-- so anon sees tiers/seats of public events and organizers also see their drafts'.
create policy "price_tiers: readable with their event"
  on public.price_tiers for select
  to anon, authenticated
  using (exists (select 1 from public.events e where e.id = event_id));

create policy "seats: readable with their event"
  on public.seats for select
  to anon, authenticated
  using (exists (select 1 from public.events e where e.id = event_id));

-- ---------------------------------------------------------------------------
-- save_seat_map(event, tiers, rows): replaces the whole map in one transaction.
--   p_tiers: [{"name": "Gold", "price_paise": 50000, "color": "lemon"}, ...]   (1..8)
--   p_rows:  [{"label": "A", "seats": 20, "tier": "Gold"}, ...]                 (1..40 rows, <= 60 seats each)
-- A 10 x 20 map is one call and one INSERT ... SELECT over generate_series.
-- ---------------------------------------------------------------------------
create function public.save_seat_map(p_event_id uuid, p_tiers jsonb, p_rows jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  ev public.events;
  tier_count int;
  row_count int;
  seat_total int;
begin
  select * into ev from public.events where id = p_event_id for update;
  if not found or ev.organizer_id is distinct from auth.uid() then
    raise exception 'Event not found' using errcode = '42501';
  end if;
  if ev.status = 'cancelled' then
    raise exception 'Cancelled events cannot be changed';
  end if;
  if ev.first_sale_at is not null or exists (select 1 from public.seats where event_id = p_event_id and status = 'booked') then
    raise exception 'The seat map is locked once tickets are sold';
  end if;
  if exists (select 1 from public.seats where event_id = p_event_id and status = 'held' and held_until > now()) then
    raise exception 'Some seats are being held right now. Try again in a few minutes';
  end if;

  if jsonb_typeof(p_tiers) <> 'array' or jsonb_typeof(p_rows) <> 'array' then
    raise exception 'Tiers and rows must be lists';
  end if;
  tier_count := jsonb_array_length(p_tiers);
  row_count := jsonb_array_length(p_rows);
  if tier_count not between 1 and 8 then
    raise exception 'Use between 1 and 8 price tiers';
  end if;
  if row_count not between 1 and 40 then
    raise exception 'Use between 1 and 40 rows';
  end if;
  if (select count(distinct lower(btrim(t ->> 'name'))) from jsonb_array_elements(p_tiers) t) <> tier_count then
    raise exception 'Tier names must be different';
  end if;
  if (select count(distinct r ->> 'label') from jsonb_array_elements(p_rows) r) <> row_count then
    raise exception 'Row labels must be different';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_rows) r
     where not exists (select 1 from jsonb_array_elements(p_tiers) t where btrim(t ->> 'name') = btrim(r ->> 'tier'))
  ) then
    raise exception 'Every row needs one of the price tiers';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_rows) r
     where jsonb_typeof(r -> 'seats') <> 'number' or (r ->> 'seats')::numeric not between 1 and 60
        or (r ->> 'seats')::numeric <> trunc((r ->> 'seats')::numeric)
  ) then
    raise exception 'Each row has between 1 and 60 seats';
  end if;
  seat_total := (select sum((r ->> 'seats')::int) from jsonb_array_elements(p_rows) r);
  if seat_total > 2000 then
    raise exception 'A seat map can have at most 2000 seats';
  end if;

  -- Seats cascade with their tiers. Only expired holds can be left at this point.
  delete from public.price_tiers where event_id = p_event_id;

  insert into public.price_tiers (event_id, name, price_paise, color, sort)
  select p_event_id, btrim(t.value ->> 'name'), (t.value ->> 'price_paise')::int,
         coalesce(t.value ->> 'color', 'lemon'), (t.ordinality - 1)::smallint
    from jsonb_array_elements(p_tiers) with ordinality as t;

  insert into public.seats (event_id, tier_id, row_label, seat_number)
  select p_event_id, pt.id, r.value ->> 'label', n
    from jsonb_array_elements(p_rows) r
    join public.price_tiers pt on pt.event_id = p_event_id and pt.name = btrim(r.value ->> 'tier')
   cross join lateral generate_series(1, (r.value ->> 'seats')::int) as n;

  insert into public.audit_log (actor_id, action, entity, entity_id, details)
  values (auth.uid(), 'event.seat_map_saved', 'events', p_event_id,
          jsonb_build_object('tiers', tier_count, 'rows', row_count, 'seats', seat_total));

  return jsonb_build_object('tiers', tier_count, 'rows', row_count, 'seats', seat_total);
end;
$$;

revoke all on function public.save_seat_map(uuid, jsonb, jsonb) from public, anon;
grant execute on function public.save_seat_map(uuid, jsonb, jsonb) to authenticated;

-- ---------------------------------------------------------------------------
-- Publishing now needs a seat map. Same guard as M2 plus that one rule.
-- ---------------------------------------------------------------------------
create or replace function private.events_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' then
    new.updated_at := now();
  end if;

  -- Only direct Data API writes are checked; security definer RPCs and the service role
  -- enforce their own rules.
  if current_user not in ('anon', 'authenticated') then
    return new;
  end if;

  if tg_op = 'INSERT' then
    if new.status <> 'draft' then
      raise exception 'New events start as drafts';
    end if;
    if new.starts_at <= now() then
      raise exception 'The event must start in the future';
    end if;
    return new;
  end if;

  if old.status = 'cancelled' then
    raise exception 'Cancelled events cannot be changed';
  end if;
  if new.status = 'cancelled' then
    raise exception 'Use cancel_event() to cancel an event';
  end if;

  if old.first_sale_at is not null and (
       new.title, new.description, new.category, new.city, new.venue, new.host_name, new.starts_at, new.banner_path
     ) is distinct from (
       old.title, old.description, old.category, old.city, old.venue, old.host_name, old.starts_at, old.banner_path
     ) then
    raise exception 'Event details are locked once the first ticket is sold';
  end if;

  if new.starts_at is distinct from old.starts_at and new.starts_at <= now() then
    raise exception 'The event must start in the future';
  end if;

  if new.status = 'published' and old.status = 'draft' then
    if new.starts_at <= now() then
      raise exception 'Past events cannot be published';
    end if;
    if not exists (select 1 from public.seats s where s.event_id = new.id) then
      raise exception 'Add a seat map before publishing';
    end if;
    new.published_at := now();
  elsif new.status = 'draft' and old.status = 'published' then
    new.published_at := null;
  end if;

  return new;
end;
$$;

-- Seat maps change live (holds, bookings): stream them to open seat maps (used from M5).
alter publication supabase_realtime add table public.seats;
