-- Business logic. Every state transition of a reservation or a bill happens in one of these
-- functions so the rules hold no matter which client calls them.
--
-- Functions callable by signed-in users are SECURITY DEFINER because they must read and write
-- rows the caller cannot touch directly (other guests' bookings, the commission ledger). Each one
-- authorises the caller itself with auth.uid() before doing anything, and pins search_path.
-- Functions that are coupled to Stripe take the acting user as a parameter and are executable by
-- service_role only; the API routes call them after verifying the session.

-- ---------------------------------------------------------------------------------------------
-- Private helpers
-- ---------------------------------------------------------------------------------------------
create function private.is_super_admin()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.users where id = (select auth.uid()) and role = 'super_admin'
  );
$$;

create function private.is_merchant()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.users where id = (select auth.uid()) and role = 'merchant'
  );
$$;

create function private.owns_venue(p_venue_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.venues where id = p_venue_id and owner_id = (select auth.uid())
  );
$$;

-- True when the signed-in user owns a venue at which p_user_id has a reservation.
create function private.is_guest_of_my_venue(p_user_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1
    from public.reservations r
    join public.venues v on v.id = r.venue_id
    where r.customer_id = p_user_id and v.owner_id = (select auth.uid())
  );
$$;

-- Commission in cents, rounded half up.
create function private.commission_for(p_bill_amount integer, p_bps integer)
returns integer
language sql immutable set search_path = ''
as $$
  select ((p_bill_amount::bigint * p_bps + 5000) / 10000)::integer;
$$;

-- Last seating is 30 minutes before closing. Handles venues that close after midnight.
create function private.is_within_hours(p_opens time, p_closes time, p_time time)
returns boolean
language sql immutable set search_path = ''
as $$
  select case
    when p_closes > p_opens then p_time >= p_opens and p_time <= p_closes - interval '30 minutes'
    else p_time >= p_opens or p_time <= p_closes - interval '30 minutes'
  end;
$$;

-- 'occupied' | 'reserved' | 'available' for a table over a time window.
create function private.table_status(p_table_id uuid, p_start timestamptz, p_end timestamptz)
returns text
language sql stable security definer set search_path = ''
as $$
  select case
    when exists (
      select 1 from public.reservations r
      where r.table_id = p_table_id
        and r.status = 'seated'
        and (
          tstzrange(r.reservation_time, r.end_time) && tstzrange(p_start, p_end)
          -- Guests who are still seated past their slot keep the table for the near future.
          or (r.end_time <= now() and p_start < now() + interval '30 minutes')
        )
    ) then 'occupied'
    when exists (
      select 1 from public.reservations r
      where r.table_id = p_table_id
        and r.status = 'confirmed'
        and tstzrange(r.reservation_time, r.end_time) && tstzrange(p_start, p_end)
    ) then 'reserved'
    else 'available'
  end;
$$;

-- Cash commission that is owed and not already earmarked by an open digital payment or an
-- in-flight monthly invoice. Callers must hold the venue row lock.
create function private.available_cash_commission(p_venue_id uuid)
returns integer
language sql stable security definer set search_path = ''
as $$
  select greatest(
    0,
    (select unpaid_cash_commission from public.venues where id = p_venue_id)
    - coalesce((
        select sum(netted_cash_fee) from public.transactions
        where venue_id = p_venue_id and status in ('requested', 'processing')
      ), 0)::integer
    - coalesce((
        select sum(amount) from public.commission_invoices
        where venue_id = p_venue_id and status = 'processing'
      ), 0)::integer
  );
$$;

create function private.record_commission_entry(
  p_venue_id uuid,
  p_entry_type public.commission_entry_type,
  p_delta integer,
  p_transaction_id uuid default null,
  p_invoice_id uuid default null
)
returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  v_before integer;
  v_after integer;
begin
  select unpaid_cash_commission into v_before from public.venues where id = p_venue_id for update;
  v_after := greatest(0, v_before + p_delta);
  if v_after = v_before then
    return v_after;
  end if;

  update public.venues set unpaid_cash_commission = v_after where id = p_venue_id;
  insert into public.commission_ledger (venue_id, transaction_id, invoice_id, entry_type, amount, balance_after)
  values (p_venue_id, p_transaction_id, p_invoice_id, p_entry_type, v_after - v_before, v_after);
  return v_after;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- Sign-up: mirror auth.users into public.users.
