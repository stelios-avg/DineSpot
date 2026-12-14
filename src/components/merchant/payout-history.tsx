"use client";

import { useEffect, useState } from "react";
import { callApi } from "@/lib/api-client";
import { formatMoney } from "@/lib/money";
import { formatShortDate } from "@/lib/time";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import { EmptyState, Spinner } from "@/components/ui/misc";

type Payout = { id: string; amount: number; arrivalDate: string; status: string; simulated: boolean };

const TONE: Record<string, BadgeTone> = { paid: "green", in_transit: "blue", pending: "amber", failed: "red", canceled: "slate" };
const LABEL: Record<string, string> = {
  paid: "Paid",
  in_transit: "In transit",
  pending: "Pending",
  failed: "Failed",
  canceled: "Cancelled",
};

export function PayoutHistory({ venueId }: { venueId: string }) {
  const [payouts, setPayouts] = useState<Payout[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    callApi<{ payouts: Payout[] }>("/api/stripe/payouts", { venueId })
      .then((result) => !cancelled && setPayouts(result.payouts))
      .catch((cause: Error) => !cancelled && setError(cause.message));
    return () => {
      cancelled = true;
    };
  }, [venueId]);

  if (error) return <p className="px-5 py-6 text-sm text-rose-600">{error}</p>;
  if (!payouts) {
    return (
      <div className="flex justify-center py-10">
        <Spinner />
      </div>
    );
  }
  if (payouts.length === 0) {
    return <EmptyState title="No payouts yet" description="Card payments are paid out to your bank account daily." />;
  }

  return (
    <>
      {payouts[0].simulated && (
        <p className="mx-5 mt-3 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900 ring-1 ring-amber-200 ring-inset">
          Simulated payouts. Connect Stripe to see real bank transfers.
        </p>
      )}
      <ul className="mt-2 max-h-72 divide-y divide-slate-100 overflow-y-auto">
        {payouts.map((payout) => (
          <li key={payout.id} className="flex items-center gap-3 px-5 py-3 text-sm">
            <p className="min-w-0 flex-1 text-slate-600">{formatShortDate(`${payout.arrivalDate}T12:00:00Z`, "UTC")}</p>
            <p className="font-semibold text-slate-900 tabular-nums">{formatMoney(payout.amount)}</p>
            <Badge tone={TONE[payout.status] ?? "slate"}>{LABEL[payout.status] ?? payout.status}</Badge>
          </li>
        ))}
      </ul>
    </>
  );
}
