import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getSessionUser } from "@/lib/auth";
import { fetchFloorFixtures, fetchFloorTables, fetchVenue } from "@/lib/queries";
import { dateInTz, defaultSearchSlot, isValidIsoDate, isValidTime } from "@/lib/time";
import { Skeleton } from "@/components/ui/misc";
import { VenueBooking } from "@/components/customer/venue-booking";

export const metadata: Metadata = { title: "Choose your table" };

async function VenueContent({ params, searchParams }: Pick<PageProps<"/venues/[id]">, "params" | "searchParams">) {
  const [{ id }, query] = await Promise.all([params, searchParams]);
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();

  const supabase = await createClient();
  const [venue, user] = await Promise.all([fetchVenue(supabase, id), getSessionUser()]);
  if (!venue) notFound();
  const [tables, fixtures] = await Promise.all([
    fetchFloorTables(supabase, venue.id),
    fetchFloorFixtures(supabase, venue.id),
  ]);

  const now = new Date();
  const fallback = defaultSearchSlot(now, venue.timezone);
  const today = dateInTz(now, venue.timezone);
  const date = typeof query.date === "string" && isValidIsoDate(query.date) && query.date >= today ? query.date : fallback.date;
  const time = typeof query.time === "string" && isValidTime(query.time) ? query.time : fallback.time;
  const party = Number.parseInt(typeof query.party === "string" ? query.party : "", 10);

  return (
    <VenueBooking
      venue={venue}
      initialTables={tables}
      initialFixtures={fixtures}
      initialDate={date}
      initialTime={time}
      initialParty={Number.isInteger(party) && party >= 1 && party <= 20 ? party : 2}
      isSignedIn={Boolean(user)}
    />
  );
}

export default function VenuePage({ params, searchParams }: PageProps<"/venues/[id]">) {
  return (
    <Suspense
      fallback={
        <div className="space-y-4">
          <Skeleton className="h-40" />
          <Skeleton className="h-16" />
          <Skeleton className="h-96" />
        </div>
      }
    >
      <VenueContent params={params} searchParams={searchParams} />
    </Suspense>
  );
}