-- The requested role comes from user-editable sign-up metadata, so it may only choose between the
-- two self-service roles. super_admin is granted in SQL, never from metadata.
-- ---------------------------------------------------------------------------------------------
create function private.handle_new_user()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.users (id, email, name, phone, role)
  values (
    new.id,
    coalesce(new.email, ''),
    coalesce(nullif(trim(new.raw_user_meta_data ->> 'name'), ''), split_part(coalesce(new.email, ''), '@', 1)),
    nullif(trim(new.raw_user_meta_data ->> 'phone'), ''),
    case when new.raw_user_meta_data ->> 'role' = 'merchant'
      then 'merchant'::public.user_role
      else 'customer'::public.user_role
    end
  );
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function private.handle_new_user();

create function private.touch_updated_at()
returns trigger
language plpgsql set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create trigger transactions_touch_updated_at
  before update on public.transactions
  for each row execute function private.touch_updated_at();

-- ---------------------------------------------------------------------------------------------
-- Customer: discovery and availability
-- ---------------------------------------------------------------------------------------------
create function public.get_table_availability(p_venue_id uuid, p_date date, p_time time)
returns table (table_id uuid, status text)
language sql stable security definer set search_path = ''
as $$
  select
    t.id,
    private.table_status(
      t.id,
      (p_date + p_time) at time zone v.timezone,
      (p_date + p_time) at time zone v.timezone + make_interval(mins => v.reservation_duration_minutes)
    )
  from public.floor_tables t
  join public.venues v on v.id = t.venue_id
  where t.venue_id = p_venue_id and t.is_active and v.is_active;
$$;

create function public.search_venues(
  p_date date,
  p_time time,
  p_party_size integer default 2,
  p_city text default null,
  p_category text default null,
  p_query text default null
)
returns table (
  id uuid,
  name text,
  description text,
  category text,
  address text,
  city text,
  cover_image_url text,
  opens_at time,
  closes_at time,
  timezone text,
  accepts_in_app_payment boolean,
  total_tables integer,
  available_tables integer,
  is_open_at_time boolean
)
language sql stable security definer set search_path = ''
as $$
  select
    v.id, v.name, v.description, v.category, v.address, v.city, v.cover_image_url,
    v.opens_at, v.closes_at, v.timezone, v.stripe_onboarding_complete,
    count(t.id)::integer,
    count(t.id) filter (
      where t.capacity >= p_party_size
        and private.is_within_hours(v.opens_at, v.closes_at, p_time)
        and private.table_status(
          t.id,
          (p_date + p_time) at time zone v.timezone,
          (p_date + p_time) at time zone v.timezone + make_interval(mins => v.reservation_duration_minutes)
        ) = 'available'
    )::integer,
    private.is_within_hours(v.opens_at, v.closes_at, p_time)
  from public.venues v
  left join public.floor_tables t on t.venue_id = v.id and t.is_active
  where v.is_active
    and (p_city is null or v.city = p_city)
    and (p_category is null or v.category = p_category)
    and (
      p_query is null
      or v.name ilike '%' || p_query || '%'
      or v.category ilike '%' || p_query || '%'
      or v.city ilike '%' || p_query || '%'
    )
  group by v.id
  order by 13 desc, v.name;
$$;

-- ---------------------------------------------------------------------------------------------
-- Customer: booking
-- ---------------------------------------------------------------------------------------------
create function public.book_table(
  p_table_id uuid,
  p_date date,
  p_time time,
  p_party_size integer,
  p_notes text default null
)
returns public.reservations
language plpgsql security definer set search_path = ''
as $$
declare
  v_user uuid := (select auth.uid());
  v_table public.floor_tables;
  v_venue public.venues;
  v_start timestamptz;
  v_end timestamptz;
  v_reservation public.reservations;
begin
  if v_user is null then
    raise exception 'Sign in to book a table.' using errcode = '42501';
  end if;

  select * into v_table from public.floor_tables where id = p_table_id and is_active;
  if not found then
    raise exception 'This table is no longer available.';
  end if;

  select * into v_venue from public.venues where id = v_table.venue_id;
  if not v_venue.is_active then
    raise exception 'This venue is not taking bookings right now.';
  end if;

  if p_party_size is null or p_party_size < 1 then
    raise exception 'Party size must be at least 1.';
  end if;
  if p_party_size > v_table.capacity then
    raise exception 'Table % seats up to % guests.', v_table.table_number, v_table.capacity;
  end if;

  v_start := (p_date + p_time) at time zone v_venue.timezone;
  v_end := v_start + make_interval(mins => v_venue.reservation_duration_minutes);

  if v_start < now() then
    raise exception 'That time has already passed.';
  end if;
  if v_start > now() + interval '90 days' then
    raise exception 'Bookings open up to 90 days ahead.';
  end if;
  if not private.is_within_hours(v_venue.opens_at, v_venue.closes_at, p_time) then
    raise exception '% takes bookings between % and %.',
      v_venue.name,
      to_char(v_venue.opens_at, 'HH24:MI'),
      to_char(v_venue.closes_at - interval '30 minutes', 'HH24:MI');
  end if;

  if private.table_status(p_table_id, v_start, v_end) <> 'available' then
    raise exception 'Table % has just been taken for that time. Pick another table.', v_table.table_number;
  end if;

  if exists (
    select 1 from public.reservations r
    where r.customer_id = v_user
      and r.status in ('confirmed', 'seated')
      and tstzrange(r.reservation_time, r.end_time) && tstzrange(v_start, v_end)
  ) then
    raise exception 'You already have a booking that overlaps this time.';
  end if;

  insert into public.reservations (venue_id, table_id, customer_id, reservation_time, end_time, party_size, notes)
  values (v_venue.id, p_table_id, v_user, v_start, v_end, p_party_size, nullif(trim(p_notes), ''))
  returning * into v_reservation;

  return v_reservation;
