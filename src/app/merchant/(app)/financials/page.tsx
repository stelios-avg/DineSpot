import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { getMerchantContext } from "@/lib/merchant";
import { cn } from "@/lib/cn";
import { formatMoney } from "@/lib/money";
import { formatDateTime, formatShortDate } from "@/lib/time";
import type { MerchantFinancials } from "@/lib/types";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import { Card, CardHeader, Stat } from "@/components/ui/card";
import { EmptyState, PageHeader, Skeleton } from "@/components/ui/misc";
import { DailyRevenueChart } from "@/components/merchant/daily-revenue-chart";
import { PayoutHistory } from "@/components/merchant/payout-history";

export const metadata: Metadata = { title: "Financials" };

const RANGES = [
  { days: 7, label: "7 days" },
  { days: 30, label: "30 days" },
  { days: 90, label: "90 days" },
];

const METHOD_LABEL = { in_app: "In-app", tap_to_pay: "Card reader", cash: "Cash / POS" } as const;
const METHOD_TONE: Record<keyof typeof METHOD_LABEL, BadgeTone> = { in_app: "violet", tap_to_pay: "blue", cash: "slate" };

const LEDGER_LABEL = {
  cash_commission_accrued: "Commission on a cash bill",
  netted_from_digital_payment: "Settled from a card payment",
  monthly_billing_collected: "Collected by month-end billing",
} as const;

const INVOICE_TONE: Record<string, BadgeTone> = { paid: "green", processing: "amber", failed: "red" };

