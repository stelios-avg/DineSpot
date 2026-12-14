"use client";

import { useCallback, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, CalendarDays, CheckCircle2, Clock, MapPin, ReceiptText, Users } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { useLiveRefresh } from "@/hooks/use-live-refresh";
import { useNow } from "@/hooks/use-now";
import { errorMessage } from "@/lib/errors";
import { formatMoney } from "@/lib/money";
import { fetchCustomerReservation, type CustomerReservation } from "@/lib/queries";
import { DEFAULT_TIMEZONE, formatDateTime, timeInTz } from "@/lib/time";
import type { CustomerBill } from "@/lib/types";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { FormError, FormNotice } from "@/components/ui/field";
import { Modal } from "@/components/ui/modal";
import { Spinner } from "@/components/ui/misc";
import { FeedbackCard } from "./feedback-prompts";
import { PaySheet } from "./pay-sheet";
import { ReservationStatusBadge } from "./reservation-status";

const METHOD_LABEL = { in_app: "Paid in the app", tap_to_pay: "Paid by card at the table", cash: "Paid at the venue" };

export function ReservationDetail({
  userId,
  initialReservation,
  initialBill,
  justBooked,
}: {
  userId: string;
  initialReservation: CustomerReservation;
  initialBill: CustomerBill | null;
  justBooked: boolean;
}) {
  const router = useRouter();
  const now = useNow();
  const [reservation, setReservation] = useState(initialReservation);
  const [bill, setBill] = useState(initialBill);
  const [payOpen, setPayOpen] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [cancelError, setCancelError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    const supabase = createClient();
    const [next, bills] = await Promise.all([
      fetchCustomerReservation(supabase, userId, initialReservation.id),
      supabase.rpc("get_my_bills"),
    ]);
    if (next) setReservation(next);
    if (!bills.error) setBill(bills.data.find((item) => item.reservation_id === initialReservation.id) ?? null);
  }, [userId, initialReservation.id]);

  useLiveRefresh(`user:${userId}`, refresh, { pollMs: 20_000 });

  const timeZone = reservation.venue?.timezone ?? DEFAULT_TIMEZONE;
  const startsAt = new Date(reservation.reservation_time);
  const billDue = bill?.status === "requested";
  const canCancel = reservation.status === "confirmed" && startsAt.getTime() > now.getTime();
  const awaitingFeedback =
    (reservation.status === "completed" || reservation.status === "no_show") && !reservation.customer_responded_at;

  async function cancelBooking() {
    setCancelling(true);
    setCancelError(null);
    const { error } = await createClient().rpc("cancel_reservation", { p_reservation_id: reservation.id });
    setCancelling(false);
    if (error) {
      setCancelError(errorMessage(error));
      return;
    }
    setCancelOpen(false);
    await refresh();
    router.refresh();
  }

  return (
    <div className="space-y-4">
      <Link href="/reservations" className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-500 hover:text-slate-900">
        <ArrowLeft className="size-4" /> My bookings
      </Link>

      {justBooked && reservation.status === "confirmed" && (
        <FormNotice tone="success">
          <span className="flex items-center gap-2 font-medium">
            <CheckCircle2 className="size-4" /> Your table is booked. See you there.
          </span>
        </FormNotice>
      )}

      {billDue && bill && (
        <Card className="animate-sheet-up overflow-hidden ring-2 ring-brand-600" data-testid="bill-card">
          <div className="bg-brand-600 px-5 py-3 text-sm font-semibold text-white">
            <span className="flex items-center gap-2">
              <ReceiptText className="size-4" /> Your bill is ready
            </span>
          </div>
          <div className="p-5">
            <p className="text-sm text-slate-500">{reservation.venue?.name} sent your bill</p>
            <p className="mt-1 text-4xl font-semibold tracking-tight text-slate-900 tabular-nums">
              {formatMoney(bill.bill_amount)}
            </p>
            {bill.failure_reason && (
              <div className="mt-3">
                <FormError message={`${bill.failure_reason} Please try again.`} />
              </div>
            )}
            <Button block size="lg" className="mt-4" onClick={() => setPayOpen(true)}>
              Pay {formatMoney(bill.bill_amount)}
            </Button>
            <p className="mt-2 text-center text-xs text-slate-500">Apple Pay, Google Pay or card</p>
          </div>
        </Card>
      )}

      {bill?.status === "processing" && (
        <Card className="flex items-center gap-3 p-5">
          <Spinner />
          <div>
            <p className="font-semibold text-slate-900">Payment in progress</p>
            <p className="text-sm text-slate-500">{formatMoney(bill.bill_amount)} · this only takes a moment.</p>
          </div>
        </Card>
      )}

      {bill?.status === "paid" && (
        <Card className="p-5" data-testid="receipt-card">
          <div className="flex items-center gap-3">
            <span className="flex size-10 items-center justify-center rounded-full bg-emerald-100 text-emerald-700">
              <CheckCircle2 className="size-5" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="font-semibold text-slate-900">{METHOD_LABEL[bill.payment_method]}</p>
              <p className="text-sm text-slate-500">{bill.paid_at ? formatDateTime(bill.paid_at, timeZone) : ""}</p>
            </div>
            <p className="text-xl font-semibold text-slate-900 tabular-nums">{formatMoney(bill.bill_amount)}</p>
          </div>
        </Card>
      )}

      <Card className="p-5">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-xl font-semibold tracking-tight text-slate-900">{reservation.venue?.name}</h1>
            <p className="mt-1 flex items-center gap-1.5 text-sm text-slate-500">
              <MapPin className="size-4 shrink-0" />
              {reservation.venue?.address}, {reservation.venue?.city}
            </p>
          </div>
          <ReservationStatusBadge status={reservation.status} disputed={reservation.customer_verified_visit === true} />
        </div>

        <dl className="mt-5 grid grid-cols-2 gap-3 text-sm">
          <div className="rounded-xl bg-slate-50 p-3">
            <dt className="flex items-center gap-1.5 text-xs text-slate-500">
              <CalendarDays className="size-3.5" /> When
            </dt>
            <dd className="mt-1 font-semibold text-slate-900">{formatDateTime(reservation.reservation_time, timeZone)}</dd>
          </div>
          <div className="rounded-xl bg-slate-50 p-3">
            <dt className="flex items-center gap-1.5 text-xs text-slate-500">
              <Clock className="size-3.5" /> Table held until
            </dt>
            <dd className="mt-1 font-semibold text-slate-900">{timeInTz(reservation.end_time, timeZone)}</dd>
          </div>
          <div className="rounded-xl bg-slate-50 p-3">
            <dt className="flex items-center gap-1.5 text-xs text-slate-500">
              <Users className="size-3.5" /> Guests
            </dt>
            <dd className="mt-1 font-semibold text-slate-900">{reservation.party_size}</dd>
          </div>
          <div className="rounded-xl bg-slate-50 p-3">
            <dt className="text-xs text-slate-500">Table</dt>
            <dd className="mt-1 font-semibold text-slate-900">
              {reservation.table
                ? `${reservation.table.table_number} · ${reservation.table.zone === "indoor" ? "Indoor" : "Outdoor"}`
                : "Assigned on arrival"}
            </dd>
          </div>
        </dl>

        {reservation.notes && (
          <p className="mt-3 rounded-xl bg-slate-50 p-3 text-sm text-slate-600">
            <span className="font-medium text-slate-900">Your note:</span> {reservation.notes}
          </p>
        )}

        {reservation.status === "seated" && !bill && (
          <p className="mt-4 rounded-xl bg-brand-50 px-3.5 py-2.5 text-sm text-brand-700 ring-1 ring-brand-200 ring-inset">
            Enjoy your meal. When you ask for the bill it will appear right here, ready to pay.
          </p>
        )}

        {canCancel && (
          <Button variant="secondary" block className="mt-4" onClick={() => setCancelOpen(true)}>
            Cancel booking
          </Button>
        )}
      </Card>

      {awaitingFeedback && <FeedbackCard reservation={reservation} onAnswered={refresh} />}

      {reservation.customer_responded_at && (
        <Card className="p-5 text-sm text-slate-600">
          <p className="font-semibold text-slate-900">Thanks for letting us know</p>
          <p className="mt-1">
            {reservation.status === "no_show" && reservation.customer_verified_visit
              ? "You told us you were there. We've flagged the venue's no-show report for review."
              : reservation.customer_verified_visit
                ? `You confirmed your visit${reservation.feedback_rating ? ` and rated it ${reservation.feedback_rating}/5` : ""}.`
                : "You told us you didn't attend this booking."}
          </p>
        </Card>
      )}

      {bill && billDue && (
        <PaySheet
          open={payOpen}
          onClose={() => setPayOpen(false)}
          transactionId={bill.transaction_id}
          amount={bill.bill_amount}
          venueName={reservation.venue?.name ?? "the venue"}
          onPaid={refresh}
        />
      )}

      <Modal open={cancelOpen} onClose={() => !cancelling && setCancelOpen(false)} title="Cancel this booking?">
        <p className="text-sm text-slate-600">
          Your table at {reservation.venue?.name} will be released for other guests. This can&apos;t be undone.
        </p>
        <div className="mt-3">
          <FormError message={cancelError} />
        </div>
        <div className="mt-4 flex gap-2">
          <Button variant="secondary" block onClick={() => setCancelOpen(false)} disabled={cancelling}>
            Keep booking
          </Button>
          <Button variant="danger" block loading={cancelling} onClick={cancelBooking}>
            Cancel booking
          </Button>
        </div>
      </Modal>
    </div>
  );
}