exception
  when exclusion_violation then
    raise exception 'That table has just been taken for that time. Pick another table.';
end;
$$;

create function public.cancel_reservation(p_reservation_id uuid)
returns public.reservations
language plpgsql security definer set search_path = ''
as $$
declare
  v_user uuid := (select auth.uid());
  v_reservation public.reservations;
begin
  select * into v_reservation from public.reservations where id = p_reservation_id for update;
  if not found
    or v_user is null
    or not (v_reservation.customer_id = v_user or private.owns_venue(v_reservation.venue_id)) then
    raise exception 'Reservation not found.' using errcode = '42501';
  end if;
  if v_reservation.status <> 'confirmed' then
    raise exception 'Only upcoming reservations can be cancelled.';
  end if;

  update public.reservations set status = 'cancelled' where id = p_reservation_id
  returning * into v_reservation;
  return v_reservation;
end;
$$;

-- Post-visit verification. Answering "I was there" on a booking the venue reported as a no-show
-- records a dispute and takes the strike off the customer's record.
create function public.submit_visit_feedback(
  p_reservation_id uuid,
  p_attended boolean,
  p_rating integer default null,
  p_comment text default null
)
returns public.reservations
language plpgsql security definer set search_path = ''
as $$
declare
  v_user uuid := (select auth.uid());
  v_reservation public.reservations;
begin
  select * into v_reservation from public.reservations where id = p_reservation_id for update;
  if not found or v_user is null or v_reservation.customer_id is distinct from v_user then
    raise exception 'Reservation not found.' using errcode = '42501';
  end if;
  if v_reservation.status not in ('completed', 'no_show') then
    raise exception 'You can leave feedback once the visit is over.';
  end if;
  if v_reservation.customer_responded_at is not null then
    raise exception 'You have already answered for this visit.';
  end if;
  if p_attended is null then
    raise exception 'Tell us whether you attended.';
  end if;
  if p_rating is not null and p_rating not between 1 and 5 then
    raise exception 'Rating must be between 1 and 5.';
  end if;

  update public.reservations
  set customer_verified_visit = p_attended,
      feedback_rating = case when p_attended then p_rating end,
      feedback_comment = nullif(trim(p_comment), ''),
      customer_responded_at = now()
  where id = p_reservation_id
  returning * into v_reservation;

  if v_reservation.status = 'no_show' and p_attended then
    update public.users set no_show_count = greatest(0, no_show_count - 1) where id = v_user;
  end if;

  return v_reservation;
end;
$$;

-- Bills for the caller's own reservations, without the venue-side fee breakdown.
create function public.get_my_bills()
returns table (
  transaction_id uuid,
  reservation_id uuid,
  bill_amount integer,
  payment_method public.payment_method,
  status public.transaction_status,
  failure_reason text,
  created_at timestamptz,
  paid_at timestamptz
)
language sql stable security definer set search_path = ''
as $$
  select t.id, t.reservation_id, t.bill_amount, t.payment_method, t.status, t.failure_reason,
         t.created_at, t.paid_at
  from public.transactions t
  join public.reservations r on r.id = t.reservation_id
  where r.customer_id = (select auth.uid())
    and t.status in ('requested', 'processing', 'paid');
$$;

-- ---------------------------------------------------------------------------------------------
-- Merchant: table management
-- ---------------------------------------------------------------------------------------------
create function public.create_walk_in(
  p_table_id uuid,
  p_party_size integer,
  p_guest_name text default null
)
returns public.reservations
language plpgsql security definer set search_path = ''
as $$
declare
  v_table public.floor_tables;
  v_venue public.venues;
  v_start timestamptz := now();
  v_end timestamptz;
  v_next timestamptz;
  v_reservation public.reservations;
