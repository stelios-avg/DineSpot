import { io } from "next/cache";
import { Suspense } from "react";
import Link from "next/link";
import { MapPin, SearchX } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { getSessionUser } from "@/lib/auth";
import { fetchCustomerReservations } from "@/lib/queries";
import { CITIES, VENUE_CATEGORIES, type VenueSearchResult } from "@/lib/types";
import { dateInTz, DEFAULT_TIMEZONE, defaultSearchSlot, formatDateLabel, isValidIsoDate, isValidTime, trimSeconds } from "@/lib/time";
import { Badge } from "@/components/ui/badge";
import { EmptyState, Skeleton } from "@/components/ui/misc";
import { SearchFilters, type SearchState } from "@/components/customer/search-filters";
import { VenueCover } from "@/components/customer/venue-cover";
import { FeedbackPrompts } from "@/components/customer/feedback-prompts";
import { pendingFeedback } from "@/lib/feedback";

type RawParams = Record<string, string | string[] | undefined>;

function first(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value) ?? "";
}

function parseSearch(params: RawParams, now: Date): SearchState {
  const fallback = defaultSearchSlot(now);
  const today = dateInTz(now, DEFAULT_TIMEZONE);
  const date = first(params.date);
  const time = first(params.time);
  const party = Number.parseInt(first(params.party), 10);
  const city = first(params.city);
  const category = first(params.category);
  return {
    date: isValidIsoDate(date) && date >= today ? date : fallback.date,
    time: isValidTime(time) ? time : fallback.time,
    party: Number.isInteger(party) && party >= 1 && party <= 20 ? party : 2,
    city: (CITIES as readonly string[]).includes(city) ? city : "",
    category: (VENUE_CATEGORIES as readonly string[]).includes(category) ? category : "",
    q: first(params.q).slice(0, 60),
  };
}

function AvailabilityBadge({ venue }: { venue: VenueSearchResult }) {
  if (!venue.is_open_at_time) return <Badge tone="slate">Closed at this time</Badge>;
  if (venue.available_tables === 0) return <Badge tone="red">Fully booked</Badge>;
  return (
    <Badge tone="green">
      {venue.available_tables} {venue.available_tables === 1 ? "table" : "tables"} free
    </Badge>
  );
}

async function Results({ searchParams }: { searchParams: Promise<RawParams> }) {
  const params = await searchParams;
  // Availability depends on the current time, so this is always rendered per request.
  await io();
  const now = new Date();
  const state = parseSearch(params, now);
  const today = dateInTz(now, DEFAULT_TIMEZONE);

  const supabase = await createClient();
  const { data: venues, error } = await supabase.rpc("search_venues", {
    p_date: state.date,
    p_time: state.time,
    p_party_size: state.party,
    p_city: state.city || undefined,
    p_category: state.category || undefined,
    p_query: state.q || undefined,
  });

  const query = new URLSearchParams({ date: state.date, time: state.time, party: String(state.party) }).toString();

  return (
    <>
      <SearchFilters state={state} today={today} />

      <div className="mt-8 flex items-baseline justify-between">
        <h2 className="text-lg font-semibold text-slate-900">
          {formatDateLabel(state.date, today)} at {state.time} · {state.party} {state.party === 1 ? "guest" : "guests"}
        </h2>
        <p className="text-sm text-slate-500">{venues?.length ?? 0} venues</p>
      </div>

      {error ? (
        <EmptyState title="We couldn't load venues" description="Please refresh the page to try again." />
      ) : venues.length === 0 ? (
        <EmptyState
          icon={<SearchX className="size-6" />}
          title="No venues match"
          description="Try another area or cuisine."
        />
      ) : (
        <ul className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {venues.map((venue) => (
            <li key={venue.id}>
              <Link
                href={`/venues/${venue.id}?${query}`}
                className="group block overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-slate-200/70 transition-shadow hover:shadow-md"
              >
                <VenueCover
                  category={venue.category}
                  imageUrl={venue.cover_image_url}
                  name={venue.name}
                  className="h-36"
                />
                <div className="p-4">
                  <div className="flex items-start justify-between gap-3">
                    <h3 className="truncate text-base font-semibold text-slate-900 group-hover:text-brand-700">
                      {venue.name}
                    </h3>
                    <AvailabilityBadge venue={venue} />
                  </div>
                  <p className="mt-1 flex items-center gap-1 text-sm text-slate-500">
                    <MapPin className="size-3.5" />
                    {venue.category} · {venue.city}
                  </p>
                  <p className="mt-2 line-clamp-2 text-sm text-slate-600">{venue.description}</p>
                  <p className="mt-3 text-xs text-slate-400">
                    Open {trimSeconds(venue.opens_at)}–{trimSeconds(venue.closes_at)} · {venue.total_tables} tables
                  </p>
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

async function PendingFeedback() {
  const user = await getSessionUser();
  if (!user || user.role !== "customer") return null;
  const supabase = await createClient();
  const reservations = await fetchCustomerReservations(supabase, user.id);
  const pending = pendingFeedback(reservations, new Date());
  if (pending.length === 0) return null;
  return (
    <div className="mb-6">
      <FeedbackPrompts reservations={pending} />
    </div>
  );
}

function ResultsSkeleton() {
  return (
    <div className="space-y-4">
      <Skeleton className="h-28" />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {Array.from({ length: 6 }, (_, i) => (
          <Skeleton key={i} className="h-64" />
        ))}
      </div>
    </div>
  );
}

export default function HomePage({ searchParams }: PageProps<"/">) {
  return (
    <>
      <section className="mb-6">
        <h1 className="text-3xl font-semibold tracking-tight text-slate-900 sm:text-4xl">
          Book the exact table you want
        </h1>
        <p className="mt-2 max-w-2xl text-slate-600">
          See each venue&apos;s live floor plan, tap a table to reserve it for free, and pay the bill from your phone
          when you&apos;re done.
        </p>
      </section>

      <Suspense fallback={null}>
        <PendingFeedback />
      </Suspense>

      <Suspense fallback={<ResultsSkeleton />}>
        <Results searchParams={searchParams} />
      </Suspense>
    </>
  );
}
