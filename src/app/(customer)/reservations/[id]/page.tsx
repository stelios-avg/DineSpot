import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { requireUser } from "@/lib/auth";
import { fetchCustomerReservation } from "@/lib/queries";
import { Skeleton } from "@/components/ui/misc";
import { ReservationDetail } from "@/components/customer/reservation-detail";

export const metadata: Metadata = { title: "Your booking" };

async function Content({ params, searchParams }: Pick<PageProps<"/reservations/[id]">, "params" | "searchParams">) {
  const [{ id }, query] = await Promise.all([params, searchParams]);
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();

  const user = await requireUser(`/reservations/${id}`);
  const supabase = await createClient();
  const [reservation, bills] = await Promise.all([
    fetchCustomerReservation(supabase, user.id, id),
    supabase.rpc("get_my_bills"),
  ]);
  if (!reservation) notFound();

  return (
    <ReservationDetail
      userId={user.id}
      initialReservation={reservation}
      initialBill={bills.data?.find((bill) => bill.reservation_id === id) ?? null}
      justBooked={query.booked === "1"}
    />
  );
}

export default function ReservationPage({ params, searchParams }: PageProps<"/reservations/[id]">) {
  return (
    <div className="mx-auto max-w-xl">
      <Suspense fallback={<Skeleton className="h-96" />}>
        <Content params={params} searchParams={searchParams} />
      </Suspense>
    </div>
  );
}
