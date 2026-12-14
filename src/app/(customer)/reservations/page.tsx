import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { CalendarPlus, ChevronRight } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { requireUser } from "@/lib/auth";
import { fetchCustomerReservations, type CustomerReservation } from "@/lib/queries";
import { pendingFeedback } from "@/lib/feedback";
import { DEFAULT_TIMEZONE, formatDateTime } from "@/lib/time";
import { buttonClass } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState, PageHeader, Skeleton } from "@/components/ui/misc";
import { FeedbackPrompts } from "@/components/customer/feedback-prompts";
import { ReservationStatusBadge } from "@/components/customer/reservation-status";

export const metadata: Metadata = { title: "My bookings" };

function ReservationRow({ reservation }: { reservation: CustomerReservation }) {
  return (
    <li>
      <Link
        href={`/reservations/${reservation.id}`}
        className="flex items-center gap-4 px-5 py-4 transition-colors hover:bg-slate-50"
      >
        <div className="min-w-0 flex-1">
          <p className="truncate font-semibold text-slate-900">{reservation.venue?.name ?? "Venue"}</p>
          <p className="mt-0.5 text-sm text-slate-500">
            {formatDateTime(reservation.reservation_time, reservation.venue?.timezone ?? DEFAULT_TIMEZONE)} ·{" "}
            {reservation.party_size} {reservation.party_size === 1 ? "guest" : "guests"}
            {reservation.table && ` · Table ${reservation.table.table_number}`}
          </p>
        </div>
        <ReservationStatusBadge status={reservation.status} disputed={reservation.customer_verified_visit === true} />
        <ChevronRight className="size-4 shrink-0 text-slate-400" />
      </Link>
    </li>
  );
}

async function ReservationList() {
  const user = await requireUser("/reservations");
  const supabase = await createClient();
  const reservations = await fetchCustomerReservations(supabase, user.id);

  if (reservations.length === 0) {
    return (
      <Card>
        <EmptyState
          icon={<CalendarPlus className="size-6" />}
          title="No bookings yet"
          description="Pick a venue, choose your table on the floor plan and you're set."
          action={
            <Link href="/" className={buttonClass()}>
              Find a table
            </Link>
          }
        />
      </Card>
    );
  }

  const active = reservations
    .filter((reservation) => reservation.status === "confirmed" || reservation.status === "seated")
    .reverse();
  const past = reservations.filter((reservation) => !active.includes(reservation));
  const pending = pendingFeedback(reservations, new Date());

  return (
    <div className="space-y-8">
      {pending.length > 0 && <FeedbackPrompts reservations={pending} />}

      {active.length > 0 && (
        <section aria-labelledby="upcoming-heading">
          <h2 id="upcoming-heading" className="mb-3 text-sm font-semibold tracking-wide text-slate-500 uppercase">
            Upcoming
          </h2>
          <Card>
            <ul className="divide-y divide-slate-100">
              {active.map((reservation) => (
                <ReservationRow key={reservation.id} reservation={reservation} />
              ))}
            </ul>
          </Card>
        </section>
      )}

      {past.length > 0 && (
        <section aria-labelledby="past-heading">
          <h2 id="past-heading" className="mb-3 text-sm font-semibold tracking-wide text-slate-500 uppercase">
            Past
          </h2>
          <Card>
            <ul className="divide-y divide-slate-100">
              {past.map((reservation) => (
                <ReservationRow key={reservation.id} reservation={reservation} />
              ))}
            </ul>
          </Card>
        </section>
      )}
    </div>
  );
}

export default function ReservationsPage() {
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title="My bookings" description="Your tables, bills and visit history." />
      <Suspense fallback={<Skeleton className="h-64" />}>
        <ReservationList />
      </Suspense>
    </div>
  );
}
