-- Landmarks on a restaurant floor that guests can see but cannot book:
-- a television, the bar, the entrance and the restroom.

create type public.floor_fixture_kind as enum ('tv', 'bar', 'entrance', 'restroom');

create table public.floor_fixtures (
  id uuid primary key default gen_random_uuid(),
  venue_id uuid not null references public.venues (id) on delete cascade,
  kind public.floor_fixture_kind not null,
  pos_x integer not null check (pos_x between 0 and 1000),
  pos_y integer not null check (pos_y between 0 and 700),
  width integer not null check (width between 16 and 400),
  height integer not null check (height between 16 and 400),
  rotation integer not null default 0 check (rotation between 0 and 359),
  zone public.table_zone not null default 'indoor',
  created_at timestamptz not null default now()
);
alter table public.floor_fixtures enable row level security;
create index floor_fixtures_venue_id_idx on public.floor_fixtures (venue_id);

create policy "floor fixtures are public for active venues" on public.floor_fixtures
  for select to anon, authenticated
  using (
    exists (select 1 from public.venues v where v.id = venue_id and v.is_active)
    or private.owns_venue(venue_id)
  );

create policy "owners add floor fixtures" on public.floor_fixtures
  for insert to authenticated
  with check (private.owns_venue(venue_id));

create policy "owners edit floor fixtures" on public.floor_fixtures
  for update to authenticated
  using (private.owns_venue(venue_id))
  with check (private.owns_venue(venue_id));

create policy "owners remove floor fixtures" on public.floor_fixtures
  for delete to authenticated
  using (private.owns_venue(venue_id));

grant select on public.floor_fixtures to anon, authenticated;
grant insert, update, delete on public.floor_fixtures to authenticated;

create trigger floor_fixtures_broadcast
  after insert or update or delete on public.floor_fixtures
  for each row execute function private.broadcast_floor_change();
