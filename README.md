# DineSpot

Table reservations with interactive floor plans, a real-time merchant app and a 2% commission
split-payment engine on Stripe Connect.

- **Guests** use the phone app. They browse venues, pick a table on the live floor plan and book
  for free with a name and a phone number. An account is optional: it saves the booking, receives
  the bill and pays it. When the waiter sends the bill it appears on the guest's phone, and they pay with
  Apple Pay, Google Pay or a saved card. The day after a visit they are asked "How was your visit?",
  which also verifies that they attended.
- **Restaurants** use the website, not the phone app. Each venue has its own login code. That code
  opens only that restaurant's dashboard: floor plan, live tables, and its reservations.
- **You** open the control panel from the restaurant login page. It lists every venue, the code you
  give that restaurant, and that restaurant's reservations. You can suspend a venue or replace its
  code. GMV, commission and anomaly flags are on the same page.

## Stack

| Layer | Choice |
|---|---|
| App | Next.js 16 (App Router, Cache Components), React 19, TypeScript |
| Styling | Tailwind CSS 4 |
| Data | Supabase: Postgres, Auth, Row-Level Security, Realtime broadcast |
| Payments | Stripe Connect Express accounts, destination charges, Terminal, SEPA Direct Debit |
| Tests | Vitest (unit, database, Stripe request shapes, HTTP) |

## Run it locally

You need Node 22+ and Docker.

```bash
npm install
npm run db:start          # local Supabase stack; applies supabase/migrations
cp .env.example .env.local
npx supabase status       # copy the publishable and secret keys into .env.local
npm run seed              # 7 demo venues with 60 days of history
npm run dev               # http://localhost:3000
```

For a local demo without a Stripe account, set these in `.env.local`:

```bash
PAYMENTS_SIMULATION=true
NEXT_PUBLIC_SHOW_DEMO_ACCOUNTS=true
```

Set `DEMO_PASSWORD` in `.env.local` before seeding. That password is not part of the app. Demo accounts:

| Role | Email | Lands on |
|---|---|---|
| Guest | `maria@demo.dinespot.app` | `/` |
| Venue owner (Clasico All Day Bar) | `owner@demo.dinespot.app` | `/merchant` |
| Control panel | the owner's own account | `/admin` |

To see the bill arrive in real time, open the venue owner on a tablet-sized window and Maria on
a phone-sized one: Maria has a table at Clasico All Day Bar, the owner closes it with "Send bill to guest".

`npm run seed` can be repeated; it replaces the demo data only. `npm run db:reset` wipes the
local database and reapplies the migrations.

Sign-up creates guests and venue owners only. A platform owner is promoted by hand:

```sql
update public.users set role = 'super_admin' where email = 'you@example.com';
```

## Phone app

Guests use the phone app in `mobile/` (Expo). Browsing does not require an account. A table is booked with a name and a phone number. Signing in saves the booking, receives the bill and shows your reservations.

