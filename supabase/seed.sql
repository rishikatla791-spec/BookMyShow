-- Local seed data runs after migrations on `supabase db reset`.
-- Test users and sample events are created with the Auth admin API instead: `npm run seed`.

-- Where Postgres (pg_net) reaches Edge Functions on the local stack, and the shared secret the
-- functions expect (matches INTERNAL_FUNCTION_SECRET in supabase/functions/.env). Local only:
-- the hosted project gets its own values once, outside of migrations.
select vault.create_secret('http://kong:8000/functions/v1', 'functions_url');
select vault.create_secret('local-internal-secret', 'internal_function_secret');
