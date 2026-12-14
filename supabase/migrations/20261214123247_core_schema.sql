-- DineSpot core schema.
--
-- Conventions
--   * Every monetary column is an integer number of euro cents (10000 = EUR 100.00).
--   * Every table in `public` has Row-Level Security enabled. Policies and grants live in the
--     security migration; state transitions go through the functions in the functions migration.
--   * `private` holds helpers that must never be reachable through the Data API.

create extension if not exists btree_gist with schema extensions;

create schema if not exists private;

create type public.user_role as enum ('customer', 'merchant', 'super_admin');
create type public.reservation_status as enum ('confirmed', 'seated', 'completed', 'no_show', 'cancelled');
create type public.payment_method as enum ('in_app', 'tap_to_pay', 'cash');
create type public.transaction_status as enum ('requested', 'processing', 'paid', 'failed', 'cancelled');
create type public.table_shape as enum ('round', 'square', 'rectangle');
create type public.table_zone as enum ('indoor', 'outdoor');
create type public.commission_entry_type as enum (
  'cash_commission_accrued',
  'netted_from_digital_payment',
  'monthly_billing_collected'
);
create type public.commission_invoice_status as enum ('processing', 'paid', 'failed');

-- ---------------------------------------------------------------------------------------------
-- users: one row per auth.users row, created by a trigger on sign-up.
-- ---------------------------------------------------------------------------------------------
create table public.users (
  id uuid primary key references auth.users (id) on delete cascade,
  name text not null default '',
  phone text,
  email text not null,
  role public.user_role not null default 'customer',
  no_show_count integer not null default 0 check (no_show_count >= 0),
  created_at timestamptz not null default now()
);
alter table public.users enable row level security;

-- Stripe Customer used for a diner's saved cards. Kept out of `users` so it is never readable
-- through the Data API.
create table public.customer_payment_profiles (
  user_id uuid primary key references public.users (id) on delete cascade,
  stripe_customer_id text not null unique,
  created_at timestamptz not null default now()
);
alter table public.customer_payment_profiles enable row level security;

-- ---------------------------------------------------------------------------------------------
-- platform_settings: single-row configuration used by the fee engine.
-- ---------------------------------------------------------------------------------------------
create table public.platform_settings (
  id boolean primary key default true check (id),
  default_commission_bps integer not null default 200 check (default_commission_bps between 0 and 10000),
  -- Optional estimate of the card processing fee, added to application_fee_amount so that the
  -- venue rather than the platform bears it. Zero keeps application_fee_amount at exactly
  -- commission + netted cash commission.
  processing_fee_bps integer not null default 0 check (processing_fee_bps between 0 and 1000),
  processing_fee_fixed integer not null default 0 check (processing_fee_fixed between 0 and 500),
  no_show_grace_minutes integer not null default 15 check (no_show_grace_minutes between 0 and 240),
  anomaly_no_show_rate numeric(4, 3) not null default 0.250 check (anomaly_no_show_rate between 0 and 1),
  anomaly_low_bill_ratio numeric(4, 3) not null default 0.400 check (anomaly_low_bill_ratio between 0 and 1),
  anomaly_min_bookings integer not null default 8 check (anomaly_min_bookings >= 1),
  updated_at timestamptz not null default now()
);
alter table public.platform_settings enable row level security;
insert into public.platform_settings (id) values (true);

-- ---------------------------------------------------------------------------------------------
-- venues
-- ---------------------------------------------------------------------------------------------
create table public.venues (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.users (id) on delete restrict,
  name text not null check (char_length(name) between 2 and 120),
  description text not null default '',
  category text not null,
  address text not null,
  city text not null,
  country text not null default 'CY' check (country ~ '^[A-Z]{2}$'),
  timezone text not null default 'Europe/Nicosia',
  cover_image_url text,
  opens_at time not null default '12:00',
  closes_at time not null default '23:00',
  reservation_duration_minutes integer not null default 120
    check (reservation_duration_minutes between 30 and 480),
  is_active boolean not null default true,
  commission_bps integer not null default 200 check (commission_bps between 0 and 10000),
  stripe_account_id text unique,
  stripe_onboarding_complete boolean not null default false,
  unpaid_cash_commission integer not null default 0 check (unpaid_cash_commission >= 0),
  created_at timestamptz not null default now()
);
alter table public.venues enable row level security;
create index venues_owner_id_idx on public.venues (owner_id);
create index venues_city_category_idx on public.venues (city, category) where is_active;

