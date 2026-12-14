"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Store, UtensilsCrossed } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { cn } from "@/lib/cn";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { FormError, FormNotice, Input, Label } from "@/components/ui/field";
import { destinationAfterAuth, safeNextPath } from "./redirects";

type AccountType = "customer" | "merchant";

export function SignupForm() {
  const searchParams = useSearchParams();
  const next = safeNextPath(searchParams.get("next"));
  const [accountType, setAccountType] = useState<AccountType>(
    searchParams.get("type") === "venue" ? "merchant" : "customer",
  );
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [confirmEmail, setConfirmEmail] = useState(false);
  const [pending, setPending] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError(null);

    const { data, error: signUpError } = await createClient().auth.signUp({
      email,
      password,
      options: { data: { name: name.trim(), phone: phone.trim(), role: accountType } },
    });
    if (signUpError) {
      setError(signUpError.message);
      setPending(false);
      return;
    }
    if (!data.session) {
      setConfirmEmail(true);
      setPending(false);
      return;
    }
    window.location.assign(
      accountType === "merchant" ? "/merchant/onboarding" : destinationAfterAuth("customer", next),
    );
  }

  if (confirmEmail) {
    return (
      <Card className="p-6">
        <h1 className="text-xl font-semibold text-slate-900">Check your inbox</h1>
        <p className="mt-2 text-sm text-slate-600">
          We sent a confirmation link to <strong>{email}</strong>. Open it to finish creating your account.
        </p>
      </Card>
    );
  }

  const types = [
    { value: "customer" as const, label: "I'm a guest", hint: "Book tables, pay in-app", icon: UtensilsCrossed },
    { value: "merchant" as const, label: "I run a venue", hint: "Floor plan, bookings, payouts", icon: Store },
  ];

  return (
    <Card className="p-6">
      <h1 className="text-xl font-semibold text-slate-900">Create your account</h1>
      <p className="mt-1 text-sm text-slate-500">Booking is free. Venues pay 2% on bills from app bookings.</p>

      <form onSubmit={onSubmit} className="mt-6 space-y-4">
        <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Account type">
          {types.map((type) => (
            <button
              key={type.value}
              type="button"
              role="radio"
              aria-checked={accountType === type.value}
              onClick={() => setAccountType(type.value)}
              className={cn(
                "rounded-xl p-3 text-left ring-1 ring-inset transition-colors",
                accountType === type.value ? "bg-brand-50 ring-2 ring-brand-600" : "ring-slate-200 hover:bg-slate-50",
              )}
            >
              <type.icon className={cn("size-5", accountType === type.value ? "text-brand-600" : "text-slate-400")} />
              <span className="mt-2 block text-sm font-semibold text-slate-900">{type.label}</span>
              <span className="block text-xs text-slate-500">{type.hint}</span>
            </button>
          ))}
        </div>

        <div>
          <Label htmlFor="name">{accountType === "merchant" ? "Your name" : "Name"}</Label>
          <Input id="name" autoComplete="name" required value={name} onChange={(e) => setName(e.target.value)} />
        </div>
        <div>
          <Label htmlFor="email">Email</Label>
          <Input
            id="email"
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </div>
        <div>
          <Label htmlFor="phone" hint="So the venue can reach you">
            Phone
          </Label>
          <Input id="phone" type="tel" autoComplete="tel" value={phone} onChange={(e) => setPhone(e.target.value)} />
        </div>
        <div>
          <Label htmlFor="password" hint="At least 8 characters">
            Password
          </Label>
          <Input
            id="password"
            type="password"
            autoComplete="new-password"
            minLength={8}
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </div>
        {accountType === "merchant" && (
          <FormNotice>Next you&apos;ll add your venue and connect Stripe for payouts.</FormNotice>
        )}
        <FormError message={error} />
        <Button type="submit" block size="lg" loading={pending}>
          Create account
        </Button>
      </form>

      <p className="mt-5 text-center text-sm text-slate-500">
        Already have an account?{" "}
        <Link
          href={next ? `/login?next=${encodeURIComponent(next)}` : "/login"}
          className="font-semibold text-brand-600 hover:text-brand-700"
        >
          Sign in
        </Link>
      </p>
    </Card>
  );
}
