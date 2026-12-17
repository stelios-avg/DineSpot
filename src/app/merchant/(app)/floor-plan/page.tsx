import { Suspense } from "react";
import type { Metadata } from "next";
import { getMerchantContext } from "@/lib/merchant";
import { fetchFloorFixtures, fetchFloorTables } from "@/lib/queries";
import { Skeleton } from "@/components/ui/misc";
import { FloorPlanBuilder } from "@/components/merchant/floor-plan-builder";

export const metadata: Metadata = { title: "Floor plan" };

async function Builder() {
  const { venue, supabase } = await getMerchantContext("/merchant/floor-plan");
  const [tables, fixtures] = await Promise.all([
    fetchFloorTables(supabase, venue.id),
    fetchFloorFixtures(supabase, venue.id),
  ]);
  return <FloorPlanBuilder venueId={venue.id} initialTables={tables} initialFixtures={fixtures} />;
}

export default function FloorPlanPage() {
  return (
    <Suspense fallback={<Skeleton className="h-[70dvh]" />}>
      <Builder />
    </Suspense>
  );
}
