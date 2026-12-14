"use client";

import { useCallback, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ReceiptText } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { useLiveRefresh } from "@/hooks/use-live-refresh";
import { formatMoney } from "@/lib/money";
import type { CustomerBill } from "@/lib/types";

/**
 * Wherever the guest is in the app, a bill sent by the waiter pops up within a moment.
 */
export function BillWatcher({ userId }: { userId: string }) {
  const pathname = usePathname();
  const [bill, setBill] = useState<CustomerBill | null>(null);

  const load = useCallback(async () => {
    const { data } = await createClient().rpc("get_my_bills");
    setBill(data?.find((item) => item.status === "requested") ?? null);
  }, []);

  useLiveRefresh(`user:${userId}`, load, { events: ["bill_changed", "visibility", "poll"], initKey: userId });

  if (!bill || pathname === `/reservations/${bill.reservation_id}`) return null;

  // Rendered on <body>: the header this component lives in uses backdrop-filter, which would
  // otherwise become the containing block for fixed positioning.
  return createPortal(
    <div className="animate-sheet-up fixed inset-x-3 bottom-20 z-40 mx-auto max-w-md sm:bottom-6" role="status">
      <Link
        href={`/reservations/${bill.reservation_id}`}
        className="animate-pulse-ring flex items-center gap-3 rounded-2xl bg-slate-900 p-4 text-white shadow-xl"
      >
        <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-brand-600">
          <ReceiptText className="size-5" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-semibold">Your bill is ready</span>
          <span className="block text-sm text-slate-300">{formatMoney(bill.bill_amount)} · tap to pay</span>
        </span>
        <span className="rounded-lg bg-white px-3 py-1.5 text-sm font-semibold text-slate-900">Pay</span>
      </Link>
    </div>,
    document.body,
  );
}
