-- The platform owner can remove a restaurant that is no longer part of DineSpot.
-- Bookings, bills, tables and the restaurant login go with it.

create function public.admin_delete_venue(p_venue_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_owner uuid;
  v_role public.user_role;
begin
  if not private.is_super_admin() then
    raise exception 'Not authorised.' using errcode = '42501';
  end if;

  select owner_id into v_owner
  from public.venues
  where id = p_venue_id
  for update;

  if not found then
    raise exception 'This restaurant no longer exists.';
  end if;

  select role into v_role from public.users where id = v_owner;

  delete from public.commission_ledger where venue_id = p_venue_id;
  delete from public.transactions where venue_id = p_venue_id;
  delete from public.reservations where venue_id = p_venue_id;
  delete from public.commission_invoices where venue_id = p_venue_id;
  delete from public.venues where id = p_venue_id;

  if v_role = 'merchant'
    and v_owner is distinct from (select auth.uid())
    and not exists (select 1 from public.venues where owner_id = v_owner)
  then
    delete from auth.users where id = v_owner;
  end if;
end;
$$;

revoke all on function public.admin_delete_venue(uuid) from public, anon;
grant execute on function public.admin_delete_venue(uuid) to authenticated, service_role;
