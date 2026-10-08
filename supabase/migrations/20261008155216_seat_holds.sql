-- M4: holding seats.
--
-- Hard problem 1, "two people, one seat": reading "available" and then writing "held" in two
-- steps lets both buyers win. hold_seats() does it in one transaction: it locks the rows with
-- SELECT ... FOR UPDATE, always in id order (two overlapping holds can never wait on each other
-- in opposite orders, so no deadlock), checks every seat, and only then writes. If any seat is
-- taken it raises and nothing changes. The second buyer's FOR UPDATE waits for the first commit,
-- then sees the seat as held and loses.
--
-- Hard problem 5, "holds that never get paid": a hold lasts 10 minutes; pg_cron runs
-- release_expired_holds() every minute, and because seats are in the realtime publication every
-- open seat map sees the seat come back.

create extension if not exists pg_cron with schema pg_catalog;

create function public.hold_seats(p_event_id uuid, p_seat_ids uuid[])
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

  -- Lock the wanted seats and every seat this user already holds here, in id order.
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

  -- Free: available, already mine, or held by someone whose hold has run out.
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

  -- Changing your selection replaces your hold: release what you no longer want.
  update public.seats
     set status = 'available', held_by = null, held_until = null
   where event_id = p_event_id and status = 'held' and held_by = uid and not (id = any (wanted));

  update public.seats
     set status = 'held', held_by = uid, held_until = until
   where id = any (wanted);

  return until;
end;
$$;

create function public.release_my_holds(p_event_id uuid)
returns integer
language sql
security definer
set search_path = ''
as $$
  with released as (
    update public.seats
       set status = 'available', held_by = null, held_until = null
     where event_id = p_event_id and status = 'held' and held_by = auth.uid()
    returning 1
  )
  select count(*)::int from released;
$$;

-- held_by is not readable through the API, so "which seats are mine" is a function.
create function public.my_holds(p_event_id uuid)
returns table (seat_id uuid, held_until timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select s.id, s.held_until
    from public.seats s
   where s.event_id = p_event_id and s.status = 'held' and s.held_by = auth.uid() and s.held_until > now()
   order by s.row_label, s.seat_number;
$$;

revoke all on function public.hold_seats(uuid, uuid[]) from public, anon;
revoke all on function public.release_my_holds(uuid) from public, anon;
revoke all on function public.my_holds(uuid) from public, anon;
grant execute on function public.hold_seats(uuid, uuid[]) to authenticated;
grant execute on function public.release_my_holds(uuid) to authenticated;
grant execute on function public.my_holds(uuid) to authenticated;

-- The sweeper. Public so the service role (tests, ops) can run it on demand; nobody else may.
create function public.release_expired_holds()
returns integer
language sql
security definer
set search_path = ''
as $$
  with released as (
    update public.seats
       set status = 'available', held_by = null, held_until = null
     where status = 'held' and held_until <= now()
    returning 1
  )
  select count(*)::int from released;
$$;

revoke all on function public.release_expired_holds() from public, anon, authenticated;
grant execute on function public.release_expired_holds() to service_role;

-- Every minute. cron.schedule() with a job name replaces an existing job of that name.
select cron.schedule('release-expired-holds', '* * * * *', 'select public.release_expired_holds()');
