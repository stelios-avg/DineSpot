"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { Button } from "@/components/ui/button";

export function VenueActiveToggle({ venueId, name, isActive }: { venueId: string; name: string; isActive: boolean }) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);
  const [confirming, setConfirming] = useState(false);

  async function toggle() {
    // Suspending takes the venue off the customer app, so it needs a second tap.
    if (isActive && !confirming) {
      setConfirming(true);
      return;
    }
    setConfirming(false);
    setPending(true);
    setFailed(false);
    const { error } = await createClient().rpc("admin_set_venue_active", {
      p_venue_id: venueId,
      p_is_active: !isActive,
    });
    setPending(false);
    if (error) {
      setFailed(true);
      return;
    }
    router.refresh();
  }

  return (
    <>
      <Button
        size="sm"
        variant={confirming ? "danger" : "secondary"}
        className={confirming ? undefined : isActive ? "text-rose-600" : "text-emerald-700"}
        loading={pending}
        onClick={toggle}
        onBlur={() => setConfirming(false)}
        aria-label={`${confirming ? "Tap again to suspend" : isActive ? "Suspend" : "Reactivate"} ${name}`}
      >
        {confirming ? "Tap again to suspend" : isActive ? "Suspend" : "Reactivate"}
      </Button>
      {failed && <span className="mt-1 block text-xs text-rose-600">Couldn&apos;t update. Try again.</span>}
    </>
  );
}
