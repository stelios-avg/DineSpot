-- Each restaurant gets its own code for the website. Guests use the phone app.
-- The code is not granted to the Data API. Only the service role (the login route) and the
-- platform owner, through the functions below, can read it.

create function private.generate_staff_code()
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  raw text := '';
  candidate text;
  tries integer := 0;
begin
  loop
    raw := '';
    for i in 1..8 loop
      raw := raw || substr(alphabet, 1 + floor(random() * length(alphabet))::integer, 1);
    end loop;
    candidate := substr(raw, 1, 4) || '-' || substr(raw, 5, 4);
    exit when not exists (select 1 from public.venues where staff_login_code = candidate);
    tries := tries + 1;
    if tries > 8 then
      raise exception 'Could not assign a staff login code.';
    end if;
  end loop;
  return candidate;
end;
$$;

alter table public.venues
  add column staff_login_code text;

do $$
declare
  venue record;
begin
  for venue in select id from public.venues where staff_login_code is null loop
    update public.venues
    set staff_login_code = private.generate_staff_code()
    where id = venue.id;
  end loop;
end;
$$;

alter table public.venues
  alter column staff_login_code set default private.generate_staff_code(),
  alter column staff_login_code set not null;

create unique index venues_staff_login_code_uidx on public.venues (staff_login_code);

revoke all on function private.generate_staff_code() from public, anon, authenticated;
grant execute on function private.generate_staff_code() to anon, authenticated, service_role;

-- Platform owner hands each code to that restaurant. Anyone else gets no rows.
create function public.admin_staff_login_codes()
returns table (venue_id uuid, staff_login_code text)
language sql
stable
security definer
set search_path = ''
as $$
  select v.id, v.staff_login_code
  from public.venues v
  where (select private.is_super_admin());
$$;

create function public.admin_regenerate_staff_code(p_venue_id uuid)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  issued text;
begin
  if not (select private.is_super_admin()) then
    raise exception 'Not allowed.' using errcode = '42501';
  end if;
  update public.venues
  set staff_login_code = private.generate_staff_code()
  where id = p_venue_id
  returning staff_login_code into issued;
  if issued is null then
    raise exception 'Venue not found.' using errcode = '42501';
  end if;
  return issued;
end;
$$;

revoke all on function public.admin_staff_login_codes() from public, anon, authenticated;
revoke all on function public.admin_regenerate_staff_code(uuid) from public, anon, authenticated;
grant execute on function public.admin_staff_login_codes() to authenticated, service_role;
grant execute on function public.admin_regenerate_staff_code(uuid) to authenticated, service_role;
