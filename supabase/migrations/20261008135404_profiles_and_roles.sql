-- M1: profiles, roles and the audit log.
--
-- Design decision (README, question 1): a user must never be able to change their own role.
-- We use column-level privileges: the `authenticated` role may UPDATE only full_name and avatar_url.
-- `update profiles set role = 'admin'` is rejected by Postgres itself (42501 permission denied)
-- before RLS is even consulted. Role changes happen only inside security definer functions
-- (organizer approval in M2), which run as the table owner.

-- Helpers live in a schema the Data API does not expose, so they cannot be called as RPCs.
create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to authenticated;

create type public.user_role as enum ('attendee', 'organizer', 'admin');

-- ---------------------------------------------------------------------------
-- profiles
-- ---------------------------------------------------------------------------
create table public.profiles (
  id          uuid primary key references auth.users (id) on delete cascade,
  full_name   text check (char_length(full_name) <= 80),
  avatar_url  text check (avatar_url ~ '^https?://'),
  role        public.user_role not null default 'attendee',
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

comment on table public.profiles is 'One row per auth user, created by the on_auth_user_created trigger.';
comment on column public.profiles.role is 'Not writable by users: changed only by security definer functions.';

alter table public.profiles enable row level security;

revoke all on table public.profiles from anon, authenticated;
grant select on table public.profiles to authenticated;
grant update (full_name, avatar_url) on table public.profiles to authenticated;
grant all on table public.profiles to service_role;

-- ---------------------------------------------------------------------------
-- Role helpers (design question 2)
-- A policy on profiles that itself selects from profiles would recurse through RLS.
-- A security definer function runs as its owner, which bypasses RLS, so the lookup
-- inside it does not re-enter the policy.
-- ---------------------------------------------------------------------------
create function private.my_role()
returns public.user_role
language sql
stable
security definer
set search_path = ''
as $$
  select role from public.profiles where id = (select auth.uid());
$$;

create function private.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(private.my_role() = 'admin', false);
$$;

revoke all on function private.my_role() from public;
revoke all on function private.is_admin() from public;
grant execute on function private.my_role() to authenticated;
grant execute on function private.is_admin() to authenticated;

-- ---------------------------------------------------------------------------
-- profiles policies
-- No INSERT or DELETE policies: rows are created by the sign-up trigger and
-- removed by the cascade from auth.users.
-- ---------------------------------------------------------------------------
create policy "profiles: users read their own row"
  on public.profiles for select
  to authenticated
  using ((select auth.uid()) = id);

create policy "profiles: admins read every row"
  on public.profiles for select
  to authenticated
  using ((select private.is_admin()));

create policy "profiles: users update their own row"
  on public.profiles for update
  to authenticated
  using ((select auth.uid()) = id)
  with check ((select auth.uid()) = id);

-- ---------------------------------------------------------------------------
-- updated_at
-- ---------------------------------------------------------------------------
create function private.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create trigger profiles_set_updated_at
  before update on public.profiles
  for each row execute function private.set_updated_at();

-- ---------------------------------------------------------------------------
-- Sign-up trigger: every new auth user gets a profile with role 'attendee'.
-- raw_user_meta_data is supplied by the client at sign-up (and by Google), so we
-- copy only display fields from it. The role column is never read from it.
-- ---------------------------------------------------------------------------
create function private.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  meta jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
  photo text := coalesce(meta ->> 'avatar_url', meta ->> 'picture');
begin
  insert into public.profiles (id, full_name, avatar_url)
  values (
    new.id,
    nullif(left(btrim(coalesce(meta ->> 'full_name', meta ->> 'name', '')), 80), ''),
    case when photo ~ '^https?://' then photo end
  );
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function private.handle_new_user();

-- ---------------------------------------------------------------------------
-- audit_log: written only by triggers and functions, readable only by admins.
-- ---------------------------------------------------------------------------
create table public.audit_log (
  id          bigint generated always as identity primary key,
  actor_id    uuid references auth.users (id) on delete set null,
  action      text not null,
  entity      text not null,
  entity_id   uuid,
  details     jsonb not null default '{}'::jsonb,
  created_at  timestamptz not null default now()
);

create index audit_log_entity_idx on public.audit_log (entity, entity_id);

alter table public.audit_log enable row level security;

revoke all on table public.audit_log from anon, authenticated;
grant select on table public.audit_log to authenticated;
grant all on table public.audit_log to service_role;

create policy "audit_log: admins read"
  on public.audit_log for select
  to authenticated
  using ((select private.is_admin()));

-- Every role change is recorded, whoever made it (an approval function, the SQL editor, a seed script).
create function private.log_role_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.audit_log (actor_id, action, entity, entity_id, details)
  values (
    (select auth.uid()),
    'profile.role_changed',
    'profiles',
    new.id,
    jsonb_build_object('from', old.role, 'to', new.role)
  );
  return new;
end;
$$;

create trigger profiles_log_role_change
  after update of role on public.profiles
  for each row
  when (old.role is distinct from new.role)
  execute function private.log_role_change();
