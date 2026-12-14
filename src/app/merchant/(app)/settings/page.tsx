import { Suspense } from "react";
import type { Metadata } from "next";
import { getMerchantContext } from "@/lib/merchant";
import { paymentsMode } from "@/lib/payments/config";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { PageHeader, Skeleton } from "@/components/ui/misc";
import { PaymentSettings } from "@/components/merchant/payment-settings";
import { VenueForm } from "@/components/merchant/venue-form";

export const metadata: Metadata = { title: "Settings" };

async function Settings({ searchParams }: Pick<PageProps<"/merchant/settings">, "searchParams">) {
  const query = await searchParams;
  const { user, venue, supabase } = await getMerchantContext("/merchant/settings");
  const [account, readers] = await Promise.all([
    supabase.rpc("get_venue_account", { p_venue_id: venue.id }),
    supabase.from("venue_terminal_readers").select("*").eq("venue_id", venue.id).order("created_at"),
  ]);
  if (!account.data?.[0]) throw new Error("Venue account could not be loaded.");

  return (
    <div className="grid gap-4 xl:grid-cols-2 xl:items-start">
      <PaymentSettings
        venueId={venue.id}
        account={account.data[0]}
        initialReaders={readers.data ?? []}
        paymentsMode={paymentsMode()}
        returnedFromStripe={query.stripe === "return" || query.stripe === "refresh"}
        billingSaved={query.billing === "saved"}
      />
      <Card>
        <CardHeader title="Venue profile" description="What guests see when they browse and book" />
        <CardBody>
          <VenueForm ownerId={user.id} venue={venue} />
        </CardBody>
      </Card>
    </div>
  );
}

export default function SettingsPage({ searchParams }: PageProps<"/merchant/settings">) {
  return (
    <div>
      <PageHeader title="Settings" description="Payments, card readers and your venue profile." />
      <Suspense fallback={<Skeleton className="h-[60dvh]" />}>
        <Settings searchParams={searchParams} />
      </Suspense>
    </div>
  );
}
