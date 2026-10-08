-- M8: door check-in, the organizer's sales dashboard, and cancelling an event.
--
-- Hard problem 6, "a ticket used once, by the right person": check_in() first checks that the
-- caller organizes the ticket's event, then admits with ONE statement:
--   update tickets set checked_in_at = now() where code = ... and checked_in_at is null
-- Zero rows updated means the ticket was already used: the check and the write are atomic, so two
-- scanners reading the same screenshot at the same moment admit it once.

create function public.check_in(p_code text, p_event_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_code uuid;
  ev public.events;
  t record;
begin
  if auth.uid() is null then
    raise exception 'Sign in to scan tickets' using errcode = '42501';
  end if;

  select * into ev from public.events where id = p_event_id;
  if not found or (ev.organizer_id <> auth.uid() and not private.is_admin()) then
    return jsonb_build_object('status', 'forbidden');
  end if;
  if ev.status = 'cancelled' then
    return jsonb_build_object('status', 'event_cancelled');
  end if;

  begin
    v_code := btrim(p_code)::uuid;
  exception when invalid_text_representation then
    return jsonb_build_object('status', 'not_found');
  end;

  -- The atomic admit.
  update public.tickets
     set checked_in_at = now(), checked_in_by = auth.uid()
   where code = v_code and event_id = p_event_id and checked_in_at is null
  returning id, seat_id, user_id, checked_in_at into t;

  if found then
    insert into public.audit_log (actor_id, action, entity, entity_id, details)
    values (auth.uid(), 'ticket.checked_in', 'tickets', t.id, jsonb_build_object('event_id', p_event_id));
    return jsonb_build_object('status', 'admitted') || private.ticket_summary(t.id);
  end if;

  -- Nothing admitted: say why, without revealing other organizers' tickets.
  select id, event_id, checked_in_at into t from public.tickets where code = v_code;
  if not found then
    return jsonb_build_object('status', 'not_found');
  end if;
  if t.event_id <> p_event_id then
    return jsonb_build_object('status', 'wrong_event');
  end if;
  return jsonb_build_object('status', 'already_used', 'checked_in_at', t.checked_in_at) || private.ticket_summary(t.id);
end;
$$;

create function private.ticket_summary(p_ticket_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'ticket_id', t.id,
    'row', s.row_label,
    'seat', s.seat_number,
    'tier', pt.name,
    'holder', coalesce(p.full_name, 'Guest')
  )
    from public.tickets t
    join public.seats s on s.id = t.seat_id
    join public.price_tiers pt on pt.id = s.tier_id
    join public.profiles p on p.id = t.user_id
   where t.id = p_ticket_id;
$$;

revoke all on function public.check_in(text, uuid) from public, anon;
grant execute on function public.check_in(text, uuid) to authenticated;
revoke all on function private.ticket_summary(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- event_stats: seats sold per tier, revenue, check-ins. Organizer of the event or an admin.
-- ---------------------------------------------------------------------------
create function public.event_stats(p_event_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  result jsonb;
begin
  if not exists (select 1 from public.events where id = p_event_id and (organizer_id = auth.uid() or private.is_admin())) then
    raise exception 'Event not found' using errcode = '42501';
  end if;

  select jsonb_build_object(
    'tiers', coalesce((
      select jsonb_agg(row_to_json(x) order by x.sort)
        from (
          select pt.id, pt.name, pt.color, pt.price_paise, pt.sort,
                 count(s.id) as seats,
                 count(s.id) filter (where s.status = 'booked') as sold,
                 count(s.id) filter (where s.status = 'held' and s.held_until > now()) as held,
                 count(s.id) filter (where s.status = 'booked') * pt.price_paise as revenue_paise
            from public.price_tiers pt
            left join public.seats s on s.tier_id = pt.id
           where pt.event_id = p_event_id
           group by pt.id
        ) x
    ), '[]'::jsonb),
    'revenue_paise', coalesce((select sum(amount_paise) from public.bookings where event_id = p_event_id and status = 'confirmed'), 0),
    'bookings', (select count(*) from public.bookings where event_id = p_event_id and status = 'confirmed'),
    'tickets', (select count(*) from public.tickets where event_id = p_event_id),
    'checked_in', (select count(*) from public.tickets where event_id = p_event_id and checked_in_at is not null),
    'recent_check_ins', coalesce((
      select jsonb_agg(private.ticket_summary(r.id) || jsonb_build_object('at', r.checked_in_at) order by r.checked_in_at desc)
        from (select id, checked_in_at from public.tickets
               where event_id = p_event_id and checked_in_at is not null
               order by checked_in_at desc limit 8) r
    ), '[]'::jsonb)
  ) into result;
  return result;
end;
$$;

revoke all on function public.event_stats(uuid) from public, anon;
grant execute on function public.event_stats(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- cancel_event (design question 4): nothing is deleted. The event becomes 'cancelled'; paid
-- bookings become 'refund_pending' (free ones 'cancelled'); open holds and pending bookings are
-- released; tickets stay as the holders' record and can no longer be checked in. Every holder is
-- emailed through pg_net -> notify-cancellation.
-- ---------------------------------------------------------------------------
create function public.cancel_event(p_event_id uuid, p_reason text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  ev public.events;
  affected int;
begin
  select * into ev from public.events where id = p_event_id for update;
  if not found or (ev.organizer_id <> auth.uid() and not private.is_admin()) then
    raise exception 'Event not found' using errcode = '42501';
  end if;
  if ev.status = 'cancelled' then
    raise exception 'This event is already cancelled';
  end if;

  update public.events set status = 'cancelled', cancelled_at = now() where id = p_event_id;

  update public.bookings
     set status = case when amount_paise > 0 then 'refund_pending' else 'cancelled' end::public.booking_status
   where event_id = p_event_id and status = 'confirmed';
  get diagnostics affected = row_count;

  update public.bookings set status = 'expired' where event_id = p_event_id and status = 'pending';
  update public.seats set status = 'available', held_by = null, held_until = null where event_id = p_event_id and status = 'held';

  insert into public.audit_log (actor_id, action, entity, entity_id, details)
  values (auth.uid(), 'event.cancelled', 'events', p_event_id,
          jsonb_build_object('bookings', affected, 'reason', nullif(btrim(coalesce(p_reason, '')), '')));

  perform private.call_edge_function('notify-cancellation',
    jsonb_build_object('event_id', p_event_id, 'reason', nullif(btrim(coalesce(p_reason, '')), '')));

  return jsonb_build_object('status', 'cancelled', 'bookings', affected);
end;
$$;

revoke all on function public.cancel_event(uuid, text) from public, anon;
grant execute on function public.cancel_event(uuid, text) to authenticated;

-- Cancellation emails go out once per event.
alter table public.events add column cancel_notified_at timestamptz;
