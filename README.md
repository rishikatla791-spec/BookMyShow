# SeatSync

Event ticketing for college fests, workshops and meetups: a small BookMyShow. Organizers publish events with a
seat map, attendees hold seats and pay, and a QR ticket gets them in at the door. Everything server-side is
Supabase: Postgres (RLS, functions, triggers, pg_cron), Auth, Storage, Realtime and Edge Functions.

**Live:** https://bookmyshow-chi-umber.vercel.app

Stack: React 19 + TypeScript (Vite), Tailwind v4, supabase-js v2, Supabase CLI, Edge Functions on
`@supabase/server`, Razorpay (test mode), Resend, Vitest (integration tests against the local stack).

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
- [x] **9. Reminders, reviews, deploy**: hourly `pg_cron` -> `pg_net` -> `send-reminders` (each booking reminded
      once, 22-24 h before), reviews only from attendees whose ticket was scanned (RLS), admin platform totals,
      everything deployed (migrations, 7 Edge Functions, Vercel)

## Architecture

```mermaid
flowchart LR
  subgraph Browser["React app (Vercel)"]
    UI[Pages + seat map]
  end
  subgraph Supabase
    Auth[Auth: email + Google]
    PG[(Postgres: RLS, RPCs, triggers)]
    RT[Realtime: seat changes + presence]
    ST[Storage: banners public, tickets private]
    subgraph Fn["Edge Functions"]
      CO[create-order]
      CP[confirm-payment]
      WH[payment-webhook]
      EM[send-ticket-email]
      RM[send-reminders]
      NC[notify-cancellation]
    end
    CRON[pg_cron] -->|every minute| PG
    CRON -->|hourly| NET[pg_net]
    PG -->|booking confirmed / event cancelled| NET
    NET -->|x-internal-secret from Vault| EM & RM & NC
  end
  RZ[Razorpay]
  RS[Resend]
  UI -->|publishable key + user JWT| Auth & PG & ST
  RT -->|postgres_changes, presence| UI
  UI -->|event_id only| CO --> RZ
  UI -->|checkout signature| CP
  RZ -->|HMAC-signed webhook| WH
  CO & CP & WH -->|confirm_booking, QR PNGs| PG & ST
  EM & RM & NC --> RS
```

The rule that holds it together: the browser only ever asks. Prices, seat ownership, roles and check-ins are
decided in Postgres (grants + RLS + security definer functions); Edge Functions add what Postgres cannot do alone
(talk to Razorpay and Resend, verify signatures, draw QR codes).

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

Edge Functions and their secrets:

```bash
npx supabase functions deploy           # all functions; verify_jwt is off, each checks auth itself
npx supabase secrets set RAZORPAY_KEY_ID=rzp_test_... RAZORPAY_KEY_SECRET=... RAZORPAY_WEBHOOK_SECRET=...
npx supabase secrets set RESEND_API_KEY=re_... "MAIL_FROM=SeatSync <onboarding@resend.dev>"
```

| Function | Auth | Called by |
| --- | --- | --- |
| `create-order` | signed-in user | the Pay button (sends only `event_id`) |
| `confirm-payment` | signed-in user | the browser after Razorpay Checkout succeeds |
| `payment-webhook` | none, HMAC signature | Razorpay (`payment.captured`, `order.paid`) |
| `demo-payment` | signed-in user | the built-in test checkout (only while Razorpay is not configured) |
| `send-ticket-email` | internal secret | Postgres trigger via `pg_net` when a booking is confirmed |
| `send-reminders` | internal secret | `pg_cron` every hour via `pg_net` |
| `notify-cancellation` | internal secret | `cancel_event()` via `pg_net` |

**Test payments without Razorpay.** While `RAZORPAY_KEY_ID`/`RAZORPAY_KEY_SECRET` are not set and the
`DEMO_PAYMENTS` secret is `on`, the Pay button opens a built-in "Test payment" card sheet instead of Razorpay.
`4111 1111 1111 1111` succeeds, `4000 0000 0000 0002` declines, any future expiry, any 3-digit CVV. The amount still
comes from `create_pending_booking()`, the order is created on the server, and `demo-payment` (signed-in owner only)
settles it through the same idempotent `confirm_booking()`. Bookings record `payment_provider = 'demo'`. As soon as
Razorpay keys exist, real Razorpay test checkout takes over and `demo-payment` refuses every call.

