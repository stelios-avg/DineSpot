-- A guest can hold a table with a name and a phone number. An account stays optional.

alter table public.reservations
  add column guest_phone text;

comment on column public.reservations.guest_phone is
  'Phone number left by a guest who booked without an account.';

drop function public.book_table(uuid, date, time, integer, text);

create function public.book_table(
  p_table_id uuid,
  p_date date,
  p_time time,
  p_party_size integer,
  p_notes text default null,
  p_guest_name text default null,
  p_guest_phone text default null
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
  v_name text := nullif(trim(p_guest_name), '');
  v_phone text := nullif(trim(p_guest_phone), '');
begin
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
  if p_party_size <= 2 and v_table.capacity > 2 then
    raise exception 'Parties of 1 or 2 can only book a table for up to 2 guests.';
  end if;

  if v_user is null then
    if v_name is null or char_length(v_name) < 2 then
      raise exception 'Enter the name for the booking.';
    end if;
    if v_phone is null or length(regexp_replace(v_phone, '[^0-9]', '', 'g')) < 8 then
      raise exception 'Enter a phone number for the booking.';
    end if;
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

  if v_user is not null and exists (
    select 1 from public.reservations r
    where r.customer_id = v_user
      and r.status in ('confirmed', 'seated')
      and tstzrange(r.reservation_time, r.end_time) && tstzrange(v_start, v_end)
  ) then
    raise exception 'You already have a booking that overlaps this time.';
  end if;

  insert into public.reservations (
    venue_id, table_id, customer_id, guest_name, guest_phone, reservation_time, end_time, party_size, notes
  )
  values (
    v_venue.id, p_table_id, v_user, v_name, v_phone, v_start, v_end, p_party_size, nullif(trim(p_notes), '')
  )
  returning * into v_reservation;

  return v_reservation;
exception
  when exclusion_violation then
    raise exception 'That table has just been taken for that time. Pick another table.';
end;
$$;

revoke all on function public.book_table(uuid, date, time, integer, text, text, text) from public;
grant execute on function public.book_table(uuid, date, time, integer, text, text, text) to anon, authenticated, service_role;
