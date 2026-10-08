# SeatSync

Event ticketing for college fests, workshops and meetups: a small BookMyShow. Organizers publish events with a
seat map, attendees hold seats and pay, and a QR ticket gets them in at the door. Everything server-side is
Supabase: Postgres (RLS, functions, triggers, pg_cron), Auth, Storage, Realtime and Edge Functions.

**Live:** https://bookmyshow-chi-umber.vercel.app

Stack: React 19 + TypeScript (Vite), Tailwind v4, supabase-js v2, Supabase CLI, Vitest. Razorpay (test mode) and
Resend arrive in later milestones.

**Design:** neo-brutalist fest. Cream dot-grid paper, 2px ink outlines, hard offset shadows, candy tier colours,
Bricolage Grotesque + Plus Jakarta Sans + Space Mono. Interactions: buttons that land on their shadow, a sliding
nav pill, a sticker that unrolls into the phone menu, folder-tab frames, category stickers that jump into the
search bar, split-flap seat codes and a ticket mascot that watches your cursor (poke it). References: Dribbble
(Zoomies festival, Neobrutalist Event Booking App, Neubrutalism Google Jobs, B2B Dash) and Collect UI
(navigation, search, hover-state and text-effect collections).

## Milestones

- [x] **1. Setup and auth**: profiles trigger, email login (Google ready, needs OAuth keys), profile name + photo,
      role locked against self-promotion
- [x] **2. Organizers and events**: organizer requests + admin approval (RPCs), events with drafts/publish,
      full-text search, city/date/category filters, banner uploads, admin unpublish
- [x] **3. Seat maps and tiers**: price tiers (integer paise), `save_seat_map()` builds a whole map in one RPC
      (10 x 20 = 200 rows, one INSERT over `generate_series`), live preview builder, public seat map
- [x] **4. Holding seats**: `hold_seats()` locks rows `FOR UPDATE` in id order (race and deadlock safe, 50-way
      stampede test), 10-minute holds with a split-flap countdown, `pg_cron` frees expired holds every minute
- [x] **5. Live seat map**: Realtime Postgres Changes patch seats in place (another browser sees a hold in ~0.4 s;
      payloads never include `held_by`), Presence shows "N people viewing", reload on reconnect
- [x] **6. Payments**: `create-order` prices held seats in Postgres (browser sends only the event id), Razorpay
      Checkout, `confirm-payment` + `payment-webhook` (HMAC over the raw body) both call one idempotent
      `confirm_booking()`; duplicates impossible (`unique(seat_id)`), late payments become refunds, free events skip payment
- [x] **7. Tickets**: QR PNGs (one per seat, encoding a random code) in a private bucket at `<user_id>/<ticket_id>.png`,
      signed URLs, ticket download as a 1080x1350 image, confirmation email via a trigger + `pg_net` + Resend
- [x] **8. Door check-in and dashboard**: `check_in()` authorizes the organizer, then admits with one atomic
      `UPDATE ... WHERE checked_in_at IS NULL` (8 simultaneous scans admit once); camera scanner (BarcodeDetector / jsQR)
      with manual entry; live sales + check-in dashboard over Realtime; `cancel_event()` keeps records and emails holders
- [ ] 9. Reminders, reviews, deploy

## Run it locally

Needs Node 20+, Docker and the Supabase CLI (installed as a dev dependency).

```bash
npm install
npx supabase start          # Postgres, Auth, Storage, Studio in Docker; applies supabase/migrations
cp .env.example .env.local  # then paste the URL and publishable key from `npx supabase status`
npm run seed                # local test users (see scripts/seed.mjs)
npm run dev                 # http://localhost:5173
```

| Script | What it does |
| --- | --- |
| `npm test` | Integration tests in `tests/` against the local stack (milestone "done when" checks) |
| `npm run gen:types` | Regenerates `src/lib/database.types.ts` from the local schema |
| `npm run db:reset` | Rebuilds the local database from migrations + `supabase/seed.sql` |
| `npm run seed` | Creates local test users with the Auth admin API (refuses to run against a hosted project) |

