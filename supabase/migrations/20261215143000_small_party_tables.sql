-- A party of 1 or 2 can only book a table that seats at most 2.
-- Larger parties still need a table with enough seats.

create or replace function public.search_venues(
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
        and (p_party_size > 2 or t.capacity <= 2)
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

create or replace function public.book_table(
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
  if p_party_size <= 2 and v_table.capacity > 2 then
    raise exception 'Parties of 1 or 2 can only book a table for up to 2 guests.';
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
