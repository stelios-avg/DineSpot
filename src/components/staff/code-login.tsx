"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { callApi } from "@/lib/api-client";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { FormError, Input, Label } from "@/components/ui/field";

export function StaffCodeLogin() {
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError(null);
    try {
      await callApi("/api/staff/login", { code });
      // Full navigation so the merchant pages read the session cookie this request just set.
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- a client transition can render the dashboard before the new session cookie is visible
      window.location.assign("/merchant");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "That code doesn't match a restaurant.");
      setPending(false);
    }
  }

  return (
    <div className="flex min-h-dvh items-center justify-center bg-slate-50 px-4 py-12">
      <div className="w-full max-w-md">
        <p className="text-sm font-semibold tracking-wide text-brand-700 uppercase">DineSpot</p>
        <h1 className="mt-2 text-3xl font-semibold text-slate-900">Restaurant dashboard</h1>
        <p className="mt-2 text-sm text-slate-600">
          Each restaurant has its own code. Enter it to see and manage only your reservations.
        </p>
        <Card className="mt-6 p-6">
          <form onSubmit={onSubmit} className="space-y-4">
            <div>
              <Label htmlFor="staff-code">Restaurant code</Label>
              <Input
                id="staff-code"
                name="code"
                autoComplete="off"
                autoCapitalize="characters"
                spellCheck={false}
                placeholder="XXXX-XXXX"
                value={code}
                onChange={(event) => setCode(event.target.value.toUpperCase())}
                className="font-mono tracking-widest"
                required
              />
            </div>
            <FormError message={error} />
            <Button type="submit" block size="lg" loading={pending} disabled={pending || code.trim().length < 8}>
              Open my restaurant
            </Button>
          </form>
        </Card>
        <p className="mt-5 text-center text-sm text-slate-500">
          Platform owner?{" "}
          <Link href="/login" className="font-semibold text-brand-600 hover:text-brand-700">
            Sign in here
          </Link>
        </p>
      </div>
    </div>
  );
}
