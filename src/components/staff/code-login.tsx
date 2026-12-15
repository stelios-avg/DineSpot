import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { FormError, Input, Label } from "@/components/ui/field";
import Link from "next/link";

export function StaffCodeLogin({ error }: { error?: string | null }) {
  return (
    <div className="flex min-h-dvh items-center justify-center bg-slate-50 px-4 py-12">
      <div className="w-full max-w-md">
        <p className="text-sm font-semibold tracking-wide text-brand-700 uppercase">DineSpot</p>
        <h1 className="mt-2 text-3xl font-semibold text-slate-900">Restaurant dashboard</h1>
        <p className="mt-2 text-sm text-slate-600">
          Each restaurant has its own code. Enter it to see and manage only your reservations.
        </p>
        <Card className="mt-6 p-6">
          <form action="/api/staff/login" method="post" className="space-y-4">
            <div>
              <Label htmlFor="staff-code">Restaurant code</Label>
              <Input
                id="staff-code"
                name="code"
                autoComplete="off"
                autoCapitalize="characters"
                spellCheck={false}
                placeholder="XXXX-XXXX"
                className="font-mono tracking-widest"
                required
                minLength={8}
              />
            </div>
            <FormError message={error} />
            <Button type="submit" block size="lg">
              Open my restaurant
            </Button>
          </form>
        </Card>
        <Card className="mt-4 p-5">
          <p className="font-semibold text-slate-900">You run every restaurant</p>
          <p className="mt-1 text-sm text-slate-600">
            Open the control panel to see all venues, their codes and their reservations.
          </p>
          <Link
            href="/login?next=/admin"
            className="mt-3 inline-flex h-11 items-center justify-center rounded-xl bg-slate-900 px-4 text-sm font-semibold text-white hover:bg-slate-700"
          >
            Open my control panel
          </Link>
        </Card>
      </div>
    </div>
  );
}
