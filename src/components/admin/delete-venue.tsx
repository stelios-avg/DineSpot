"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { errorMessage } from "@/lib/errors";
import { Button } from "@/components/ui/button";

export function DeleteVenueButton({
  venueId,
  name,
  redirectTo,
}: {
  venueId: string;
  name: string;
  redirectTo?: string;
}) {
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);

  async function remove() {
    setPending(true);
    setFailed(null);
    const { error } = await createClient().rpc("admin_delete_venue", { p_venue_id: venueId });
    setPending(false);
    if (error) {
      setFailed(errorMessage(error, "Couldn't delete this restaurant."));
      return;
    }
    if (redirectTo) {
      router.push(redirectTo);
      router.refresh();
      return;
    }
    setConfirming(false);
    router.refresh();
  }

  if (!confirming) {
    return (
      <Button size="sm" variant="ghost" className="text-rose-600" onClick={() => setConfirming(true)} aria-label={`Delete ${name}`}>
        Delete
      </Button>
    );
  }

  return (
    <div className="space-y-2 text-left">
      <p className="max-w-56 text-xs text-rose-700">
        Delete {name} forever? Its bookings, tables and login are removed and cannot be restored.
      </p>
      <div className="flex flex-wrap justify-end gap-2">
        <Button size="sm" variant="ghost" disabled={pending} onClick={() => setConfirming(false)}>
          Cancel
        </Button>
        <Button size="sm" variant="danger" loading={pending} onClick={() => void remove()}>
          Delete forever
        </Button>
      </div>
      {failed && <p className="text-xs text-rose-600">{failed}</p>}
    </div>
  );
}
