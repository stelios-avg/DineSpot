"use client";

import { useState } from "react";
import { LogOut } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { cn } from "@/lib/cn";

export function SignOutButton({ className, compact = false }: { className?: string; compact?: boolean }) {
  const [pending, setPending] = useState(false);

  async function signOut() {
    setPending(true);
    await createClient().auth.signOut();
    // Full reload so every server-rendered piece drops the old session.
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
    window.location.assign("/");
  }

  return (
    <button
      type="button"
      onClick={signOut}
      disabled={pending}
      className={cn(
        "inline-flex items-center gap-2 rounded-xl text-sm font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900 disabled:opacity-50",
        compact ? "p-2" : "px-3 py-2",
        className,
      )}
      aria-label="Sign out"
    >
      <LogOut className="size-4" />
      {!compact && <span>{pending ? "Signing out…" : "Sign out"}</span>}
    </button>
  );
}
