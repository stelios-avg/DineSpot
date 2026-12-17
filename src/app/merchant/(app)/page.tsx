import { Suspense } from "react";
import type { Metadata } from "next";
import { getMerchantContext } from "@/lib/merchant";
import { boardWindow } from "@/lib/board";
import { paymentsMode } from "@/lib/payments/config";
import { fetchBoardReservations, fetchFloorFixtures, fetchFloorTables, fetchTransactionsForReservations } from "@/lib/queries";
import { Skeleton } from "@/components/ui/misc";
import { LiveBoard } from "@/components/merchant/live-board";

export const metadata: Metadata = { title: "Live floor" };

async function Board() {
  const { venue, supabase } = await getMerchantContext("/merchant");
  const { from, to } = boardWindow(new Date());
  const [tables, fixtures, reservations, account, readers] = await Promise.all([
    fetchFloorTables(supabase, venue.id),
    fetchFloorFixtures(supabase, venue.id),
    fetchBoardReservations(supabase, venue.id, from, to),
    supabase.rpc("get_venue_account", { p_venue_id: venue.id }),
    supabase.from("venue_terminal_readers").select("*").eq("venue_id", venue.id).order("created_at"),
  ]);
  const transactions = await fetchTransactionsForReservations(
    supabase,
    venue.id,
    reservations.map((reservation) => reservation.id),
  );
  if (!account.data?.[0]) throw new Error("Venue account could not be loaded.");

  return (
    <LiveBoard
      venue={venue}
      initialTables={tables}
      initialFixtures={fixtures}
      initialReservations={reservations}
      initialTransactions={transactions}
      initialAccount={account.data[0]}
      readers={readers.data ?? []}
      paymentsMode={paymentsMode()}
    />
  );
}

export default function LiveFloorPage() {
  return (
    <Suspense
      fallback={
        <div className="space-y-4">
          <Skeleton className="h-14 w-72" />
          <Skeleton className="h-[70dvh]" />
        </div>
      }
    >
      <Board />
    </Suspense>
  );
}
