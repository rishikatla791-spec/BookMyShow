-- A price tier with no rows advertised a price nobody could buy ("from ₹200" while the cheapest real
-- seat was ₹300). save_seat_map() now refuses tiers that no row uses; everything else is unchanged.

create or replace function public.save_seat_map(p_event_id uuid, p_tiers jsonb, p_rows jsonb)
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
  -- Every tier must be used by at least one row: an empty tier would advertise a price nobody can buy.
  if exists (
    select 1 from jsonb_array_elements(p_tiers) t
     where not exists (select 1 from jsonb_array_elements(p_rows) r where btrim(r ->> 'tier') = btrim(t ->> 'name'))
  ) then
    raise exception 'Tier "%" has no rows. Give it a row or remove it', (
      select btrim(t ->> 'name') from jsonb_array_elements(p_tiers) t
       where not exists (select 1 from jsonb_array_elements(p_rows) r where btrim(r ->> 'tier') = btrim(t ->> 'name'))
       limit 1);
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
