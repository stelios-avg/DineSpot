import type { BoardReservation } from "@/lib/queries";
import type { FloorTable, Transaction } from "@/lib/types";

/** A table turns yellow this long before its next booking; until then it can take a walk-in. */
export const HOLD_MINUTES = 60;
/** After this long without being seated, a booking is shown as late. */
export const LATE_MINUTES = 15;

export function boardWindow(now: Date): { from: string; to: string } {
  return {
    from: new Date(now.getTime() - 12 * 3_600_000).toISOString(),
    to: new Date(now.getTime() + 18 * 3_600_000).toISOString(),
  };
}

export type TableState =
  | {
      status: "occupied";
      reservation: BoardReservation;
      /** The bill that is out for payment, if any. */
      bill: Transaction | null;
      lastFailure: Transaction | null;
      next: BoardReservation | null;
    }
  | { status: "reserved"; reservation: BoardReservation; late: boolean }
  | { status: "available"; next: BoardReservation | null };

export function isLate(reservation: BoardReservation, now: Date): boolean {
  return (
    reservation.status === "confirmed" &&
    new Date(reservation.reservation_time).getTime() + LATE_MINUTES * 60_000 < now.getTime()
  );
}

/** What each table looks like right now on the staff board. */
export function tableStates(
  tables: FloorTable[],
  reservations: BoardReservation[],
  transactions: Transaction[],
  now: Date,
): Map<string, TableState> {
  const nowMs = now.getTime();
  const states = new Map<string, TableState>();

  for (const table of tables) {
    const own = reservations
      .filter((reservation) => reservation.table_id === table.id)
      .sort((a, b) => a.reservation_time.localeCompare(b.reservation_time));
    const upcoming = own.filter(
      (reservation) => reservation.status === "confirmed" && new Date(reservation.end_time).getTime() > nowMs,
    );
    const seated = own.find((reservation) => reservation.status === "seated");

    if (seated) {
      const bills = transactions
        .filter((transaction) => transaction.reservation_id === seated.id)
        .sort((a, b) => b.created_at.localeCompare(a.created_at));
      states.set(table.id, {
        status: "occupied",
        reservation: seated,
        bill: bills.find((bill) => bill.status === "requested" || bill.status === "processing") ?? null,
        lastFailure: bills[0]?.status === "failed" ? bills[0] : null,
        next: upcoming[0] ?? null,
      });
      continue;
    }

    const next = upcoming[0] ?? null;
    if (next && new Date(next.reservation_time).getTime() - nowMs <= HOLD_MINUTES * 60_000) {
      states.set(table.id, { status: "reserved", reservation: next, late: isLate(next, now) });
    } else {
      states.set(table.id, { status: "available", next });
    }
  }
  return states;
}

export function guestLabel(reservation: BoardReservation): string {
  if (reservation.is_walk_in) return reservation.guest_name?.trim() || "Walk-in";
  return reservation.customer?.name?.trim() || reservation.guest_name?.trim() || "Guest";
}
