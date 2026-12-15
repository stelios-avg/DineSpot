"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { FormError, Input, Label, Select } from "@/components/ui/field";
import { VENUE_CATEGORIES } from "@/lib/admin-venue";

type Created = { id: string; name: string; email: string; staffLoginCode: string };

export function AddRestaurant() {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<(Created & { password: string }) | null>(null);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const body = Object.fromEntries(new FormData(form));
    setPending(true);
    setError(null);
    const response = await fetch("/api/admin/venues", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    const payload = (await response.json()) as Created & { error?: string };
    setPending(false);
    if (!response.ok) {
      setError(payload.error ?? "Could not add the restaurant.");
      return;
    }
    setCreated({ ...payload, password: String(body.password ?? "") });
    form.reset();
    router.refresh();
  }

  return (
    <Card className="mt-4">
      <CardHeader
        title="Add a restaurant"
        description="Creates the venue and the account that opens only that restaurant."
      />
      <form onSubmit={(event) => void onSubmit(event)} className="grid gap-4 p-5 sm:grid-cols-2">
        <div>
          <Label htmlFor="venue-name">Restaurant name</Label>
          <Input id="venue-name" name="name" required minLength={2} maxLength={120} />
        </div>
        <div>
          <Label htmlFor="venue-category">Category</Label>
          <Select id="venue-category" name="category" required defaultValue="Mediterranean">
            {VENUE_CATEGORIES.map((category) => (
              <option key={category} value={category}>
                {category}
              </option>
            ))}
          </Select>
        </div>
        <div>
          <Label htmlFor="venue-city">City</Label>
          <Input id="venue-city" name="city" required minLength={2} maxLength={80} />
        </div>
        <div>
          <Label htmlFor="venue-address">Address</Label>
          <Input id="venue-address" name="address" required minLength={4} maxLength={160} />
        </div>
        <div>
          <Label htmlFor="owner-name">Account name</Label>
          <Input id="owner-name" name="ownerName" required minLength={2} maxLength={80} />
        </div>
        <div>
          <Label htmlFor="owner-email">Account email</Label>
          <Input id="owner-email" name="email" type="email" required autoComplete="off" />
        </div>
        <div className="sm:col-span-2">
          <Label htmlFor="owner-password" hint="At least 8 characters">
            Account password
          </Label>
          <Input id="owner-password" name="password" type="text" required minLength={8} maxLength={72} autoComplete="new-password" />
        </div>
        <div className="sm:col-span-2 space-y-3">
          <FormError message={error} />
          <Button type="submit" loading={pending}>
            Create restaurant and account
          </Button>
        </div>
      </form>
      {created && (
        <div className="mx-5 mb-5 rounded-2xl bg-emerald-50 px-4 py-3 text-sm text-emerald-950 ring-1 ring-emerald-200 ring-inset">
          <p className="font-semibold">{created.name} is ready.</p>
          <p className="mt-1">Give the restaurant these details. The code opens only this venue.</p>
          <dl className="mt-2 space-y-1">
            <div>
              <dt className="inline text-emerald-800">Email </dt>
              <dd className="inline font-medium">{created.email}</dd>
            </div>
            <div>
              <dt className="inline text-emerald-800">Password </dt>
              <dd className="inline font-medium">{created.password}</dd>
            </div>
            <div>
              <dt className="inline text-emerald-800">Restaurant code </dt>
              <dd className="inline font-mono font-semibold tracking-wide">{created.staffLoginCode}</dd>
            </div>
          </dl>
        </div>
      )}
    </Card>
  );
}
