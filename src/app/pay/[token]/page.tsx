import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { CheckCircle2 } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { paymentsMode } from "@/lib/payments/config";
import { formatMoney } from "@/lib/money";
import { Logo } from "@/components/logo";
import { Card } from "@/components/ui/card";
import { GuestPay } from "./guest-pay";

export const metadata: Metadata = { title: "Your bill" };

export default function GuestBillPage({ params }: PageProps<"/pay/[token]">) {
  return (
    <Suspense
      fallback={
        <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col justify-center px-4 py-10">
          <Logo href="/" />
          <Card className="mt-6 h-48 animate-pulse bg-slate-100" />
        </main>
      }
    >
      <GuestBill params={params} />
    </Suspense>
  );
}

async function GuestBill({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (!/^[0-9a-f]{32}$/.test(token)) notFound();

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("guest_bill", { p_token: token });
  const bill = data?.[0];
  if (error || !bill) notFound();

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col justify-center px-4 py-10">
      <Logo href="/" />
      <Card className="mt-6 p-6">
        <p className="text-sm text-slate-500">{bill.venue_name}</p>
        <h1 className="mt-1 text-2xl font-semibold text-slate-900">Table {bill.table_number}</h1>
        {bill.status === "paid" ? (
          <div className="mt-6 flex items-center gap-3" role="status">
            <CheckCircle2 className="size-8 text-emerald-600" />
            <div>
              <p className="font-semibold text-slate-900">Paid {formatMoney(bill.bill_amount)}</p>
              <p className="text-sm text-slate-500">You can leave whenever you like.</p>
            </div>
          </div>
        ) : bill.status === "requested" ? (
          <>
            <p className="mt-4 text-4xl font-semibold tracking-tight text-slate-900 tabular-nums">
              {formatMoney(bill.bill_amount)}
            </p>
            <GuestPay token={token} amount={bill.bill_amount} simulated={paymentsMode() === "simulated"} />
          </>
        ) : (
          <p className="mt-4 text-sm text-slate-500">This bill is no longer waiting for payment.</p>
        )}
      </Card>
    </main>
  );
}
