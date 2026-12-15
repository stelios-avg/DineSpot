"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { Button } from "@/components/ui/button";

export function StaffCodeCell({ venueId, code }: { venueId: string; code: string }) {
  const router = useRouter();
  const [current, setCurrent] = useState(code);
  const [pending, setPending] = useState(false);
  const [copied, setCopied] = useState(false);
  const [failed, setFailed] = useState(false);

  async function copy() {
    await navigator.clipboard.writeText(current);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }

  async function regenerate() {
    setPending(true);
    setFailed(false);
    const { data, error } = await createClient().rpc("admin_regenerate_staff_code", { p_venue_id: venueId });
    setPending(false);
    if (error || !data) {
      setFailed(true);
      return;
    }
    setCurrent(data);
    router.refresh();
  }

  return (
    <div>
      <p className="font-mono text-sm font-semibold tracking-wide text-slate-900">{current}</p>
      <div className="mt-1 flex justify-end gap-2">
        <Button type="button" size="sm" variant="secondary" onClick={() => void copy()}>
          {copied ? "Copied" : "Copy"}
        </Button>
        <Button type="button" size="sm" variant="secondary" loading={pending} onClick={() => void regenerate()}>
          New code
        </Button>
      </div>
      {failed && <span className="mt-1 block text-xs text-rose-600">Couldn&apos;t replace the code. Try again.</span>}
    </div>
  );
}
