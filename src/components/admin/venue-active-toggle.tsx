"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { Button } from "@/components/ui/button";

export function VenueActiveToggle({ venueId, name, isActive }: { venueId: string; name: string; isActive: boolean }) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);

  async function toggle() {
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
        variant="secondary"
        className={isActive ? "text-rose-600" : "text-emerald-700"}
        loading={pending}
        onClick={toggle}
        aria-label={`${isActive ? "Suspend" : "Reactivate"} ${name}`}
      >
        {isActive ? "Suspend" : "Reactivate"}
      </Button>
      {failed && <span className="mt-1 block text-xs text-rose-600">Couldn&apos;t update. Try again.</span>}
    </>
  );
}