Local test logins are defined in [`scripts/seed.mjs`](scripts/seed.mjs). Studio runs at http://127.0.0.1:54323
and caught emails at http://127.0.0.1:54324.

### Deploying

Schema changes are migration files only, never dashboard clicks:

```bash
npx supabase link --project-ref crnwaudoegozqneiylsf
npx supabase db push        # schema
npx supabase config diff    # preview hosted auth/API/storage settings
npx supabase config push    # apply them (asks before each service)
```

Hosted settings (Site URL, redirect URLs, email confirmation) live in `supabase/config.toml` under
`[remotes.production]`, next to the local values. Google sign-in is configured in the dashboard because its
secret belongs there; it is deliberately not declared in the file, so `config push` leaves it alone.

Vercel builds `main` on every push. The build reads `.env.production`, which holds the project URL and the
**publishable** key (public by design). The secret key lives only in Edge Function secrets and local scripts.

## Rules this codebase keeps

- Every schema change is a migration in `supabase/migrations`.
- Every table has RLS on, and every policy has a comment or a test explaining what it protects.
- The secret key exists only in Edge Functions and seed/test scripts (read from `supabase status`, never a file).
- Money and seat counts are never trusted from the browser.

## Design decisions

**1. How do you stop a user from running `update profiles set role = 'admin'` on their own row?**
Column-level privileges. `authenticated` gets `UPDATE (full_name, avatar_url)` on `profiles` and nothing else, so
any update touching `role` fails with `42501 permission denied` before RLS is even consulted. Role changes happen
only inside `security definer` functions (organizer approval, M2), which run as the table owner. I picked this over
a trigger because the rule is declarative: you can read it straight off the grants, and no code path can forget
it. A separate `user_roles` table would also work, but it adds a join to every role check for no extra safety.
The sign-up trigger copies only display fields from `raw_user_meta_data` (which the client controls) and never the
role. Every role change, by anyone, is written to `audit_log` by a trigger. Tests: `tests/m1-auth.test.ts`.

**2. Which tables need a `security definer` helper, and why does that avoid recursion?**
Any policy that has to look up the caller's role or relationship in a table that is itself protected by RLS.
`profiles` is the first: "admins read every row" needs to know whether the caller is an admin, which lives in
`profiles`. A policy that selects from its own table re-enters the same policy, and Postgres reports infinite
recursion. `private.is_admin()` is `security definer`, so it runs as its owner, which bypasses RLS, and the
inner lookup never re-enters the policy. Later: `private.is_event_organizer(event_id)` for `price_tiers`,
`seats`, `bookings` and `tickets`, whose policies need "does the caller organize this event?". The helpers live
in a `private` schema that the Data API does not expose, so nobody can call them as RPCs, and each one pins
`search_path = ''`.

**3. Who may read seats, and should they see `held_by`?**
Everyone may read the seats of events they can see: the seats policy is just
`exists (select 1 from events where id = event_id)`, and that subquery runs under the caller's own events
policies, so anon sees public events' seats and an organizer also sees their drafts'. `held_by` and `booking_id`
are hidden with column privileges rather than a view: `anon` and `authenticated` are granted SELECT on every
seat column except those two, so `select held_by` (or `select *`) fails with `42501`. I chose this over a
`security_invoker` view because Realtime's Postgres Changes apply the same column privileges to change payloads,
so the live seat map in M5 cannot leak holders either, with no second object to keep in sync. Your own holds come
from a `my_holds()` function instead.

**4. What happens to tickets and bookings when an organizer cancels an event?** *(decided now, built in M8/stretch)*
Nothing is deleted. The event gets `status = 'cancelled'`, its bookings move to `cancelled` (or `refund_pending`
once refunds exist), and tickets stay so holders keep a record and refunds can be traced to payments. Foreign keys
from bookings and tickets to events use `on delete restrict`, so an accidental hard delete fails instead of
cascading away payment history.
