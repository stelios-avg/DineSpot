import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import type { ReservationStatus } from "@/lib/types";
import { ReservationStatusBadge } from "@/components/customer/reservation-status";
import { StaffCodeCell } from "@/components/admin/staff-code";
import { DeleteVenueButton } from "@/components/admin/delete-venue";
import { VenueActiveToggle } from "@/components/admin/venue-active-toggle";
import { Badge } from "@/components/ui/badge";
import { Card, CardHeader } from "@/components/ui/card";
import { PageHeader, Skeleton } from "@/components/ui/misc";

type ReservationRow = {
  id: string;
  status: ReservationStatus;
  reservation_time: string;
  party_size: number;
  is_walk_in: boolean;
  guest_name: string | null;
  customer_verified_visit: boolean | null;
  table: { table_number: string } | { table_number: string }[] | null;
  customer: { name: string } | { name: string }[] | null;
};

function one<T>(value: T | T[] | null | undefined): T | null {
  if (Array.isArray(value)) return value[0] ?? null;
  return value ?? null;
}

function when(iso: string, timeZone: string) {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone,
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(iso));
}

async function VenueControl({ params }: { params: Promise<{ id: string }> }) {
  await requireRole("super_admin", "/admin");
  const { id } = await params;
  const supabase = await createClient();
  const now = new Date().toISOString();

  const [venueResult, codesResult, upcomingResult, recentResult] = await Promise.all([
    supabase
      .from("venues")
      .select("id, name, category, city, address, timezone, is_active")
      .eq("id", id)
      .maybeSingle(),
    supabase.rpc("admin_staff_login_codes"),
    supabase
      .from("reservations")
      .select(
        "id, status, reservation_time, party_size, is_walk_in, guest_name, customer_verified_visit, table:floor_tables(table_number), customer:users(name)",
      )
      .eq("venue_id", id)
      .in("status", ["confirmed", "seated"])
      .order("reservation_time")
      .limit(30),
    supabase
      .from("reservations")
      .select(
        "id, status, reservation_time, party_size, is_walk_in, guest_name, customer_verified_visit, table:floor_tables(table_number), customer:users(name)",
      )
      .eq("venue_id", id)
      .in("status", ["completed", "no_show", "cancelled"])
      .order("reservation_time", { ascending: false })
      .limit(20),
  ]);

  if (venueResult.error) throw venueResult.error;
  if (!venueResult.data) notFound();
  if (codesResult.error) throw codesResult.error;
  if (upcomingResult.error) throw upcomingResult.error;
  if (recentResult.error) throw recentResult.error;

  const venue = venueResult.data;
  const code = codesResult.data.find((row) => row.venue_id === id)?.staff_login_code ?? "";
  const upcoming = (upcomingResult.data as ReservationRow[]).filter(
    (row) => row.status === "seated" || row.reservation_time >= now,
  );

  return (
    <>
      <PageHeader
        title={venue.name}
        description={`${venue.category} · ${venue.address}, ${venue.city}`}
        action={
          <Link href="/admin" className="text-sm font-semibold text-brand-600 hover:text-brand-700">
            All restaurants
          </Link>
        }
      />
      <div className="mb-4 flex flex-wrap items-center gap-3">
        {venue.is_active ? <Badge tone="green">Listed</Badge> : <Badge tone="red">Suspended</Badge>}
        <VenueActiveToggle venueId={venue.id} name={venue.name} isActive={venue.is_active} />
        <DeleteVenueButton venueId={venue.id} name={venue.name} redirectTo="/admin" />
        {code ? <StaffCodeCell venueId={venue.id} code={code} /> : null}
      </div>

      <Card>
        <CardHeader title="Reservations" description="Live bookings and the latest finished visits at this restaurant." />
        <ReservationTable rows={upcoming} timeZone={venue.timezone} empty="No one is booked or seated right now." />
      </Card>
      <Card className="mt-4">
        <CardHeader title="Recent visits" description="Completed, cancelled and no-show bookings." />
        <ReservationTable
          rows={recentResult.data as ReservationRow[]}
          timeZone={venue.timezone}
          empty="No finished visits yet."
        />
      </Card>
    </>
  );
}

function ReservationTable({
  rows,
  timeZone,
  empty,
}: {
  rows: ReservationRow[];
  timeZone: string;
  empty: string;
}) {
  if (rows.length === 0) return <p className="px-5 py-8 text-sm text-slate-500">{empty}</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[640px] text-left text-sm">
        <thead className="border-y border-slate-100 bg-slate-50 text-xs text-slate-500 uppercase">
          <tr>
            <th className="px-5 py-2.5 font-medium">When</th>
            <th className="px-3 py-2.5 font-medium">Guest</th>
            <th className="px-3 py-2.5 font-medium">Table</th>
            <th className="px-5 py-2.5 font-medium">Status</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {rows.map((row) => {
            const guest = one(row.customer)?.name ?? row.guest_name ?? (row.is_walk_in ? "Walk-in" : "Guest");
            const table = one(row.table)?.table_number;
            return (
              <tr key={row.id}>
                <td className="px-5 py-3 text-slate-900">{when(row.reservation_time, timeZone)}</td>
                <td className="px-3 py-3">
                  {guest}
                  <span className="block text-xs text-slate-500">{row.party_size} guests</span>
                </td>
                <td className="px-3 py-3">{table ? `Table ${table}` : "—"}</td>
                <td className="px-5 py-3">
                  <ReservationStatusBadge status={row.status} disputed={row.customer_verified_visit === true} />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export default function VenueControlPage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <Suspense fallback={<Skeleton className="h-[70dvh]" />}>
      <VenueControl params={params} />
    </Suspense>
  );
}
