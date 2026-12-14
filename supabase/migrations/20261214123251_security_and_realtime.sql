-- Access control: explicit grants, Row-Level Security policies, function privileges, and the
-- Realtime broadcast channels the apps listen on.

-- ---------------------------------------------------------------------------------------------
-- Function privileges. Nothing is callable unless granted below.
-- ---------------------------------------------------------------------------------------------
revoke all on all functions in schema public from public, anon, authenticated;
revoke all on all functions in schema private from public, anon, authenticated;
-- New functions start with no EXECUTE for PUBLIC either (this has to be a global default; a
-- per-schema one cannot take away the built-in PUBLIC grant).
alter default privileges revoke execute on functions from public;
alter default privileges in schema public revoke execute on functions from anon, authenticated;

grant usage on schema private to anon, authenticated, service_role;
grant execute on function
  private.is_super_admin(),
  private.is_merchant(),
  private.owns_venue(uuid),
  private.is_guest_of_my_venue(uuid)
to anon, authenticated;
grant execute on all functions in schema private to service_role;

-- Public discovery.
grant execute on function public.get_table_availability(uuid, date, time) to anon, authenticated, service_role;
grant execute on function public.search_venues(date, time, integer, text, text, text) to anon, authenticated, service_role;

-- Signed-in users. Each function authorises the caller itself.
grant execute on function
  public.book_table(uuid, date, time, integer, text),
  public.cancel_reservation(uuid),
  public.submit_visit_feedback(uuid, boolean, integer, text),
  public.get_my_bills(),
  public.create_walk_in(uuid, integer, text),
  public.seat_reservation(uuid),
  public.mark_no_show(uuid),
  public.checkout_cash(uuid, integer),
  public.get_venue_account(uuid),
  public.merchant_financials(uuid, timestamptz, timestamptz),
  public.admin_venue_stats(),
  public.admin_overview(),
  public.admin_set_venue_active(uuid, boolean)
to authenticated, service_role;

-- Stripe-coupled transitions: server only.
grant execute on function
  public.create_payment_request(uuid, uuid, integer, public.payment_method),
  public.finalize_payment(uuid),
  public.mark_payment_processing(uuid),
  public.fail_payment(uuid, text),
  public.cancel_payment_request(uuid, uuid),
  public.create_commission_invoice(uuid, date, date),
  public.settle_commission_invoice(uuid, boolean, text)
to service_role;

-- ---------------------------------------------------------------------------------------------
-- Table privileges. Column lists keep Stripe identifiers and balances off the Data API and stop
-- owners from editing platform-controlled fields.
-- ---------------------------------------------------------------------------------------------
grant usage on schema public to anon, authenticated, service_role;
grant all on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to service_role;

grant select on public.users to authenticated;
grant update (name, phone) on public.users to authenticated;

grant select, update on public.platform_settings to authenticated;

grant select (
  id, owner_id, name, description, category, address, city, country, timezone, cover_image_url,
  opens_at, closes_at, reservation_duration_minutes, is_active, stripe_onboarding_complete, created_at
) on public.venues to anon, authenticated;
grant insert (
  owner_id, name, description, category, address, city, country, timezone, cover_image_url,
  opens_at, closes_at, reservation_duration_minutes
) on public.venues to authenticated;
grant update (
  name, description, category, address, city, country, timezone, cover_image_url,
  opens_at, closes_at, reservation_duration_minutes
) on public.venues to authenticated;

grant select on public.floor_tables to anon, authenticated;
grant insert, update, delete on public.floor_tables to authenticated;

grant select on public.reservations to authenticated;
grant select on public.transactions to authenticated;
grant select on public.commission_invoices to authenticated;
grant select on public.commission_ledger to authenticated;
grant select on public.venue_terminal_readers to authenticated;

-- ---------------------------------------------------------------------------------------------
-- Row-Level Security policies
-- ---------------------------------------------------------------------------------------------

-- One SELECT policy per table: several permissive policies for the same role and action would
-- each be evaluated on every query.

-- users: yourself, the guests of your venue, or everyone for the platform owner.
create policy "users read permitted profiles" on public.users
  for select to authenticated
  using (
    id = (select auth.uid())
    or (select private.is_super_admin())
    or private.is_guest_of_my_venue(id)
  );

create policy "users update own profile" on public.users
  for update to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

-- platform_settings: platform owner only.
create policy "super admins read settings" on public.platform_settings
  for select to authenticated
  using ((select private.is_super_admin()));

create policy "super admins update settings" on public.platform_settings
  for update to authenticated
  using ((select private.is_super_admin()))
  with check ((select private.is_super_admin()));

-- venues: active venues are public; owners and the platform owner also see inactive ones.
create policy "venues are public when active" on public.venues
  for select to anon, authenticated
  using (
    is_active
    or owner_id = (select auth.uid())
    or (select private.is_super_admin())
  );

create policy "merchants create own venues" on public.venues
  for insert to authenticated
  with check (owner_id = (select auth.uid()) and (select private.is_merchant()));

create policy "owners update own venues" on public.venues
  for update to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));

-- floor_tables: public for active venues, writable by the venue owner.
create policy "floor plans are public for active venues" on public.floor_tables
  for select to anon, authenticated
  using (
    exists (select 1 from public.venues v where v.id = venue_id and v.is_active)
    or private.owns_venue(venue_id)
  );