comment on column public.venues.unpaid_cash_commission is
  'Commission (cents) owed by the venue for bookings settled in cash. Netted against the next digital payment or billed monthly.';

-- Stripe objects the platform holds for a venue besides its connected account: the Customer and
-- saved payment method used by the monthly commission fallback, and its Terminal location.
create table public.venue_payment_settings (
  venue_id uuid primary key references public.venues (id) on delete cascade,
  stripe_customer_id text unique,
  billing_payment_method_id text,
  billing_payment_method_type text check (billing_payment_method_type in ('sepa_debit', 'card')),
  billing_payment_method_label text,
  stripe_terminal_location_id text,
  updated_at timestamptz not null default now()
);
alter table public.venue_payment_settings enable row level security;

create table public.venue_terminal_readers (
  id uuid primary key default gen_random_uuid(),
  venue_id uuid not null references public.venues (id) on delete cascade,
  stripe_reader_id text not null unique,
  label text not null,
  is_simulated boolean not null default false,
  created_at timestamptz not null default now()
);
alter table public.venue_terminal_readers enable row level security;
create index venue_terminal_readers_venue_id_idx on public.venue_terminal_readers (venue_id);

-- ---------------------------------------------------------------------------------------------
-- floor_tables: the venue's floor plan. Coordinates are the table centre on a 1000 x 700 canvas.
-- ---------------------------------------------------------------------------------------------
create table public.floor_tables (
  id uuid primary key default gen_random_uuid(),
  venue_id uuid not null references public.venues (id) on delete cascade,
  table_number text not null check (char_length(table_number) between 1 and 8),
  capacity integer not null check (capacity between 1 and 30),
  pos_x integer not null check (pos_x between 0 and 1000),
  pos_y integer not null check (pos_y between 0 and 700),
  width integer not null default 90 check (width between 40 and 400),
  height integer not null default 90 check (height between 40 and 400),
  rotation integer not null default 0 check (rotation between 0 and 359),
  shape public.table_shape not null default 'square',
  zone public.table_zone not null default 'indoor',
  -- Tables with reservation history are retired instead of deleted.
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);
alter table public.floor_tables enable row level security;
create unique index floor_tables_venue_number_key on public.floor_tables (venue_id, table_number) where is_active;
create index floor_tables_venue_id_idx on public.floor_tables (venue_id);

-- ---------------------------------------------------------------------------------------------
-- reservations
-- ---------------------------------------------------------------------------------------------
create table public.reservations (
  id uuid primary key default gen_random_uuid(),
  venue_id uuid not null references public.venues (id) on delete restrict,
  table_id uuid not null references public.floor_tables (id) on delete restrict,
  customer_id uuid references public.users (id) on delete set null,
  guest_name text,
  reservation_time timestamptz not null,
  end_time timestamptz not null,
  party_size integer not null check (party_size between 1 and 30),
  status public.reservation_status not null default 'confirmed',
  is_walk_in boolean not null default false,
  -- null until the customer answers the post-visit prompt.
  customer_verified_visit boolean,
  feedback_rating smallint check (feedback_rating between 1 and 5),
  feedback_comment text,
  customer_responded_at timestamptz,
  notes text,
  seated_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  constraint reservations_time_order check (end_time > reservation_time),
  -- A table can hold only one live booking at a time. This is the backstop behind book_table().
  constraint reservations_no_double_booking exclude using gist (
    table_id with =,
    tstzrange(reservation_time, end_time) with &&
  ) where (status in ('confirmed', 'seated'))
);
alter table public.reservations enable row level security;
create index reservations_venue_time_idx on public.reservations (venue_id, reservation_time);
create index reservations_customer_idx on public.reservations (customer_id, reservation_time desc);
create index reservations_table_idx on public.reservations (table_id);