begin
  select * into v_table from public.floor_tables where id = p_table_id and is_active;
  if not found or not private.owns_venue(v_table.venue_id) then
    raise exception 'Table not found.' using errcode = '42501';
  end if;
  select * into v_venue from public.venues where id = v_table.venue_id;

  if p_party_size is null or p_party_size < 1 or p_party_size > v_table.capacity then
    raise exception 'Table % seats up to % guests.', v_table.table_number, v_table.capacity;
  end if;

  if exists (select 1 from public.reservations r where r.table_id = p_table_id and r.status = 'seated') then
    raise exception 'Table % is occupied.', v_table.table_number;
  end if;

  v_end := v_start + make_interval(mins => v_venue.reservation_duration_minutes);

  select min(r.reservation_time) into v_next
  from public.reservations r
  where r.table_id = p_table_id
    and r.status = 'confirmed'
    and tstzrange(r.reservation_time, r.end_time) && tstzrange(v_start, v_end);

  if v_next is not null then
    if v_next - v_start < interval '30 minutes' then
      raise exception 'Table % is reserved for %.',
        v_table.table_number, to_char(v_next at time zone v_venue.timezone, 'HH24:MI');
    end if;
    -- Hold the table only until the next booking arrives.
    v_end := v_next;
  end if;

  insert into public.reservations (
    venue_id, table_id, guest_name, reservation_time, end_time, party_size, status, is_walk_in, seated_at
  )
  values (
    v_venue.id, p_table_id, nullif(trim(p_guest_name), ''), v_start, v_end, p_party_size, 'seated', true, v_start
  )
  returning * into v_reservation;

  return v_reservation;
exception
  when exclusion_violation then
    raise exception 'That table is not free right now.';
end;
$$;

create function public.seat_reservation(p_reservation_id uuid)
returns public.reservations
language plpgsql security definer set search_path = ''
as $$
declare
  v_reservation public.reservations;
begin
  select * into v_reservation from public.reservations where id = p_reservation_id for update;
  if not found or not private.owns_venue(v_reservation.venue_id) then
    raise exception 'Reservation not found.' using errcode = '42501';
  end if;
  if v_reservation.status <> 'confirmed' then
    raise exception 'Only confirmed reservations can be seated.';
  end if;
  if exists (
    select 1 from public.reservations r
    where r.table_id = v_reservation.table_id and r.status = 'seated'
  ) then
    raise exception 'The table is still occupied. Close the current bill first.';
  end if;

  update public.reservations set status = 'seated', seated_at = now() where id = p_reservation_id
  returning * into v_reservation;
  return v_reservation;
end;
$$;

create function public.mark_no_show(p_reservation_id uuid)
returns public.reservations
language plpgsql security definer set search_path = ''
as $$
declare
  v_reservation public.reservations;
  v_grace integer;
begin
  select * into v_reservation from public.reservations where id = p_reservation_id for update;
  if not found or not private.owns_venue(v_reservation.venue_id) then
    raise exception 'Reservation not found.' using errcode = '42501';
  end if;
  if v_reservation.status <> 'confirmed' then
    raise exception 'Only confirmed reservations can be marked as a no-show.';
  end if;

  select no_show_grace_minutes into v_grace from public.platform_settings;
  if now() < v_reservation.reservation_time + make_interval(mins => v_grace) then
    raise exception 'A no-show can be reported % minutes after the booking time.', v_grace;
  end if;

  update public.reservations set status = 'no_show' where id = p_reservation_id
  returning * into v_reservation;

  if v_reservation.customer_id is not null then
    update public.users set no_show_count = no_show_count + 1 where id = v_reservation.customer_id;
  end if;

  return v_reservation;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- Checkout option C: cash / external POS.
-- Logs the bill, adds the commission to the venue's owed balance and frees the table.
-- ---------------------------------------------------------------------------------------------
create function public.checkout_cash(p_reservation_id uuid, p_bill_amount integer)
returns public.transactions
language plpgsql security definer set search_path = ''
as $$
declare
  v_reservation public.reservations;
  v_venue public.venues;
  v_fee integer;
  v_transaction public.transactions;
begin
  select * into v_reservation from public.reservations where id = p_reservation_id for update;
  if not found or not private.owns_venue(v_reservation.venue_id) then
    raise exception 'Reservation not found.' using errcode = '42501';
  end if;
  if v_reservation.status <> 'seated' then
    raise exception 'Only seated tables can be checked out.';
  end if;
  if p_bill_amount is null or p_bill_amount <= 0 then
    raise exception 'Enter the final bill amount.';
  end if;
  if exists (
    select 1 from public.transactions t
    where t.reservation_id = p_reservation_id and t.status in ('requested', 'processing', 'paid')
  ) then
    raise exception 'A payment is already in progress for this table. Cancel it first.';
  end if;

  select * into v_venue from public.venues where id = v_reservation.venue_id for update;
  v_fee := case when v_reservation.is_walk_in then 0
                else private.commission_for(p_bill_amount, v_venue.commission_bps) end;

  insert into public.transactions (
    reservation_id, venue_id, bill_amount, platform_fee_2_percent, payment_method, status, paid_at
  )
  values (p_reservation_id, v_venue.id, p_bill_amount, v_fee, 'cash', 'paid', now())
  returning * into v_transaction;

  if v_fee > 0 then
    perform private.record_commission_entry(v_venue.id, 'cash_commission_accrued', v_fee, v_transaction.id);
  end if;

  update public.reservations set status = 'completed', completed_at = now() where id = p_reservation_id;

  return v_transaction;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- Checkout options A and B: digital payments. service_role only.
