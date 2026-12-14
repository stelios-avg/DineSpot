"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { errorMessage } from "@/lib/errors";
import type { PlatformSettings } from "@/lib/types";
import { Button } from "@/components/ui/button";
import { FormError, FormNotice, Input, Label } from "@/components/ui/field";

export function PlatformSettingsForm({ settings }: { settings: PlatformSettings }) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const number = (key: string) => Number(form.get(key));
    setPending(true);
    setError(null);
    setSaved(false);
    const { error: saveError } = await createClient()
      .from("platform_settings")
      .update({
        processing_fee_bps: Math.round(number("processing_percent") * 100),
        processing_fee_fixed: Math.round(number("processing_fixed") * 100),
        no_show_grace_minutes: number("grace"),
        anomaly_no_show_rate: number("no_show_rate") / 100,
        anomaly_low_bill_ratio: number("low_bill") / 100,
        anomaly_min_bookings: number("min_bookings"),
        updated_at: new Date().toISOString(),
      })
      .eq("id", true);
    setPending(false);
    if (saveError) {
      setError(errorMessage(saveError));
      return;
    }
    setSaved(true);
    router.refresh();
  }

  return (
    <form onSubmit={submit} className="space-y-5">
      <fieldset>
        <legend className="text-sm font-semibold text-slate-900">Card processing fee pass-through</legend>
        <p className="mt-0.5 max-w-3xl text-sm text-slate-500">
          With Stripe destination charges the platform account pays Stripe&apos;s processing fee. Set an estimate here
          to add it to the application fee so the venue bears it instead. Leave both at 0 to charge exactly 2% plus
          netted cash commission.
        </p>
        <div className="mt-3 grid max-w-md grid-cols-2 gap-3">
          <div>
            <Label htmlFor="processing-percent">Percentage (%)</Label>
            <Input
              id="processing-percent"
              name="processing_percent"
              type="number"
              min={0}
              max={10}
              step={0.01}
              required
              defaultValue={settings.processing_fee_bps / 100}
            />
          </div>
          <div>
            <Label htmlFor="processing-fixed">Fixed (€)</Label>
            <Input
              id="processing-fixed"
              name="processing_fixed"
              type="number"
              min={0}
              max={5}
              step={0.01}
              required
              defaultValue={settings.processing_fee_fixed / 100}
            />
          </div>
        </div>
      </fieldset>

      <fieldset>
        <legend className="text-sm font-semibold text-slate-900">No-shows and anomaly flags</legend>
        <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <Label htmlFor="grace">No-show grace (minutes)</Label>
            <Input id="grace" name="grace" type="number" min={0} max={240} required defaultValue={settings.no_show_grace_minutes} />
          </div>
          <div>
            <Label htmlFor="no-show-rate">Flag no-show rate above (%)</Label>
            <Input
              id="no-show-rate"
              name="no_show_rate"
              type="number"
              min={0}
              max={100}
              step={1}
              required
              defaultValue={Math.round(settings.anomaly_no_show_rate * 100)}
            />
          </div>
          <div>
            <Label htmlFor="low-bill">Flag avg bill below (% of median)</Label>
            <Input
              id="low-bill"
              name="low_bill"
              type="number"
              min={0}
              max={100}
              step={1}
              required
              defaultValue={Math.round(settings.anomaly_low_bill_ratio * 100)}
            />
          </div>
          <div>
            <Label htmlFor="min-bookings">Minimum bookings to flag</Label>
            <Input
              id="min-bookings"
              name="min_bookings"
              type="number"
              min={1}
              max={1000}
              required
              defaultValue={settings.anomaly_min_bookings}
            />
          </div>
        </div>
      </fieldset>

      <FormError message={error} />
      {saved && <FormNotice tone="success">Settings saved.</FormNotice>}
      <Button type="submit" loading={pending}>
        Save settings
      </Button>
    </form>
  );
}