Razorpay webhook (Dashboard -> Account & Settings -> Webhooks, test mode): URL
`https://crnwaudoegozqneiylsf.supabase.co/functions/v1/payment-webhook`, events `payment.captured` and `order.paid`,
secret = `RAZORPAY_WEBHOOK_SECRET`. Test card: 4111 1111 1111 1111, any future expiry, any CVV.

Once per environment, Postgres needs to know where the functions are (Vault, not migrations):
`functions_url` and `internal_function_secret` (the same value as the `INTERNAL_FUNCTION_SECRET` function
secret). The local values are in `supabase/seed.sql`.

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

**4. What happens to tickets and bookings when an organizer cancels an event?**
Nothing is deleted. `cancel_event()` sets the event to `cancelled`, moves paid bookings to `refund_pending` and
free ones to `cancelled`, releases open holds and pending bookings, and leaves every ticket in place so holders keep
a record and refunds can be traced to payments. Cancelled tickets can no longer be checked in. Foreign keys from
bookings and tickets to events are `on delete restrict`, so an accidental hard delete fails instead of cascading
away payment history. Holders are emailed by `notify-cancellation` (via `pg_net`).

## Security checklist

Already in place: RLS on every table, column grants (role lock, hidden `held_by`), helpers in a non-exposed
`private` schema, security definer RPCs that authorize the caller and pin `search_path`, owner-folder storage
policies, a private QR bucket with signed URLs, HMAC-verified webhooks, Vault-held internal secret, only the
publishable key in the frontend. `npx supabase db advisors --linked --type security` reports no errors; its
`*_security_definer_function_executable` warnings are the intentional RPCs above (each is covered by tests).

**CAPTCHA (Cloudflare Turnstile) on email sign-up and sign-in.** The forms already send a token when a site key
is configured. Turning it on, in this order:
1. Cloudflare dashboard -> Turnstile -> Add widget, hostnames `bookmyshow-chi-umber.vercel.app` (and `localhost`).
2. Put the **site key** (public) in `.env.production` as `VITE_TURNSTILE_SITE_KEY` and deploy.
3. Supabase -> Authentication -> Attack Protection -> enable CAPTCHA -> Turnstile -> paste the **secret key**.

Doing step 3 before step 2 would lock out email sign-ins (Google sign-in is not affected). Locally, Cloudflare's
test keys (`1x00000000000000000000AA` / `1x0000000000000000000000000000000AA`) let you try it end to end.

Before real users: enable MFA on the Supabase account, Resend as SMTP + "Confirm email" back on, remove
`DEMO_PAYMENTS`, and a plan with backups.

## The hard problems, and where they are solved

| Problem | Where | Proof |
| --- | --- | --- |
| Two people, one seat | `hold_seats()`: `FOR UPDATE` in id order, check, then write; raise = nothing changes | `tests/m4-holds.test.ts`: 2-way race, 50-way stampede, opposite-order overlap (no deadlock) |
| Never trust the price | `create_pending_booking()` sums tier prices of the caller's held seats | `tests/m6-payments.test.ts`: client "amount: 1" ignored |
| Trusting the webhook | `payment-webhook` HMAC-SHA256 over the raw body, constant-time compare | forged, missing and tampered signatures -> 401 |
| The same webhook twice | `confirm_booking()` locks the booking, `unique(seat_id)` on tickets | webhook x3 -> same tickets |
| Holds that never get paid | `pg_cron` every minute; Realtime shows the seat come back | cron job test + verified freeing an abandoned hold |
| A ticket used once, by the right person | `check_in()`: organizer check, then one atomic conditional UPDATE | `tests/m8-check-in.test.ts`: 8 concurrent scans admit once |
| Private QR images | `tickets/<user_id>/<ticket_id>.png`, owner-only storage policy, signed URLs | `tests/m7-tickets.test.ts`: user A cannot sign, download, list or fetch B's QR |
