"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { errorMessage } from "@/lib/errors";
import { trimSeconds } from "@/lib/time";
import { CITIES, VENUE_CATEGORIES, type Venue } from "@/lib/types";
import { Button } from "@/components/ui/button";
import { FormError, FormNotice, Input, Label, Select, Textarea } from "@/components/ui/field";

/** Creates the merchant's venue (onboarding) or edits its public profile (settings). */
export function VenueForm({ ownerId, venue }: { ownerId: string; venue: Venue | null }) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const text = (key: string) => String(form.get(key) ?? "").trim();
    const values = {
      name: text("name"),
      description: text("description"),
      category: text("category"),
      address: text("address"),
      city: text("city"),
      opens_at: text("opens_at"),
      closes_at: text("closes_at"),
      reservation_duration_minutes: Number(text("duration")),
    };
    if (values.opens_at === values.closes_at) {
      setError("Opening and closing time can't be the same.");
      return;
    }

    setPending(true);
    setError(null);
    setSaved(false);
    const supabase = createClient();
    const { error: saveError } = venue
      ? await supabase.from("venues").update(values).eq("id", venue.id)
      : await supabase.from("venues").insert({ ...values, owner_id: ownerId });
    if (saveError) {
      setPending(false);
      setError(errorMessage(saveError));
      return;
    }
    if (!venue) {
      router.push("/merchant/floor-plan");
      return;
    }
    setPending(false);
    setSaved(true);
    router.refresh();
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <div>
        <Label htmlFor="venue-name">Venue name</Label>
        <Input id="venue-name" name="name" required minLength={2} maxLength={80} defaultValue={venue?.name} />
      </div>
      <div>
        <Label htmlFor="venue-description" hint="Shown to guests">
          Description
        </Label>
        <Textarea
          id="venue-description"
          name="description"
          rows={3}
          maxLength={400}
          defaultValue={venue?.description ?? ""}
        />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <Label htmlFor="venue-category">Category</Label>
          <Select id="venue-category" name="category" required defaultValue={venue?.category ?? VENUE_CATEGORIES[0]}>
            {VENUE_CATEGORIES.map((category) => (
              <option key={category}>{category}</option>
            ))}
          </Select>
        </div>
        <div>
          <Label htmlFor="venue-city">City</Label>
          <Select id="venue-city" name="city" required defaultValue={venue?.city ?? CITIES[0]}>
            {CITIES.map((city) => (
              <option key={city}>{city}</option>
            ))}
          </Select>
        </div>
      </div>
      <div>
        <Label htmlFor="venue-address">Street address</Label>
        <Input id="venue-address" name="address" required minLength={3} maxLength={120} defaultValue={venue?.address} />
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        <div>
          <Label htmlFor="venue-opens">Opens</Label>
          <Input
            id="venue-opens"
            name="opens_at"
            type="time"
            step={1800}
            required
            defaultValue={trimSeconds(venue?.opens_at ?? "12:00")}
          />
        </div>
        <div>
          <Label htmlFor="venue-closes">Closes</Label>
          <Input
            id="venue-closes"
            name="closes_at"
            type="time"
            step={1800}
            required
            defaultValue={trimSeconds(venue?.closes_at ?? "23:00")}
          />
        </div>
        <div>
          <Label htmlFor="venue-duration">Table time</Label>
          <Select id="venue-duration" name="duration" defaultValue={String(venue?.reservation_duration_minutes ?? 120)}>
            {[60, 90, 120, 150, 180].map((minutes) => (
              <option key={minutes} value={minutes}>
                {minutes} minutes
              </option>
            ))}
          </Select>
        </div>
      </div>
      <FormError message={error} />
      {saved && <FormNotice tone="success">Venue details saved.</FormNotice>}
      <Button type="submit" loading={pending} size={venue ? "md" : "lg"} block={!venue}>
        {venue ? "Save details" : "Create venue and draw the floor plan"}
      </Button>
    </form>
  );
}