-- ---------------------------------------------------------------------------------------------

-- Opens a bill for a seated table and fixes the split: commission, optional processing-fee
-- pass-through, and as much of the venue's unpaid cash commission as the bill can absorb.
create function public.create_payment_request(
  p_actor_id uuid,
  p_reservation_id uuid,
  p_bill_amount integer,
  p_method public.payment_method
)
returns public.transactions
language plpgsql security definer set search_path = ''
as $$
declare
  v_reservation public.reservations;
  v_venue public.venues;
  v_settings public.platform_settings;
  v_fee integer;
  v_passthrough integer;
  v_netted integer;
  v_transaction public.transactions;
begin
  if p_method not in ('in_app', 'tap_to_pay') then
    raise exception 'Unsupported payment method.';
  end if;

  select * into v_reservation from public.reservations where id = p_reservation_id for update;
  if not found then
    raise exception 'Reservation not found.' using errcode = '42501';
  end if;

  select * into v_venue from public.venues where id = v_reservation.venue_id for update;
  if v_venue.owner_id is distinct from p_actor_id then
    raise exception 'Reservation not found.' using errcode = '42501';
  end if;
  if v_reservation.status <> 'seated' then
    raise exception 'Only seated tables can be checked out.';
  end if;
  if p_bill_amount is null or p_bill_amount < 50 then
    raise exception 'Card payments start at EUR 0.50.';
  end if;
  if not v_venue.stripe_onboarding_complete or v_venue.stripe_account_id is null then
    raise exception 'Finish Stripe onboarding to take card payments.';
  end if;
  if p_method = 'in_app' and (v_reservation.is_walk_in or v_reservation.customer_id is null) then
    raise exception 'Walk-in guests have no app account. Use the card terminal or cash.';
  end if;
  if exists (
    select 1 from public.transactions t
    where t.reservation_id = p_reservation_id and t.status in ('requested', 'processing', 'paid')
  ) then
    raise exception 'A payment is already in progress for this table. Cancel it first.';
  end if;

  select * into v_settings from public.platform_settings;

  v_fee := case when v_reservation.is_walk_in then 0
                else private.commission_for(p_bill_amount, v_venue.commission_bps) end;
  v_passthrough := least(
    p_bill_amount - v_fee,
    private.commission_for(p_bill_amount, v_settings.processing_fee_bps)
      + case when v_settings.processing_fee_bps > 0 or v_settings.processing_fee_fixed > 0
          then v_settings.processing_fee_fixed else 0 end
  );
  v_netted := greatest(
    0,
    least(private.available_cash_commission(v_venue.id), p_bill_amount - v_fee - v_passthrough)
  );

  insert into public.transactions (
    reservation_id, venue_id, bill_amount, platform_fee_2_percent, netted_cash_fee,
    processing_fee_passthrough, payment_method, status
  )
  values (
    p_reservation_id, v_venue.id, p_bill_amount, v_fee, v_netted, v_passthrough, p_method,
    case when p_method = 'in_app' then 'requested' else 'processing' end::public.transaction_status
  )
  returning * into v_transaction;

  return v_transaction;
end;
$$;

-- Records a successful charge. Idempotent: Stripe may deliver the webhook more than once.
create function public.finalize_payment(p_transaction_id uuid)
returns public.transactions
language plpgsql security definer set search_path = ''
as $$
declare
  v_transaction public.transactions;
begin
  select * into v_transaction from public.transactions where id = p_transaction_id for update;
  if not found then
    raise exception 'Transaction % not found.', p_transaction_id;
  end if;
  if v_transaction.status = 'paid' then
    return v_transaction;
  end if;
  if v_transaction.payment_method = 'cash' then
    raise exception 'Cash transactions are settled by checkout_cash.';
  end if;

  update public.transactions
  set status = 'paid', paid_at = now(), failure_reason = null
  where id = p_transaction_id
  returning * into v_transaction;

  if v_transaction.netted_cash_fee > 0 then
    perform private.record_commission_entry(
      v_transaction.venue_id, 'netted_from_digital_payment', -v_transaction.netted_cash_fee, v_transaction.id
    );
  end if;

  update public.reservations
  set status = 'completed', completed_at = now()
  where id = v_transaction.reservation_id and status = 'seated';

  return v_transaction;
