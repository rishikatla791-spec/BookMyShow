-- M2: organizer requests, admin approval, events and banners.
--
-- Pattern used from here on: grants + RLS decide what the Data API may do directly, and a
-- BEFORE trigger enforces state rules for those direct writes. Anything that must cross those
-- rules (approving a request, unpublishing someone else's event) is a security definer RPC that
-- checks the caller itself. Triggers recognise those RPCs because they run as the table owner.

-- Edge Functions and scripts write as service_role; triggers on those writes call private helpers.
-- (Without this, a service-role write only works when a cached plan from an earlier
-- authenticated request happens to be reused on the same connection.)
grant usage on schema private to service_role;

-- ---------------------------------------------------------------------------
-- profiles.org_name: set when a request is approved; users cannot write it (no column grant).
-- ---------------------------------------------------------------------------
alter table public.profiles add column org_name text check (char_length(org_name) <= 80);

-- True when the statement comes straight from the Data API (anon / authenticated), false inside
-- security definer functions and for the service role.
create function private.is_api_request()
returns boolean
language sql
stable
set search_path = ''
as $$
  select current_user in ('anon', 'authenticated');
$$;

-- ---------------------------------------------------------------------------
-- organizer_requests
-- ---------------------------------------------------------------------------
create type public.request_status as enum ('pending', 'approved', 'rejected');

create table public.organizer_requests (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references public.profiles (id) on delete cascade,
  org_name     text not null check (char_length(btrim(org_name)) between 2 and 80),
  note         text check (char_length(note) <= 500),
  status       public.request_status not null default 'pending',
  reviewed_by  uuid references public.profiles (id) on delete set null,
  reviewed_at  timestamptz,
  created_at   timestamptz not null default now()
);

-- One open request per user; rejected users may ask again.
create unique index organizer_requests_one_pending on public.organizer_requests (user_id) where status = 'pending';
create index organizer_requests_status_idx on public.organizer_requests (status, created_at);

alter table public.organizer_requests enable row level security;

revoke all on table public.organizer_requests from anon, authenticated;
grant select on table public.organizer_requests to authenticated;
grant all on table public.organizer_requests to service_role;

create policy "organizer_requests: users read their own"
  on public.organizer_requests for select
  to authenticated
  using ((select auth.uid()) = user_id);

create policy "organizer_requests: admins read all"
  on public.organizer_requests for select
  to authenticated
  using ((select private.is_admin()));

-- Writes go through these two functions only.
create function public.request_organizer(p_org_name text, p_note text default null)
returns public.organizer_requests
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  req public.organizer_requests;
begin
  if uid is null then
    raise exception 'Sign in to request organizer access' using errcode = '42501';
  end if;
  if private.my_role() <> 'attendee' then
    raise exception 'You can already host events';
  end if;
  if exists (select 1 from public.organizer_requests where user_id = uid and status = 'pending') then
    raise exception 'You already have a request waiting for review';
  end if;

  insert into public.organizer_requests (user_id, org_name, note)
  values (uid, btrim(p_org_name), nullif(btrim(coalesce(p_note, '')), ''))
  returning * into req;

  insert into public.audit_log (actor_id, action, entity, entity_id, details)
  values (uid, 'organizer_request.created', 'organizer_requests', req.id, jsonb_build_object('org_name', req.org_name));
  return req;
end;
$$;

create function public.review_organizer_request(p_request_id uuid, p_approve boolean)
returns public.organizer_requests
language plpgsql
security definer
set search_path = ''
as $$
declare
  req public.organizer_requests;
begin
  if not private.is_admin() then
    raise exception 'Only admins can review requests' using errcode = '42501';
  end if;

  select * into req from public.organizer_requests where id = p_request_id for update;
  if not found then
    raise exception 'Request not found';
  end if;
  if req.status <> 'pending' then
    raise exception 'This request was already reviewed';
  end if;

  update public.organizer_requests
     set status = case when p_approve then 'approved' else 'rejected' end::public.request_status,
         reviewed_by = auth.uid(),
         reviewed_at = now()
   where id = p_request_id
  returning * into req;

  if p_approve then
    -- Only attendees are promoted, so approving can never demote an admin.
    update public.profiles
       set role = 'organizer', org_name = req.org_name
     where id = req.user_id and role = 'attendee';
  end if;

  insert into public.audit_log (actor_id, action, entity, entity_id, details)
  values (auth.uid(), 'organizer_request.' || req.status, 'organizer_requests', req.id,
          jsonb_build_object('user_id', req.user_id, 'org_name', req.org_name));
  return req;
end;
$$;

-- The admin review list needs the requester's email, which lives in auth.users.
create function public.admin_organizer_requests(p_status public.request_status default 'pending')
returns table (
  id uuid, user_id uuid, full_name text, email text, avatar_url text,
  org_name text, note text, status public.request_status, created_at timestamptz, reviewed_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.is_admin() then
    raise exception 'Only admins can list requests' using errcode = '42501';
  end if;
  return query
    select r.id, r.user_id, p.full_name, u.email::text, p.avatar_url, r.org_name, r.note, r.status, r.created_at, r.reviewed_at
      from public.organizer_requests r
      join public.profiles p on p.id = r.user_id
      join auth.users u on u.id = r.user_id
     where r.status = p_status
     order by r.created_at;
end;
$$;

revoke all on function public.request_organizer(text, text) from public, anon;
revoke all on function public.review_organizer_request(uuid, boolean) from public, anon;
revoke all on function public.admin_organizer_requests(public.request_status) from public, anon;
grant execute on function public.request_organizer(text, text) to authenticated;
grant execute on function public.review_organizer_request(uuid, boolean) to authenticated;
grant execute on function public.admin_organizer_requests(public.request_status) to authenticated;

-- ---------------------------------------------------------------------------
-- events
-- ---------------------------------------------------------------------------
create type public.event_status as enum ('draft', 'published', 'cancelled');

create table public.events (
  id            uuid primary key default gen_random_uuid(),
  -- Defaults to the caller and is not writable through the API, so nobody can create an event
  -- in someone else's name.
  organizer_id  uuid not null default auth.uid() references public.profiles (id) on delete restrict,
  title         text not null check (char_length(btrim(title)) between 3 and 120),
  description   text not null default '' check (char_length(description) <= 5000),
  category      text not null check (category in ('fest', 'workshop', 'meetup', 'hackathon', 'concert', 'talk')),
  city          text not null check (char_length(btrim(city)) between 2 and 60),
  venue         text not null check (char_length(btrim(venue)) between 2 and 120),
  host_name     text not null check (char_length(btrim(host_name)) between 2 and 80),
  starts_at     timestamptz not null,
  banner_path   text check (banner_path is null or split_part(banner_path, '/', 1) = organizer_id::text),
  status        public.event_status not null default 'draft',
  published_at  timestamptz,
  cancelled_at  timestamptz,
  -- Set by the booking flow (M6) when the first ticket is sold; details are frozen from then on.
  first_sale_at timestamptz,
  fts           tsvector generated always as (
                  setweight(to_tsvector('english', coalesce(title, '')), 'A') ||
                  setweight(to_tsvector('english', coalesce(host_name, '') || ' ' || coalesce(venue, '') || ' ' || coalesce(city, '')), 'B') ||
                  setweight(to_tsvector('english', coalesce(description, '')), 'C')
                ) stored,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

comment on column public.events.fts is 'Full-text search over title (A), host/venue/city (B) and description (C).';

create index events_fts_idx on public.events using gin (fts);
create index events_listing_idx on public.events (status, starts_at);
create index events_organizer_idx on public.events (organizer_id, created_at desc);

alter table public.events enable row level security;

revoke all on table public.events from anon, authenticated;
grant select on table public.events to anon, authenticated;
grant insert (title, description, category, city, venue, host_name, starts_at, banner_path)
  on table public.events to authenticated;
grant update (title, description, category, city, venue, host_name, starts_at, banner_path, status)
  on table public.events to authenticated;
grant delete on table public.events to authenticated;
grant all on table public.events to service_role;

create policy "events: everyone reads published and cancelled events"
  on public.events for select
  to anon, authenticated
  using (status <> 'draft');

create policy "events: organizers read their own drafts"
  on public.events for select
  to authenticated
  using ((select auth.uid()) = organizer_id);

create policy "events: admins read everything"
  on public.events for select
  to authenticated
  using ((select private.is_admin()));

create policy "events: organizers create their own"
  on public.events for insert
  to authenticated
  with check (
    (select auth.uid()) = organizer_id
    and (select private.my_role()) in ('organizer', 'admin')
  );

create policy "events: organizers edit their own"
  on public.events for update
  to authenticated
  using ((select auth.uid()) = organizer_id)
  with check ((select auth.uid()) = organizer_id);

create policy "events: organizers delete their own unsold drafts"
  on public.events for delete
  to authenticated
  using ((select auth.uid()) = organizer_id and status = 'draft' and first_sale_at is null);

-- State rules for direct API writes.
create function private.events_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' then
    new.updated_at := now();
  end if;

  -- Inline rather than private.is_api_request(): the guard must not depend on schema privileges.
  if current_user not in ('anon', 'authenticated') then
    return new; -- security definer RPCs and the service role enforce their own rules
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

  -- UPDATE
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
    new.published_at := now();
  elsif new.status = 'draft' and old.status = 'published' then
    new.published_at := null;
  end if;

  return new;
end;
$$;

create trigger events_guard
  before insert or update on public.events
  for each row execute function private.events_guard();

-- Admins can take any event off sale; organizers do this with a normal update.
create function public.admin_unpublish_event(p_event_id uuid)
returns public.events
language plpgsql
security definer
set search_path = ''
as $$
declare
  ev public.events;
begin
  if not private.is_admin() then
    raise exception 'Only admins can unpublish other organizers'' events' using errcode = '42501';
  end if;
  update public.events
     set status = 'draft', published_at = null
   where id = p_event_id and status = 'published'
  returning * into ev;
  if not found then
    raise exception 'Only published events can be unpublished';
  end if;
  insert into public.audit_log (actor_id, action, entity, entity_id, details)
  values (auth.uid(), 'event.unpublished_by_admin', 'events', ev.id, jsonb_build_object('title', ev.title));
  return ev;
end;
$$;

revoke all on function public.admin_unpublish_event(uuid) from public, anon;
grant execute on function public.admin_unpublish_event(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- banners: public bucket, organizers write inside their own folder (<user_id>/<event_id>/...).
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('banners', 'banners', true, 5 * 1024 * 1024, array['image/webp', 'image/png', 'image/jpeg'])
on conflict (id) do nothing;

create policy "banners: organizers read their folder"
  on storage.objects for select
  to authenticated
  using (
    bucket_id = 'banners'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

create policy "banners: organizers upload to their folder"
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'banners'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and (select private.my_role()) in ('organizer', 'admin')
  );

create policy "banners: organizers replace their files"
  on storage.objects for update
  to authenticated
  using (bucket_id = 'banners' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (
    bucket_id = 'banners'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and (select private.my_role()) in ('organizer', 'admin')
  );

create policy "banners: organizers delete their files"
  on storage.objects for delete
  to authenticated
  using (bucket_id = 'banners' and (storage.foldername(name))[1] = (select auth.uid())::text);