Restaurants do not use that app. They open the website and enter the code for their venue. The platform owner sees every code on `/admin` and can replace one. A code only opens that restaurant. Install [Expo Go](https://expo.dev/go) on the phone, then from this folder:

```bash
cd mobile
# Point these at your Supabase project and the running Next.js server.
export EXPO_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321
export EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY=your-publishable-key
export EXPO_PUBLIC_API_URL=http://127.0.0.1:3000
npx expo start
```

Install Expo Go from the App Store or Play Store and scan the code it prints. On a phone that is not on the same machine, those addresses have to be reachable from the phone (a tunnel, or a hosted Supabase project). The app signs in with the same accounts as the website. Paying a bill from the phone calls the website's payment API with the signed-in session.

## Where things live

```
src/app/(customer)        guest app: discovery, venue + floor plan, reservations, bill
src/app/merchant          venue app: live floor, floor plan builder, reservations,
                          financials, settings, onboarding
src/app/admin             platform owner dashboard
src/app/api               checkout, payments, Stripe Connect, Terminal, webhook, cron
src/components/floor      the SVG floor canvas and table shapes shared by all three apps
src/lib/fees.ts           commission, netting and application fee maths (integer cents)
src/lib/payments          Stripe and simulated payment providers
src/lib/floor-geometry.ts overlap detection and free-space placement for the builder
supabase/migrations       schema, RPC functions, RLS policies, realtime triggers
scripts/seed.ts           demo data
tests                     unit, db, stripe and api suites
```

## Data model

The five tables from the specification, with money in integer euro cents:

- `users`: `id`, `name`, `email`, `phone`, `role` (`customer`, `merchant`, `super_admin`),
  `no_show_count`
- `venues`: `id`, `owner_id`, `name`, `category`, `location`, `stripe_account_id`,
  `stripe_onboarding_complete`, `unpaid_cash_commission`, plus address, opening hours and
  listing fields
- `floor_tables`: `id`, `venue_id`, `table_number`, `capacity`, `pos_x`, `pos_y`, `shape`,
  `zone`, plus size and rotation
- `reservations`: `id`, `venue_id`, `table_id`, `customer_id`, `reservation_time`, `status`
  (`confirmed`, `seated`, `completed`, `no_show`, and `cancelled`), `is_walk_in`,
  `customer_verified_visit`
- `transactions`: `id`, `reservation_id`, `venue_id`, `bill_amount`, `platform_fee_2_percent`,
  `netted_cash_fee`, `payment_method` (`app_pay`, `terminal`, `cash`), `stripe_payment_intent_id`,
  `status`

Supporting tables: `commission_ledger` (every change to a venue's owed commission, with the
balance after it), `commission_invoices` (month-end collections), `venue_payment_settings`,
`venue_terminal_readers`, `customer_payment_profiles`, `platform_settings`, `stripe_events`
(webhook idempotency).

### Security

- Every table has Row-Level Security. Guests see their own reservations and bills, venue owners
  see their own venue, the platform owner sees everything.
- Payment and Stripe columns on `venues` are not writable by venue owners (column-level grants).
- Reservation state changes go through functions that authorise the caller themselves:
  `book_table`, `cancel_reservation`, `seat_reservation`, `mark_no_show`, `create_walk_in`,
  `checkout_cash`, `submit_visit_feedback`.
- Functions tied to a Stripe charge (`create_payment_request`, `finalize_payment`,
  `fail_payment`, `cancel_payment_request`, `create_commission_invoice`,
  `settle_commission_invoice`) are callable by the service role only, from the API routes.
- Realtime uses private broadcast channels (`venue:<id>`, `venue-staff:<id>`, `user:<id>`) with
  RLS on `realtime.messages`.
- Double bookings are prevented in the database with an exclusion constraint on table and time.

## Payments

### How a bill is split

Digital payments (options A and B) create a PaymentIntent as a **destination charge**:

```
amount                  = bill_amount
application_fee_amount  = 2% of bill_amount + unpaid cash commission (netting)
transfer_data.destination = the venue's Express account
```

The netted amount is capped so the fee never exceeds the bill; anything left stays on the ledger
for the next payment. Walk-ins carry 0% commission, but still net outstanding cash commission.

Cash (option C) records the bill, adds 2% to `venues.unpaid_cash_commission` and writes a ledger
entry. The balance is taken from the venue's next digital payment. Whatever is still owed on the
1st of the month is collected from the venue's SEPA Direct Debit mandate or saved card by
`/api/cron/monthly-commission-billing` (scheduled in `vercel.json`).

Venue onboarding creates an Express account with a daily payout schedule and sends the owner
through Stripe's hosted onboarding, where they add their IBAN.

### The three closing options

| Option | What happens |
|---|---|
| A. Send bill to guest | The bill is pushed to the guest's phone over Realtime. They pay with Apple Pay, Google Pay or a saved card through Stripe's Payment Element. |
| B. Card reader | The PaymentIntent is sent to one of the venue's Stripe Terminal readers (server-driven integration). |
| C. Cash / external POS | Marked paid, 2% added to the owed commission ledger. |

A table is freed only when its bill is settled. Settlement is driven by the Stripe webhook, so a
closed browser tab cannot lose a payment.

### Payment modes

| Mode | When | Behaviour |
|---|---|---|
| `stripe` | `STRIPE_SECRET_KEY` is set | Real Stripe Connect, test or live keys |
| `simulated` | `PAYMENTS_SIMULATION=true` and no Stripe key | Charges, onboarding and readers are faked locally. The split, netting and ledger logic is the real code. |
| `disabled` | neither | Cash checkout only |

### Connecting Stripe

1. Enable Connect on your Stripe account, then set `STRIPE_SECRET_KEY` and
   `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY`.
2. Add a webhook endpoint at `https://<your-domain>/api/stripe/webhook` for
   `payment_intent.succeeded`, `payment_intent.processing`, `payment_intent.payment_failed`,
   `payment_intent.canceled` and `checkout.session.completed`. Put its signing secret in
   `STRIPE_WEBHOOK_SECRET`.
3. Add a second endpoint on the same URL for **events on connected accounts** with
   `account.updated`. Put its signing secret in `STRIPE_CONNECT_WEBHOOK_SECRET`.
4. Set `CRON_SECRET`; the month-end job rejects requests without it.
5. Register your domain for Apple Pay in the Stripe dashboard.

Locally, `stripe listen --forward-to localhost:3000/api/stripe/webhook` prints a signing secret
you can use for both variables.

## Tests

```bash
npm run lint
npm run typecheck
npm test              # everything below
npm run test:unit     # fees, money, time, floor geometry, board state
npm run test:db       # booking rules, RLS, payments, ledger, realtime (needs local Supabase)
npm run test:stripe   # request shapes against stripe-mock
npm run test:api      # HTTP routes against the running dev server, and signed webhooks
```

The database, Stripe and HTTP suites skip themselves with a warning when their service is not
reachable. For the Stripe suite start stripe-mock first:

```bash
docker run -d --name stripe-mock -p 12111:12111 stripe/stripe-mock
```

The HTTP suite expects `npm run dev` to be running with `PAYMENTS_SIMULATION=true`.

## Things to know before going live

- **Who pays Stripe's processing fee.** With destination charges Stripe takes its card
  processing fee from the platform's side of the charge, not the venue's. The specification asks
  for the venue to bear it. `platform_settings.processing_fee_bps` and `processing_fee_fixed`
  add an estimate of that fee to `application_fee_amount` so the venue covers it. Both default
  to 0, which keeps the application fee at exactly 2% plus netted cash commission. The platform
  owner can change them on `/admin`.
- **Tap to Pay.** Option B drives Stripe Terminal readers from the server, which works in a web
  app. Tap to Pay on the tablet's own NFC chip needs Stripe's native iOS or Android SDK.
- **Feedback prompt.** The next-day "How was your visit?" prompt appears in the app. No email or
  push notification is sent.
- **Live Stripe has not been exercised.** The Stripe code paths are tested against stripe-mock
  (request validation) and with signed webhook events. Run through the flows with Stripe test
  keys before taking real payments.
- One currency (EUR). The merchant app manages one venue per owner account.