end;
$$;

create function public.mark_payment_processing(p_transaction_id uuid)
returns void
language sql security definer set search_path = ''
as $$
  update public.transactions set status = 'processing', failure_reason = null
  where id = p_transaction_id and status = 'requested';
$$;

-- A failed in-app attempt reopens the bill so the guest can retry with another card. A failed
-- terminal attempt closes the request; staff start a new one.
create function public.fail_payment(p_transaction_id uuid, p_reason text)
returns void
language sql security definer set search_path = ''
as $$
  update public.transactions
  set status = case when payment_method = 'in_app' then 'requested' else 'failed' end::public.transaction_status,
      failure_reason = p_reason
  where id = p_transaction_id and status in ('requested', 'processing');
$$;

-- Withdraws an open bill so staff can pick another payment method. The API route cancels the
-- PaymentIntent in Stripe first, which guarantees it can no longer be paid.
create function public.cancel_payment_request(p_actor_id uuid, p_transaction_id uuid)
returns public.transactions
language plpgsql security definer set search_path = ''
as $$
declare
  v_transaction public.transactions;
begin
  select t.* into v_transaction
  from public.transactions t
  join public.venues v on v.id = t.venue_id
  where t.id = p_transaction_id and (p_actor_id is null or v.owner_id = p_actor_id)
  for update of t;
  if not found then
    raise exception 'Payment request not found.' using errcode = '42501';
  end if;
  if v_transaction.status not in ('requested', 'processing') then
    raise exception 'This payment can no longer be cancelled.';
  end if;

  update public.transactions set status = 'cancelled' where id = p_transaction_id
  returning * into v_transaction;
  return v_transaction;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- Monthly fallback for cash commission that was never netted. service_role only.
-- ---------------------------------------------------------------------------------------------
create function public.create_commission_invoice(p_venue_id uuid, p_period_start date, p_period_end date)
returns public.commission_invoices
language plpgsql security definer set search_path = ''
as $$
declare
  v_amount integer;
  v_invoice public.commission_invoices;
begin
  perform 1 from public.venues where id = p_venue_id for update;
  if not found then
    raise exception 'Venue not found.';
  end if;

  v_amount := private.available_cash_commission(p_venue_id);
  -- Below the minimum card/SEPA charge the balance simply rolls over to next month.
  if v_amount < 50 then
    return null;
  end if;

  insert into public.commission_invoices (venue_id, period_start, period_end, amount)
  values (p_venue_id, p_period_start, p_period_end, v_amount)
  returning * into v_invoice;
  return v_invoice;
end;
$$;

create function public.settle_commission_invoice(p_invoice_id uuid, p_paid boolean, p_reason text default null)
returns public.commission_invoices
language plpgsql security definer set search_path = ''
as $$
declare
  v_invoice public.commission_invoices;
begin
  select * into v_invoice from public.commission_invoices where id = p_invoice_id for update;
  if not found then
    raise exception 'Invoice % not found.', p_invoice_id;
  end if;
  if v_invoice.status <> 'processing' then
    return v_invoice;
  end if;

  if p_paid then
    perform private.record_commission_entry(
      v_invoice.venue_id, 'monthly_billing_collected', -v_invoice.amount, null, v_invoice.id
    );
    update public.commission_invoices set status = 'paid', settled_at = now(), failure_reason = null
    where id = p_invoice_id returning * into v_invoice;
  else
    update public.commission_invoices set status = 'failed', settled_at = now(), failure_reason = p_reason
    where id = p_invoice_id returning * into v_invoice;
  end if;
  return v_invoice;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- Reporting
-- ---------------------------------------------------------------------------------------------

-- The private side of a venue row, for its owner and the platform owner.
create function public.get_venue_account(p_venue_id uuid)
returns table (
  venue_id uuid,
  stripe_account_id text,
  stripe_onboarding_complete boolean,
  unpaid_cash_commission integer,
  commission_bps integer,
  earmarked_cash_commission integer,
  billing_payment_method_type text,
  billing_payment_method_label text,
  processing_fee_bps integer,
  processing_fee_fixed integer
)
language sql stable security definer set search_path = ''
as $$
  select
    v.id, v.stripe_account_id, v.stripe_onboarding_complete, v.unpaid_cash_commission, v.commission_bps,
    v.unpaid_cash_commission - private.available_cash_commission(v.id),
    s.billing_payment_method_type, s.billing_payment_method_label,
    p.processing_fee_bps, p.processing_fee_fixed
  from public.venues v
  cross join public.platform_settings p
  left join public.venue_payment_settings s on s.venue_id = v.id
  where v.id = p_venue_id
    and (v.owner_id = (select auth.uid()) or private.is_super_admin());
