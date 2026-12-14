import type { CustomerReservation } from "@/lib/queries";
import { dateInTz, DEFAULT_TIMEZONE } from "@/lib/time";

/**
 * Visits that ended on an earlier day (venue local time) and that the guest has not answered
 * for yet. These trigger the automatic "How was your visit?" prompt.
 */
export function pendingFeedback(reservations: CustomerReservation[], now: Date): CustomerReservation[] {
  return reservations.filter((reservation) => {
    if (reservation.customer_responded_at) return false;
    if (reservation.status !== "completed" && reservation.status !== "no_show") return false;
    const timeZone = reservation.venue?.timezone ?? DEFAULT_TIMEZONE;
    return dateInTz(new Date(reservation.reservation_time), timeZone) < dateInTz(now, timeZone);
  });
}
