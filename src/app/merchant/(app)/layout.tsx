import { Suspense } from "react";
import type { Metadata } from "next";
import { getMerchantContext } from "@/lib/merchant";
import { MerchantNav } from "@/components/merchant/merchant-nav";

export const metadata: Metadata = { title: { default: "Venue dashboard", template: "%s · DineSpot for venues" } };

async function VenueName() {
  const { venue } = await getMerchantContext("/merchant");
  return <>{venue.name}</>;
}

export default function MerchantLayout({ children }: LayoutProps<"/merchant">) {
  return (
    <div className="flex min-h-dvh flex-col lg:flex-row">
      <MerchantNav
        venueName={
          <Suspense fallback={<span className="inline-block h-4 w-28 animate-pulse rounded bg-slate-100" />}>
            <VenueName />
          </Suspense>
        }
      />
      <main className="min-w-0 flex-1 px-4 py-5 sm:px-6 lg:px-8 lg:py-7">{children}</main>
    </div>
  );
}