$$;

create function public.merchant_financials(p_venue_id uuid, p_from timestamptz, p_to timestamptz)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_timezone text;
  v_result jsonb;
begin
  select timezone into v_timezone from public.venues
  where id = p_venue_id and (owner_id = (select auth.uid()) or private.is_super_admin());
  if not found then
    raise exception 'Venue not found.' using errcode = '42501';
  end if;

  select jsonb_build_object(
    'bookings', (
      select jsonb_build_object(
        'app_bookings', count(*) filter (where not is_walk_in and status <> 'cancelled'),
        'completed', count(*) filter (where not is_walk_in and status = 'completed'),
        'no_shows', count(*) filter (where status = 'no_show'),
        'cancelled', count(*) filter (where status = 'cancelled'),
        'walk_ins', count(*) filter (where is_walk_in)
      )
      from public.reservations
      where venue_id = p_venue_id and reservation_time >= p_from and reservation_time < p_to
    ),
    'totals', (
      select jsonb_build_object(
        'revenue', coalesce(sum(bill_amount), 0),
        'digital_revenue', coalesce(sum(bill_amount) filter (where payment_method <> 'cash'), 0),
        'cash_revenue', coalesce(sum(bill_amount) filter (where payment_method = 'cash'), 0),
        'platform_fees', coalesce(sum(platform_fee_2_percent), 0),
        'platform_fees_digital', coalesce(sum(platform_fee_2_percent) filter (where payment_method <> 'cash'), 0),
        'platform_fees_cash', coalesce(sum(platform_fee_2_percent) filter (where payment_method = 'cash'), 0),
        'netted_cash_fees', coalesce(sum(netted_cash_fee), 0),
        'processing_fees_passed_through', coalesce(sum(processing_fee_passthrough), 0),
        'paid_bills', count(*)
      )
      from public.transactions
      where venue_id = p_venue_id and status = 'paid' and paid_at >= p_from and paid_at < p_to
    ),
    'daily', coalesce((
      select jsonb_agg(d order by d ->> 'day')
      from (
        select jsonb_build_object(
          'day', to_char(date_trunc('day', paid_at at time zone v_timezone), 'YYYY-MM-DD'),
          'revenue', sum(bill_amount),
          'platform_fees', sum(platform_fee_2_percent),
          'net_digital_transfer', coalesce(sum(
            bill_amount - platform_fee_2_percent - netted_cash_fee - processing_fee_passthrough
          ) filter (where payment_method <> 'cash'), 0),
          'bills', count(*)
        ) as d
        from public.transactions
        where venue_id = p_venue_id and status = 'paid' and paid_at >= p_from and paid_at < p_to
        group by date_trunc('day', paid_at at time zone v_timezone)
      ) days
    ), '[]'::jsonb)
  ) into v_result;

  return v_result;
end;
$$;

