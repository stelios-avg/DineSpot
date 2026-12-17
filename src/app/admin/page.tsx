import { Suspense } from "react";
import Link from "next/link";
import { AlertTriangle, CheckCircle2 } from "lucide-react";
import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { formatMoney } from "@/lib/money";
import type { AdminOverview, AdminVenueStats } from "@/lib/types";
import { Badge } from "@/components/ui/badge";
import { Card, CardHeader, Stat } from "@/components/ui/card";
import { EmptyState, PageHeader, Skeleton } from "@/components/ui/misc";
import { PlatformSettingsForm } from "@/components/admin/platform-settings-form";
import { AddRestaurant } from "@/components/admin/add-restaurant";
import { StaffCodeCell } from "@/components/admin/staff-code";
import { DeleteVenueButton } from "@/components/admin/delete-venue";
import { VenueActiveToggle } from "@/components/admin/venue-active-toggle";

const percent = (value: number) => `${Math.round(value * 100)}%`;
const monthLabel = new Intl.DateTimeFormat("en-GB", { month: "short", year: "2-digit", timeZone: "UTC" });

function anomalies(venue: AdminVenueStats): string[] {
  const reasons: string[] = [];
  if (venue.flag_high_no_show_rate) {
    reasons.push(`No-show rate of ${percent(venue.no_show_rate)} (${venue.no_shows} no-shows reported)`);
  }
  if (venue.flag_low_average_bill) {
    reasons.push(
      `Average bill of ${formatMoney(venue.average_bill)} is far below the platform median of ${formatMoney(venue.platform_median_bill)}`,
    );
  }
  if (venue.flag_disputed_no_shows) {
    reasons.push(`${venue.disputed_no_shows} no-show report${venue.disputed_no_shows === 1 ? "" : "s"} disputed by guests`);
  }
  return reasons;
}

