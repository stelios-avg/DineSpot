import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { CalendarX, ChevronLeft, ChevronRight, Star } from "lucide-react";
import { getMerchantContext } from "@/lib/merchant";
import { formatMoney } from "@/lib/money";
import { MonthCalendar } from "@/components/merchant/month-calendar";
import { addDays, dateInTz, formatDateLabel, isValidIsoDate, shiftMonth, timeInTz, zonedDayRange, zonedTimeToUtc } from "@/lib/time";
import { Badge } from "@/components/ui/badge";
import { buttonClass } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState, PageHeader, Skeleton } from "@/components/ui/misc";
import { ReservationStatusBadge } from "@/components/customer/reservation-status";

export const metadata: Metadata = { title: "Reservations" };

async function DayList({ searchParams }: Pick<PageProps<"/merchant/reservations">, "searchParams">) {
  const query = await searchParams;
  const { venue, supabase } = await getMerchantContext("/merchant/reservations");
  const today = dateInTz(new Date(), venue.timezone);
  const date = typeof query.date === "string" && isValidIsoDate(query.date) ? query.date : today;
  const { from, to } = zonedDayRange(date, venue.timezone);

  const { data: reservations, error } = await supabase
    .from("reservations")
    .select(
      "*, customer:users(name, phone, no_show_count), table:floor_tables(table_number, zone), transactions(bill_amount, payment_method, status)",
    )
    .eq("venue_id", venue.id)
    .gte("reservation_time", from)
    .lt("reservation_time", to)
    .order("reservation_time");
  if (error) throw error;

  const live = reservations.filter((reservation) => reservation.status !== "cancelled");
  const covers = live.reduce((sum, reservation) => sum + reservation.party_size, 0);
  const [year, month] = date.split("-");
  const monthStart = `${year}-${month}-01`;
  const monthFrom = zonedTimeToUtc(monthStart, "00:00", venue.timezone).toISOString();
  const monthTo = zonedTimeToUtc(shiftMonth(monthStart, 1), "00:00", venue.timezone).toISOString();
  const { data: monthRows, error: monthError } = await supabase
    .from("reservations")
    .select("reservation_time, status")
    .eq("venue_id", venue.id)
    .gte("reservation_time", monthFrom)
    .lt("reservation_time", monthTo);
  if (monthError) throw monthError;
  const counts: Record<string, number> = {};
  for (const row of monthRows ?? []) {
    if (row.status === "cancelled") continue;
    const day = dateInTz(new Date(row.reservation_time), venue.timezone);
    counts[day] = (counts[day] ?? 0) + 1;
  }

  return (
    <>
      <MonthCalendar selected={date} today={today} counts={counts} />
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Link
            href={`/merchant/reservations?date=${addDays(date, -1)}`}
            className={buttonClass({ variant: "secondary", size: "sm" })}
            aria-label="Previous day"
          >
            <ChevronLeft className="size-4" />
          </Link>
          <p className="min-w-32 text-center text-base font-semibold text-slate-900">{formatDateLabel(date, today)}</p>
          <Link
            href={`/merchant/reservations?date=${addDays(date, 1)}`}
            className={buttonClass({ variant: "secondary", size: "sm" })}
            aria-label="Next day"
          >
            <ChevronRight className="size-4" />
          </Link>
          {date !== today && (
            <Link href="/merchant/reservations" className={buttonClass({ variant: "ghost", size: "sm" })}>
              Today
            </Link>
          )}
        </div>
        <p className="text-sm text-slate-500">
          {live.length} {live.length === 1 ? "party" : "parties"} · {covers} covers
        </p>
      </div>

      <Card>
        {reservations.length === 0 ? (
          <EmptyState icon={<CalendarX className="size-6" />} title="Nothing booked" description="No reservations or walk-ins on this day." />
        ) : (
          <ul className="divide-y divide-slate-100">
            {reservations.map((reservation) => {
              const paid = reservation.transactions.find((transaction) => transaction.status === "paid");
              const name = reservation.is_walk_in
                ? reservation.guest_name || "Walk-in"
                : (reservation.customer?.name ?? reservation.guest_name ?? "Guest");
              const phone = reservation.customer?.phone ?? reservation.guest_phone;
              return (
                <li key={reservation.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-4">
                  <p className="w-14 text-base font-semibold text-slate-900 tabular-nums">
                    {timeInTz(reservation.reservation_time, venue.timezone)}
                  </p>
                  <div className="min-w-40 flex-1">
                    <p className="font-medium text-slate-900">{name}</p>
                    <p className="text-sm text-slate-500">
                      {reservation.party_size} {reservation.party_size === 1 ? "guest" : "guests"} · Table{" "}
                      {reservation.table?.table_number ?? "?"}
                      {phone && ` · ${phone}`}
                    </p>
                    {reservation.notes && <p className="mt-0.5 text-sm text-slate-600">“{reservation.notes}”</p>}
                  </div>
                  <div className="flex flex-wrap items-center justify-end gap-2">
                    {reservation.is_walk_in && <Badge tone="slate">Walk-in</Badge>}
                    {reservation.status === "no_show" && reservation.customer_verified_visit === true && (
                      <Badge tone="amber">Guest disputes no-show</Badge>
                    )}
                    {reservation.status === "completed" && reservation.customer_verified_visit === true && (
                      <Badge tone="green">
                        Visit confirmed
                        {reservation.feedback_rating && (
                          <>
                            {" · "}
                            {reservation.feedback_rating}
                            <Star className="size-3 fill-current" />
                          </>
                        )}
                      </Badge>
                    )}
                    {paid && (
                      <span className="text-sm font-semibold text-slate-900 tabular-nums">
                        {formatMoney(paid.bill_amount)}
                      </span>
                    )}
                    <ReservationStatusBadge status={reservation.status} disputed={reservation.customer_verified_visit === true} />
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </Card>
    </>
  );
}

export default function MerchantReservationsPage({ searchParams }: PageProps<"/merchant/reservations">) {
  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader
        title="Reservations"
        description="Every booking and walk-in by day. Seat, close and manage tables from the live floor."
      />
      <Suspense fallback={<Skeleton className="h-96" />}>
        <DayList searchParams={searchParams} />
      </Suspense>
    </div>
  );
}