-- Per-venue performance and anomaly flags for the platform owner.
create function public.admin_venue_stats()
returns table (
  venue_id uuid,
  name text,
  city text,
  category text,
  owner_name text,
  owner_email text,
  is_active boolean,
  created_at timestamptz,
  stripe_account_id text,
  stripe_onboarding_complete boolean,
  unpaid_cash_commission integer,
  app_bookings integer,
  completed integer,
  no_shows integer,
  disputed_no_shows integer,
  walk_ins integer,
  no_show_rate numeric,
  gmv bigint,
  cash_gmv bigint,
  commission_earned bigint,
  paid_bills integer,
  average_bill integer,
  platform_median_bill integer,
  flag_high_no_show_rate boolean,
  flag_low_average_bill boolean,
  flag_disputed_no_shows boolean
)
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_settings public.platform_settings;
begin
  if not private.is_super_admin() then
    raise exception 'Not authorised.' using errcode = '42501';
  end if;
  select * into v_settings from public.platform_settings;

  return query
  with booking_stats as (
    select
      r.venue_id,
      count(*) filter (where not r.is_walk_in and r.status in ('completed', 'no_show'))::integer as settled_bookings,
      count(*) filter (where not r.is_walk_in and r.status <> 'cancelled')::integer as app_bookings,
      count(*) filter (where not r.is_walk_in and r.status = 'completed')::integer as completed,
      count(*) filter (where r.status = 'no_show')::integer as no_shows,
      count(*) filter (where r.status = 'no_show' and r.customer_verified_visit)::integer as disputed,
      count(*) filter (where r.is_walk_in)::integer as walk_ins
    from public.reservations r
    group by r.venue_id
  ),
  bill_stats as (
    select
      t.venue_id,
      sum(t.bill_amount)::bigint as gmv,
      coalesce(sum(t.bill_amount) filter (where t.payment_method = 'cash'), 0)::bigint as cash_gmv,
      sum(t.platform_fee_2_percent)::bigint as commission,
      count(*)::integer as paid_bills,
      count(*) filter (where not r.is_walk_in)::integer as app_bills,
      (avg(t.bill_amount) filter (where not r.is_walk_in))::integer as average_bill
    from public.transactions t
    join public.reservations r on r.id = t.reservation_id
    where t.status = 'paid'
    group by t.venue_id
  ),
  platform as (
    select (percentile_cont(0.5) within group (order by t.bill_amount))::integer as median_bill
    from public.transactions t
    join public.reservations r on r.id = t.reservation_id
    where t.status = 'paid' and not r.is_walk_in
  )
  select
    v.id, v.name, v.city, v.category, u.name, u.email, v.is_active, v.created_at,
    v.stripe_account_id, v.stripe_onboarding_complete, v.unpaid_cash_commission,
    coalesce(b.app_bookings, 0), coalesce(b.completed, 0), coalesce(b.no_shows, 0),
    coalesce(b.disputed, 0), coalesce(b.walk_ins, 0),
    case when coalesce(b.settled_bookings, 0) > 0
      then round(b.no_shows::numeric / b.settled_bookings, 3) else 0 end,
    coalesce(s.gmv, 0), coalesce(s.cash_gmv, 0), coalesce(s.commission, 0), coalesce(s.paid_bills, 0),
    s.average_bill,
    p.median_bill,
    coalesce(b.settled_bookings, 0) >= v_settings.anomaly_min_bookings
      and b.no_shows::numeric / b.settled_bookings > v_settings.anomaly_no_show_rate,
    coalesce(s.app_bills, 0) >= v_settings.anomaly_min_bookings
      and p.median_bill is not null
      and s.average_bill < p.median_bill * v_settings.anomaly_low_bill_ratio,
    coalesce(b.disputed, 0) > 0
  from public.venues v
  join public.users u on u.id = v.owner_id
  left join booking_stats b on b.venue_id = v.id
  left join bill_stats s on s.venue_id = v.id
  cross join platform p
  order by coalesce(s.gmv, 0) desc, v.name;
end;
$$;

create function public.admin_overview()
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_result jsonb;
begin
  if not private.is_super_admin() then
    raise exception 'Not authorised.' using errcode = '42501';
  end if;

  select jsonb_build_object(
    'venues', (select count(*) from public.venues),
    'active_venues', (select count(*) from public.venues where is_active),
    'stripe_connected_venues', (select count(*) from public.venues where stripe_onboarding_complete),
    'customers', (select count(*) from public.users where role = 'customer'),
    'gmv', coalesce((select sum(bill_amount) from public.transactions where status = 'paid'), 0),
    'digital_gmv', coalesce((
      select sum(bill_amount) from public.transactions where status = 'paid' and payment_method <> 'cash'
    ), 0),
    'cash_gmv', coalesce((
      select sum(bill_amount) from public.transactions where status = 'paid' and payment_method = 'cash'
    ), 0),
    'commission_earned', coalesce((
      select sum(platform_fee_2_percent) from public.transactions where status = 'paid'
    ), 0),
    'commission_collected', coalesce((
      select sum(platform_fee_2_percent) from public.transactions where status = 'paid' and payment_method <> 'cash'
    ), 0) + coalesce((select -sum(amount) from public.commission_ledger where amount < 0), 0),
    'commission_outstanding', coalesce((select sum(unpaid_cash_commission) from public.venues), 0),
    'app_bookings', (select count(*) from public.reservations where not is_walk_in and status <> 'cancelled'),
    'no_shows', (select count(*) from public.reservations where status = 'no_show'),
    'disputed_no_shows', (
      select count(*) from public.reservations where status = 'no_show' and customer_verified_visit
    ),
    'monthly', coalesce((
      select jsonb_agg(m order by m ->> 'month')
      from (
        select jsonb_build_object(
          'month', to_char(date_trunc('month', paid_at), 'YYYY-MM'),
          'gmv', sum(bill_amount),
          'commission', sum(platform_fee_2_percent)
        ) as m
        from public.transactions
        where status = 'paid' and paid_at >= date_trunc('month', now()) - interval '5 months'
        group by date_trunc('month', paid_at)
      ) months
    ), '[]'::jsonb)
  ) into v_result;

  return v_result;
end;
$$;

create function public.admin_set_venue_active(p_venue_id uuid, p_is_active boolean)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not private.is_super_admin() then
    raise exception 'Not authorised.' using errcode = '42501';
  end if;
  update public.venues set is_active = p_is_active where id = p_venue_id;
end;
$$;
