-- A bill can be paid from a link, so the waiter never asks whether the guest has an account.
-- Signed-in guests still see the same bill in the app.

alter table public.transactions
  add column pay_token text unique;

comment on column public.transactions.pay_token is
  'Secret link for paying an in-app bill. Anyone with the token can pay that bill.';

create or replace function public.create_payment_request(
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
  v_token text;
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
  v_token := case
    when p_method = 'in_app' then encode(extensions.gen_random_bytes(16), 'hex')
    else null
  end;

  insert into public.transactions (
    reservation_id, venue_id, bill_amount, platform_fee_2_percent, netted_cash_fee,
    processing_fee_passthrough, payment_method, status, pay_token
  )
  values (
    p_reservation_id, v_venue.id, p_bill_amount, v_fee, v_netted, v_passthrough, p_method,
    case when p_method = 'in_app' then 'requested' else 'processing' end::public.transaction_status,
    v_token
  )
  returning * into v_transaction;

  return v_transaction;
end;
$$;

create function public.guest_bill(p_token text)
returns table (
  venue_name text,
  table_number text,
  bill_amount integer,
  status public.transaction_status
)
language sql
stable
security definer
set search_path = ''
as $$
  select v.name, ft.table_number, t.bill_amount, t.status
  from public.transactions t
  join public.reservations r on r.id = t.reservation_id
  join public.venues v on v.id = t.venue_id
  join public.floor_tables ft on ft.id = r.table_id
  where t.pay_token = p_token
    and t.payment_method = 'in_app'
    and char_length(p_token) = 32;
$$;

revoke all on function public.guest_bill(text) from public;
grant execute on function public.guest_bill(text) to anon, authenticated, service_role;