async function Report({ searchParams }: Pick<PageProps<"/merchant/financials">, "searchParams">) {
  const query = await searchParams;
  const { venue, supabase } = await getMerchantContext("/merchant/financials");
  const days = RANGES.find((range) => String(range.days) === query.range)?.days ?? 30;
  const to = new Date();
  const from = new Date(to.getTime() - days * 86_400_000);

  const [financials, account, transactions, ledger, invoices] = await Promise.all([
    supabase.rpc("merchant_financials", { p_venue_id: venue.id, p_from: from.toISOString(), p_to: to.toISOString() }),
    supabase.rpc("get_venue_account", { p_venue_id: venue.id }),
    supabase
      .from("transactions")
      .select("*, reservation:reservations(is_walk_in, table:floor_tables(table_number))")
      .eq("venue_id", venue.id)
      .eq("status", "paid")
      .order("paid_at", { ascending: false })
      .limit(40),
    supabase
      .from("commission_ledger")
      .select("*")
      .eq("venue_id", venue.id)
      .order("id", { ascending: false })
      .limit(25),
    supabase
      .from("commission_invoices")
      .select("*")
      .eq("venue_id", venue.id)
      .order("created_at", { ascending: false })
      .limit(12),
  ]);
  if (financials.error) throw financials.error;

  const report = financials.data as unknown as MerchantFinancials;
  const venueAccount = account.data?.[0];
  const owed = venueAccount?.unpaid_cash_commission ?? 0;
  const netToBank = report.daily.reduce((sum, day) => sum + day.net_digital_transfer, 0);
  const { totals, bookings } = report;

  return (
    <>
      <div className="mb-5 inline-flex rounded-xl bg-slate-100 p-1" role="tablist" aria-label="Period">
        {RANGES.map((range) => (
          <Link
            key={range.days}
            href={`/merchant/financials?range=${range.days}`}
            role="tab"
            aria-selected={range.days === days}
            className={cn(
              "rounded-lg px-3.5 py-1.5 text-sm font-medium",
              range.days === days ? "bg-white text-slate-900 shadow-sm" : "text-slate-500 hover:text-slate-700",
            )}
          >
            Last {range.label}
          </Link>
        ))}
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Stat
          label="Total bookings"
          value={bookings.app_bookings}
          hint={`${bookings.completed} completed · ${bookings.no_shows} no-shows · ${bookings.walk_ins} walk-ins`}
        />
        <Stat
          label="Revenue"
          value={formatMoney(totals.revenue)}
          hint={`${formatMoney(totals.digital_revenue)} card · ${formatMoney(totals.cash_revenue)} cash`}
        />
        <Stat
          label="Platform fees (2%)"
          value={formatMoney(totals.platform_fees)}
          hint={`${formatMoney(totals.platform_fees_digital)} deducted from card payments · ${formatMoney(totals.platform_fees_cash)} on cash bills`}
        />
        <Stat
          label="Cash commission balance"
          value={formatMoney(owed)}
          tone={owed > 0 ? "warning" : "success"}
          hint={
            owed > 0
              ? "Settled automatically from your next card payments, or billed at month end."
              : "Nothing owed. You're all settled."
          }
        />
      </div>

      <div className="mt-4 grid gap-4 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <Card>
          <CardHeader
            title="Daily revenue"
            description={`${totals.paid_bills} paid bills · ${formatMoney(netToBank)} paid out to your bank from card payments`}
          />
          <div className="p-5">
            <DailyRevenueChart days={report.daily} />
          </div>
        </Card>

        <Card>
          <CardHeader title="Bank payouts" description="Your latest daily SEPA transfers from Stripe to your IBAN" />
          <PayoutHistory venueId={venue.id} />
        </Card>
      </div>

      <Card className="mt-4">
        <CardHeader title="Recent bills" description="How each table was closed and what DineSpot kept" />
        {transactions.data?.length ? (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[640px] text-left text-sm">
              <thead className="border-y border-slate-100 bg-slate-50 text-xs text-slate-500 uppercase">
                <tr>
                  <th className="px-5 py-2.5 font-medium">Paid</th>
                  <th className="px-3 py-2.5 font-medium">Table</th>
                  <th className="px-3 py-2.5 font-medium">Method</th>
                  <th className="px-3 py-2.5 text-right font-medium">Bill</th>
                  <th className="px-3 py-2.5 text-right font-medium">2% fee</th>
                  <th className="px-3 py-2.5 text-right font-medium">Cash commission settled</th>
                  <th className="px-5 py-2.5 text-right font-medium">To your bank</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {transactions.data.map((transaction) => {
                  const digital = transaction.payment_method !== "cash";
                  const net =
                    transaction.bill_amount -
                    transaction.platform_fee_2_percent -
                    transaction.netted_cash_fee -
                    transaction.processing_fee_passthrough;
                  return (
                    <tr key={transaction.id}>
                      <td className="px-5 py-3 whitespace-nowrap text-slate-600">
                        {transaction.paid_at ? formatDateTime(transaction.paid_at, venue.timezone) : ""}
                      </td>
                      <td className="px-3 py-3 text-slate-900">
                        {transaction.reservation?.table?.table_number ?? ""}
                        {transaction.reservation?.is_walk_in && <span className="ml-1.5 text-xs text-slate-400">walk-in</span>}
                      </td>
                      <td className="px-3 py-3">
                        <Badge tone={METHOD_TONE[transaction.payment_method]}>{METHOD_LABEL[transaction.payment_method]}</Badge>
                      </td>
                      <td className="px-3 py-3 text-right font-medium text-slate-900 tabular-nums">
                        {formatMoney(transaction.bill_amount)}
                      </td>
                      <td className="px-3 py-3 text-right text-slate-600 tabular-nums">
                        {formatMoney(transaction.platform_fee_2_percent)}
                        {!digital && transaction.platform_fee_2_percent > 0 && (
                          <span className="block text-xs text-amber-700">added to balance</span>
                        )}
                      </td>
                      <td className="px-3 py-3 text-right text-slate-600 tabular-nums">
                        {transaction.netted_cash_fee > 0 ? formatMoney(transaction.netted_cash_fee) : ""}
                      </td>
                      <td className="px-5 py-3 text-right font-medium text-slate-900 tabular-nums">
                        {digital ? formatMoney(net) : <span className="font-normal text-slate-400">kept in cash</span>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyState title="No paid bills yet" description="Bills appear here as soon as you close a table." />
        )}
      </Card>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader
            title="Cash commission ledger"
            description={
              venueAccount?.billing_payment_method_label
                ? `Month-end fallback: ${venueAccount.billing_payment_method_label}`
                : "Add a SEPA mandate or card in Settings for month-end billing"
            }
          />
          {ledger.data?.length ? (
            <ul className="mt-3 divide-y divide-slate-100">
              {ledger.data.map((entry) => (
                <li key={entry.id} className="flex items-center gap-3 px-5 py-3 text-sm">
                  <div className="min-w-0 flex-1">
                    <p className="font-medium text-slate-900">{LEDGER_LABEL[entry.entry_type]}</p>
                    <p className="text-xs text-slate-500">{formatDateTime(entry.created_at, venue.timezone)}</p>
                  </div>
                  <p className={cn("font-semibold tabular-nums", entry.amount > 0 ? "text-amber-700" : "text-emerald-700")}>
                    {entry.amount > 0 ? "+" : "−"}
                    {formatMoney(Math.abs(entry.amount))}
                  </p>
                  <p className="w-24 text-right text-xs text-slate-500 tabular-nums">
                    Balance {formatMoney(entry.balance_after)}
                  </p>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState title="No cash commission yet" description="Commission on cash bills is tracked here." />
          )}
        </Card>

        <Card>
          <CardHeader title="Month-end commission billing" description="Charged only if a balance is left at month end" />
          {invoices.data?.length ? (
            <ul className="mt-3 divide-y divide-slate-100">
              {invoices.data.map((invoice) => (
                <li key={invoice.id} className="flex items-center gap-3 px-5 py-3 text-sm">
                  <div className="min-w-0 flex-1">
                    <p className="font-medium text-slate-900">
                      {formatShortDate(`${invoice.period_start}T12:00:00Z`, "UTC")} –{" "}
                      {formatShortDate(`${invoice.period_end}T12:00:00Z`, "UTC")}
                    </p>
                    {invoice.failure_reason && invoice.status === "failed" && (
                      <p className="text-xs text-rose-600">{invoice.failure_reason}</p>
                    )}
                  </div>
                  <p className="font-semibold text-slate-900 tabular-nums">{formatMoney(invoice.amount)}</p>
                  <Badge tone={INVOICE_TONE[invoice.status] ?? "slate"}>{invoice.status}</Badge>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState title="No month-end charges" description="Your balance has always been settled by card payments." />
          )}
        </Card>
      </div>
    </>
  );
}

export default function FinancialsPage({ searchParams }: PageProps<"/merchant/financials">) {
  return (
    <div>
      <PageHeader title="Financials & payouts" description="Bookings, revenue, platform fees and bank payouts." />
      <Suspense
        fallback={
          <div className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              {Array.from({ length: 4 }, (_, i) => (
                <Skeleton key={i} className="h-28" />
              ))}
            </div>
            <Skeleton className="h-72" />
          </div>
        }
      >
        <Report searchParams={searchParams} />
      </Suspense>
    </div>
  );
}