create policy "owners add tables" on public.floor_tables
  for insert to authenticated
  with check (private.owns_venue(venue_id));

create policy "owners edit tables" on public.floor_tables
  for update to authenticated
  using (private.owns_venue(venue_id))
  with check (private.owns_venue(venue_id));

create policy "owners remove tables" on public.floor_tables
  for delete to authenticated
  using (private.owns_venue(venue_id));

-- reservations: read-only through the API; every write goes through a function.
create policy "customers and venue owners read reservations" on public.reservations
  for select to authenticated
  using (
    customer_id = (select auth.uid())
    or private.owns_venue(venue_id)
    or (select private.is_super_admin())
  );

-- transactions and the commission trail: venue owner and platform owner. Customers read their
-- bills through get_my_bills(), which leaves out the venue's fee breakdown.
create policy "venue owners read transactions" on public.transactions
  for select to authenticated
  using (private.owns_venue(venue_id) or (select private.is_super_admin()));

create policy "venue owners read commission invoices" on public.commission_invoices
  for select to authenticated
  using (private.owns_venue(venue_id) or (select private.is_super_admin()));

create policy "venue owners read commission ledger" on public.commission_ledger
  for select to authenticated
  using (private.owns_venue(venue_id) or (select private.is_super_admin()));

create policy "venue owners read card readers" on public.venue_terminal_readers
  for select to authenticated
  using (private.owns_venue(venue_id));

-- customer_payment_profiles, venue_payment_settings and stripe_events have RLS enabled and no
-- policies: only service_role reaches them.

-- ---------------------------------------------------------------------------------------------
-- Realtime. The database broadcasts small "something changed" events; clients refetch through
-- the API, so RLS decides what they actually see.
--
--   venue:<venue_id>        table availability or layout changed            (anyone)
--   venue-staff:<venue_id>  reservations, bills or venue account changed    (venue owner)
--   user:<user_id>          one of the user's reservations or bills changed (that user)
--
-- Channels are private: clients can join the topics allowed below and cannot send on any.
-- ---------------------------------------------------------------------------------------------
create function private.can_join_staff_topic(p_topic text)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select p_topic like 'venue-staff:%' and exists (
    select 1 from public.venues
    where id::text = substring(p_topic from 13) and owner_id = (select auth.uid())
  );
$$;
grant execute on function private.can_join_staff_topic(text) to authenticated;

create policy "anyone can follow venue availability" on realtime.messages
  for select to anon, authenticated
  using (extension = 'broadcast' and (select realtime.topic()) like 'venue:%');

create policy "users follow their own notifications" on realtime.messages
  for select to authenticated
  using (extension = 'broadcast' and (select realtime.topic()) = 'user:' || (select auth.uid())::text);

create policy "owners follow their venue staff channel" on realtime.messages
  for select to authenticated
  using (extension = 'broadcast' and private.can_join_staff_topic((select realtime.topic())));

create function private.broadcast_reservation_change()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_row public.reservations;
begin
  if tg_op = 'DELETE' then v_row := old; else v_row := new; end if;

  perform realtime.send(
    jsonb_build_object('venue_id', v_row.venue_id), 'tables_changed', 'venue:' || v_row.venue_id, true
  );
  perform realtime.send(
    jsonb_build_object('reservation_id', v_row.id), 'reservations_changed', 'venue-staff:' || v_row.venue_id, true
  );
  if v_row.customer_id is not null then
    perform realtime.send(
      jsonb_build_object('reservation_id', v_row.id, 'status', v_row.status),
      'reservation_changed', 'user:' || v_row.customer_id, true
    );
  end if;
  return null;
end;
$$;

create trigger reservations_broadcast
  after insert or update or delete on public.reservations
  for each row execute function private.broadcast_reservation_change();

create function private.broadcast_transaction_change()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_customer_id uuid;
begin
  perform realtime.send(
    jsonb_build_object('transaction_id', new.id, 'reservation_id', new.reservation_id, 'status', new.status),
    'transactions_changed', 'venue-staff:' || new.venue_id, true
  );

  select customer_id into v_customer_id from public.reservations where id = new.reservation_id;
  if v_customer_id is not null then
    perform realtime.send(
      jsonb_build_object('transaction_id', new.id, 'reservation_id', new.reservation_id, 'status', new.status),
      'bill_changed', 'user:' || v_customer_id, true
    );
  end if;
  return null;
end;
$$;

create trigger transactions_broadcast
  after insert or update on public.transactions
  for each row execute function private.broadcast_transaction_change();

create function private.broadcast_floor_change()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_venue_id uuid;
begin
  if tg_op = 'DELETE' then v_venue_id := old.venue_id; else v_venue_id := new.venue_id; end if;
  perform realtime.send(
    jsonb_build_object('venue_id', v_venue_id), 'layout_changed', 'venue:' || v_venue_id, true
  );
  return null;
end;
$$;

create trigger floor_tables_broadcast
  after insert or update or delete on public.floor_tables
  for each row execute function private.broadcast_floor_change();

create function private.broadcast_venue_change()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  perform realtime.send(
    jsonb_build_object('venue_id', new.id), 'venue_changed', 'venue-staff:' || new.id, true
  );
  return null;
end;
$$;

create trigger venues_broadcast
  after update on public.venues
  for each row execute function private.broadcast_venue_change();