async function Dashboard() {
  await requireRole("super_admin", "/admin");
  const supabase = await createClient();
  const [overviewResult, venuesResult, settingsResult, codesResult] = await Promise.all([
    supabase.rpc("admin_overview"),
    supabase.rpc("admin_venue_stats"),
    supabase.from("platform_settings").select("*").single(),
    supabase.rpc("admin_staff_login_codes"),
  ]);
  if (overviewResult.error) throw overviewResult.error;
  if (venuesResult.error) throw venuesResult.error;
  if (settingsResult.error) throw settingsResult.error;
  if (codesResult.error) throw codesResult.error;
  const staffCodes = new Map(codesResult.data.map((row) => [row.venue_id, row.staff_login_code]));

  const overview = overviewResult.data as unknown as AdminOverview;
  const venues = [...venuesResult.data].sort((a, b) => b.gmv - a.gmv);
  const flagged = venues.filter((venue) => anomalies(venue).length > 0);
  const maxMonth = Math.max(...overview.monthly.map((month) => month.gmv), 1);

  return (
    <>
      <PageHeader
        title="All restaurants"
        description="Every venue, its login code, its reservations and what it owes. This is your control panel, separate from the restaurant sites."
      />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Stat
          label="Global GMV"
          value={formatMoney(overview.gmv)}
          hint={`${formatMoney(overview.digital_gmv)} card · ${formatMoney(overview.cash_gmv)} cash`}
        />
        <Stat
          label="Commission earned (2%)"
          value={formatMoney(overview.commission_earned)}
          tone="brand"
          hint={`${formatMoney(overview.commission_collected)} collected · ${formatMoney(overview.commission_outstanding)} owed by venues`}
        />
        <Stat
          label="Venues"
          value={`${overview.active_venues} active`}
          hint={`${overview.venues} onboarded · ${overview.stripe_connected_venues} with Stripe payouts live`}
        />
        <Stat
          label="No-shows"
          value={overview.app_bookings > 0 ? percent(overview.no_shows / overview.app_bookings) : "0%"}
          tone={overview.disputed_no_shows > 0 ? "warning" : "default"}
          hint={`${overview.no_shows} of ${overview.app_bookings} bookings · ${overview.disputed_no_shows} disputed by guests`}
        />
      </div>

      <div className="mt-4 grid gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <Card>
          <CardHeader
            title="Anomalies"
            description="Venues whose numbers suggest under-reported bills or false no-shows"
            action={flagged.length > 0 ? <Badge tone="red">{flagged.length} flagged</Badge> : undefined}
          />
          {flagged.length === 0 ? (
            <EmptyState
              icon={<CheckCircle2 className="size-6 text-emerald-600" />}
              title="Nothing unusual"
              description="No venue crosses the anomaly thresholds."
            />
          ) : (
            <ul className="mt-3 divide-y divide-slate-100">
              {flagged.map((venue) => (
                <li key={venue.venue_id} className="flex gap-3 px-5 py-4">
                  <AlertTriangle className="mt-0.5 size-5 shrink-0 text-amber-500" />
                  <div className="min-w-0">
                    <p className="font-semibold text-slate-900">
                      {venue.name} <span className="font-normal text-slate-500">· {venue.city}</span>
                    </p>
                    <ul className="mt-1 space-y-0.5 text-sm text-slate-600">
                      {anomalies(venue).map((reason) => (
                        <li key={reason}>{reason}</li>
                      ))}
                    </ul>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card>
          <CardHeader title="GMV by month" description="Paid bills across all venues" />
          <div className="p-5">
            {overview.monthly.length === 0 ? (
              <p className="py-10 text-center text-sm text-slate-500">No paid bills yet.</p>
            ) : (
              <ul className="space-y-3">
                {overview.monthly.map((month) => (
                  <li key={month.month} className="grid grid-cols-[4rem_1fr_auto] items-center gap-3 text-sm">
                    <span className="text-slate-500">{monthLabel.format(new Date(`${month.month}-15T12:00:00Z`))}</span>
                    <span className="h-3 overflow-hidden rounded-full bg-slate-100">
                      <span
                        className="block h-full rounded-full bg-brand-500"
                        style={{ width: `${Math.max(2, (month.gmv / maxMonth) * 100)}%` }}
                      />
                    </span>
                    <span className="text-right tabular-nums">
                      <span className="font-semibold text-slate-900">{formatMoney(month.gmv)}</span>
                      <span className="ml-2 text-xs text-slate-500">{formatMoney(month.commission)} fees</span>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </Card>
      </div>

      <AddRestaurant />

      <Card className="mt-4">
        <CardHeader title="Venues" description={`${venues.length} onboarded`} />
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[1180px] text-left text-sm">
            <thead className="border-y border-slate-100 bg-slate-50 text-xs text-slate-500 uppercase">
              <tr>
                <th className="px-5 py-2.5 font-medium">Venue</th>
                <th className="px-3 py-2.5 font-medium">Stripe Connect</th>
                <th className="px-3 py-2.5 text-right font-medium">GMV</th>
                <th className="px-3 py-2.5 text-right font-medium">Commission</th>
                <th className="px-3 py-2.5 text-right font-medium">Cash commission owed</th>
                <th className="px-3 py-2.5 text-right font-medium">Bookings</th>
                <th className="px-3 py-2.5 text-right font-medium">No-shows</th>
                <th className="px-3 py-2.5 text-right font-medium">Avg bill</th>
                <th className="px-3 py-2.5 font-medium">Restaurant code</th>
                <th className="px-5 py-2.5 text-right font-medium">Listing</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {venues.map((venue) => (
                <tr key={venue.venue_id} className={venue.is_active ? undefined : "bg-slate-50 text-slate-400"}>
                  <td className="px-5 py-3">
                    <p className="flex items-center gap-2 font-medium text-slate-900">
                      <Link href={`/admin/venues/${venue.venue_id}`} className="hover:text-brand-700">
                        {venue.name}
                      </Link>
                      {!venue.is_active && <Badge tone="red">Suspended</Badge>}
                    </p>
                    <p className="text-xs text-slate-500">
                      {venue.category} · {venue.city} · {venue.owner_name} ({venue.owner_email})
                    </p>
                  </td>
                  <td className="px-3 py-3">
                    {venue.stripe_onboarding_complete ? (
                      <Badge tone="green">Payouts live</Badge>
                    ) : venue.stripe_account_id ? (
                      <Badge tone="amber">Onboarding</Badge>
                    ) : (
                      <Badge tone="slate">Not connected</Badge>
                    )}
                  </td>
                  <td className="px-3 py-3 text-right font-medium text-slate-900 tabular-nums">{formatMoney(venue.gmv)}</td>
                  <td className="px-3 py-3 text-right tabular-nums">{formatMoney(venue.commission_earned)}</td>
                  <td className="px-3 py-3 text-right tabular-nums">
                    {venue.unpaid_cash_commission > 0 ? (
                      <span className="font-medium text-amber-700">{formatMoney(venue.unpaid_cash_commission)}</span>
                    ) : (
                      formatMoney(0)
                    )}
                  </td>
                  <td className="px-3 py-3 text-right tabular-nums">
                    {venue.app_bookings}
                    <span className="block text-xs text-slate-500">{venue.walk_ins} walk-ins</span>
                  </td>
                  <td className="px-3 py-3 text-right tabular-nums">
                    <span className={venue.flag_high_no_show_rate ? "font-semibold text-rose-600" : undefined}>
                      {percent(venue.no_show_rate)}
                    </span>
                    {venue.disputed_no_shows > 0 && (
                      <span className="block text-xs text-amber-700">{venue.disputed_no_shows} disputed</span>
                    )}
                  </td>
                  <td className="px-3 py-3 text-right tabular-nums">
                    <span className={venue.flag_low_average_bill ? "font-semibold text-rose-600" : undefined}>
                      {venue.paid_bills > 0 ? formatMoney(venue.average_bill) : "–"}
                    </span>
                  </td>
                  <td className="px-3 py-3 text-right">
                    <StaffCodeCell venueId={venue.venue_id} code={staffCodes.get(venue.venue_id) ?? "—"} />
                  </td>
                  <td className="px-5 py-3 text-right">
                    <div className="flex flex-col items-end gap-1">
                      <VenueActiveToggle venueId={venue.venue_id} name={venue.name} isActive={venue.is_active} />
                      <DeleteVenueButton venueId={venue.venue_id} name={venue.name} />
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <Card className="mt-4">
        <CardHeader
          title="Platform settings"
          description="Fee engine and anomaly thresholds. Changes apply to new bills only."
        />
        <div className="p-5">
          <PlatformSettingsForm settings={settingsResult.data} />
        </div>
      </Card>
    </>
  );
}

export default function AdminPage() {
  return (
    <>
      <PageHeader title="Platform overview" description="Venues, marketplace volume, commission and risk signals." />
      <Suspense
        fallback={
          <div className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              {Array.from({ length: 4 }, (_, i) => (
                <Skeleton key={i} className="h-28" />
              ))}
            </div>
            <Skeleton className="h-96" />
          </div>
        }
      >
        <Dashboard />
      </Suspense>
    </>
  );
}
