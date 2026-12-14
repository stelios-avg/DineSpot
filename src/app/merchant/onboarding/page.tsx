import { Suspense } from "react";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { Logo } from "@/components/logo";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/misc";
import { VenueForm } from "@/components/merchant/venue-form";

export const metadata: Metadata = { title: "Set up your venue" };

async function Onboarding() {
  const user = await requireRole("merchant", "/merchant/onboarding");
  const supabase = await createClient();
  const { data: existing } = await supabase.from("venues").select("id").eq("owner_id", user.id).limit(1);
  if (existing && existing.length > 0) redirect("/merchant");
  return <VenueForm ownerId={user.id} venue={null} />;
}

export default function OnboardingPage() {
  return (
    <main className="mx-auto w-full max-w-xl px-4 py-10">
      <Logo href="/merchant/onboarding" label="Venue" />
      <h1 className="mt-8 text-2xl font-semibold tracking-tight text-slate-900">Tell us about your venue</h1>
      <p className="mt-1 text-sm text-slate-500">
        Next you&apos;ll draw your floor plan. Listing and bookings are free; DineSpot keeps 2% of the bills of guests
        it sends you.
      </p>
      <Card className="mt-6 p-5">
        <Suspense fallback={<Skeleton className="h-96" />}>
          <Onboarding />
        </Suspense>
      </Card>
    </main>
  );
}
