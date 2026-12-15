"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { DEMO_ACCOUNTS, showDemoAccounts } from "@/lib/demo";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { FormError, Input, Label } from "@/components/ui/field";
import { destinationAfterAuth, safeNextPath } from "./redirects";

export function LoginForm() {
  const searchParams = useSearchParams();
  const next = safeNextPath(searchParams.get("next"));
  const [error, setError] = useState<string | null>(searchParams.get("error"));
  const [pending, setPending] = useState<string | null>(null);

  async function signIn(credentials: { email: string; password: string }, key: string) {
    setPending(key);
    setError(null);
    const supabase = createClient();
    const { data, error: signInError } = await supabase.auth.signInWithPassword(credentials);
    if (signInError || !data.user) {
      setError(
        signInError?.message === "Invalid login credentials"
          ? "That email and password don't match."
          : (signInError?.message ?? "Could not sign in."),
      );
      setPending(null);
      return;
    }
    const { data: profile } = await supabase.from("users").select("role").eq("id", data.user.id).maybeSingle();
    // Full navigation so server-rendered pages pick up the new session cookie.
    window.location.assign(destinationAfterAuth(profile?.role ?? "customer", next));
  }

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    void signIn(
      { email: String(form.get("email") ?? ""), password: String(form.get("password") ?? "") },
      "form",
    );
  }

  return (
    <div className="space-y-4">
      <Card className="p-6">
        <h1 className="text-xl font-semibold text-slate-900">
          {next?.startsWith("/admin") ? "Control panel" : "Welcome back"}
        </h1>
        <p className="mt-1 text-sm text-slate-500">
          {next?.startsWith("/admin")
            ? "Sign in to see every restaurant, its code and its reservations."
            : "Sign in to manage your bookings or your venue."}
        </p>
        <form action="/api/auth/login" method="post" onSubmit={onSubmit} className="mt-6 space-y-4">
          {next ? <input type="hidden" name="next" value={next} /> : null}
          <div>
            <Label htmlFor="email">Email</Label>
            <Input
              id="email"
              name="email"
              type="email"
              autoComplete="email"
              required
            />
          </div>
          <div>
            <Label htmlFor="password">Password</Label>
            <Input
              id="password"
              name="password"
              type="password"
              autoComplete="current-password"
              required
            />
          </div>
          <FormError message={error} />
          <Button type="submit" block size="lg" loading={pending === "form"} disabled={pending !== null}>
            Sign in
          </Button>
        </form>
        <p className="mt-5 text-center text-sm text-slate-500">
          New here?{" "}
          <Link
            href={next ? `/signup?next=${encodeURIComponent(next)}` : "/signup"}
            className="font-semibold text-brand-600 hover:text-brand-700"
          >
            Create an account
          </Link>
        </p>
      </Card>

      {showDemoAccounts && (
        <Card className="p-5">
          <p className="text-sm font-semibold text-slate-900">Demo accounts</p>
          <p className="mt-0.5 text-xs text-slate-500">Seeded local data. Choosing one fills the email above.</p>
          <div className="mt-3 space-y-2">
            {DEMO_ACCOUNTS.map((account) => (
              <button
                key={account.email}
                type="button"
                onClick={() => {
                  const field = document.getElementById("email");
                  if (field instanceof HTMLInputElement) field.value = account.email;
                  setError(null);
                }}
                className="flex w-full items-center justify-between gap-3 rounded-xl px-3.5 py-2.5 text-left ring-1 ring-slate-200 ring-inset hover:bg-slate-50"
              >
                <span>
                  <span className="block text-sm font-semibold text-slate-900">{account.label}</span>
                  <span className="block text-xs text-slate-500">{account.description}</span>
                </span>
                <span className="text-xs font-medium text-brand-600">Use</span>
              </button>
            ))}
          </div>
        </Card>
      )}
    </div>
  );
}