-- ---------------------------------------------------------------------------------------------
-- transactions: one bill per reservation.
-- ---------------------------------------------------------------------------------------------
create table public.transactions (
  id uuid primary key default gen_random_uuid(),
  reservation_id uuid not null references public.reservations (id) on delete restrict,
  venue_id uuid not null references public.venues (id) on delete restrict,
  bill_amount integer not null check (bill_amount > 0),
  -- Platform commission on this bill. Zero for walk-ins.
  platform_fee_2_percent integer not null check (platform_fee_2_percent >= 0),
  -- Unpaid cash commission collected on top of the commission in this payment.
  netted_cash_fee integer not null default 0 check (netted_cash_fee >= 0),
  processing_fee_passthrough integer not null default 0 check (processing_fee_passthrough >= 0),
  payment_method public.payment_method not null,
  stripe_payment_intent_id text unique,
  status public.transaction_status not null,
  terminal_reader_id text,
  failure_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  paid_at timestamptz,
  constraint transactions_fee_within_bill
    check (platform_fee_2_percent + netted_cash_fee + processing_fee_passthrough <= bill_amount),
  constraint transactions_cash_has_no_netting
    check (payment_method <> 'cash' or (netted_cash_fee = 0 and processing_fee_passthrough = 0))
);
alter table public.transactions enable row level security;
create unique index transactions_one_live_per_reservation
  on public.transactions (reservation_id) where status in ('requested', 'processing', 'paid');
create index transactions_venue_created_idx on public.transactions (venue_id, created_at desc);
create index transactions_reservation_idx on public.transactions (reservation_id);

comment on column public.transactions.bill_amount is 'Final bill in euro cents.';
comment on column public.transactions.platform_fee_2_percent is 'Platform commission in euro cents (2% of bill_amount for app bookings, 0 for walk-ins).';

-- ---------------------------------------------------------------------------------------------
-- Monthly fallback billing for cash commission that was never netted.
-- ---------------------------------------------------------------------------------------------
create table public.commission_invoices (
  id uuid primary key default gen_random_uuid(),
  venue_id uuid not null references public.venues (id) on delete restrict,
  period_start date not null,
  period_end date not null,
  amount integer not null check (amount > 0),
  status public.commission_invoice_status not null default 'processing',
  stripe_payment_intent_id text unique,
  failure_reason text,
  created_at timestamptz not null default now(),
  settled_at timestamptz,
  check (period_end >= period_start)
);
alter table public.commission_invoices enable row level security;
create index commission_invoices_venue_idx on public.commission_invoices (venue_id, created_at desc);
create unique index commission_invoices_one_processing_per_venue
  on public.commission_invoices (venue_id) where status = 'processing';

-- Append-only audit trail of every change to venues.unpaid_cash_commission.
create table public.commission_ledger (
  id bigint generated always as identity primary key,
  venue_id uuid not null references public.venues (id) on delete restrict,
  transaction_id uuid references public.transactions (id) on delete restrict,
  invoice_id uuid references public.commission_invoices (id) on delete restrict,
  entry_type public.commission_entry_type not null,
  -- Positive when the venue owes more, negative when a balance was collected.
  amount integer not null check (amount <> 0),
  balance_after integer not null check (balance_after >= 0),
  created_at timestamptz not null default now()
);
alter table public.commission_ledger enable row level security;
create index commission_ledger_venue_idx on public.commission_ledger (venue_id, created_at desc);
create index commission_ledger_transaction_idx on public.commission_ledger (transaction_id);
create index commission_ledger_invoice_idx on public.commission_ledger (invoice_id);

-- Stripe webhook de-duplication.
create table public.stripe_events (
  id text primary key,
  type text not null,
  received_at timestamptz not null default now()
);
alter table public.stripe_events enable row level security;
