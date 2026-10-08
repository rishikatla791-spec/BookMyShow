-- M7: QR ticket images in a private bucket, and a confirmation email when a booking is confirmed.
--
-- Hard problem 6 (second half): QR images live at tickets/<user_id>/<ticket_id>.png in a PRIVATE
-- bucket. The only read policy is "the first folder is your own user id", and only the service
-- role writes. The app shows them through short-lived signed URLs, so user A cannot open user
-- B's QR image even knowing its exact path.
--
-- Email: when bookings.status becomes 'confirmed', a trigger asks pg_net to POST to the
-- send-ticket-email Edge Function. pg_net is asynchronous: it queues the request and returns
-- immediately, so a slow mail provider never holds up the payment transaction. The function URL
-- and a shared secret come from Supabase Vault (set once per environment), never from this file.

create extension if not exists pg_net with schema extensions;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('tickets', 'tickets', false, 512 * 1024, array['image/png'])
on conflict (id) do nothing;

create policy "tickets bucket: owners read their own QR images"
  on storage.objects for select
  to authenticated
  using (bucket_id = 'tickets' and (storage.foldername(name))[1] = (select auth.uid())::text);
-- No insert/update/delete policies: only the service role (Edge Functions) writes QR images.

alter table public.bookings add column email_sent_at timestamptz;

-- ---------------------------------------------------------------------------
-- Calling Edge Functions from Postgres. Reads two Vault secrets:
--   functions_url             e.g. https://<ref>.supabase.co/functions/v1
--   internal_function_secret  shared with the functions as INTERNAL_FUNCTION_SECRET
-- Without them (a fresh local database), calls are skipped instead of failing the transaction.
-- ---------------------------------------------------------------------------
create function private.call_edge_function(p_name text, p_body jsonb)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  base text;
  secret text;
begin
  select decrypted_secret into base from vault.decrypted_secrets where name = 'functions_url';
  select decrypted_secret into secret from vault.decrypted_secrets where name = 'internal_function_secret';
  if base is null or secret is null then
    raise log 'call_edge_function(%): functions_url / internal_function_secret not set in Vault; skipped', p_name;
    return null;
  end if;
  return net.http_post(
    url := rtrim(base, '/') || '/' || p_name,
    body := p_body,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-internal-secret', secret),
    timeout_milliseconds := 10000
  );
end;
$$;

revoke all on function private.call_edge_function(text, jsonb) from public, anon, authenticated;

create function private.on_booking_confirmed()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.call_edge_function('send-ticket-email', jsonb_build_object('booking_id', new.id));
  return new;
end;
$$;

create trigger bookings_email_on_confirm
  after update of status on public.bookings
  for each row
  when (new.status = 'confirmed' and old.status is distinct from 'confirmed')
  execute function private.on_booking_confirmed();
