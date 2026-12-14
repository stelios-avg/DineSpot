import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { VENUE_COLUMNS } from "@/lib/types";

/** The signed-in merchant and their venue. New merchants are sent to create one first. */
export const getMerchantContext = cache(async (path: string) => {
  const user = await requireRole("merchant", path);
  const supabase = await createClient();
  const { data: venue } = await supabase
    .from("venues")
    .select(VENUE_COLUMNS)
    .eq("owner_id", user.id)
    .order("created_at")
    .limit(1)
    .maybeSingle();
  if (!venue) redirect("/merchant/onboarding");
  return { user, venue, supabase };
});
