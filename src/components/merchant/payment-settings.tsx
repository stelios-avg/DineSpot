"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Banknote, CheckCircle2, CircleAlert, CreditCard, ExternalLink, Landmark, Trash2 } from "lucide-react";
import { callApi } from "@/lib/api-client";
import { errorMessage } from "@/lib/errors";
import { formatMoney } from "@/lib/money";
import type { TerminalReader, VenueAccount } from "@/lib/types";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { FormError, FormNotice, Input, Label } from "@/components/ui/field";
import { Spinner } from "@/components/ui/misc";

type PaymentsMode = "stripe" | "simulated" | "disabled";

/** Stripe's hosted pages, or a page of this app. Anything else is not a place we send the browser. */
function trustedPaymentUrl(url: string): string {
  const parsed = new URL(url, window.location.origin);
  const stripeHost = parsed.hostname === "stripe.com" || parsed.hostname.endsWith(".stripe.com");
  const sameOrigin = parsed.origin === window.location.origin;
  const allowed =
    (parsed.protocol === "https:" && stripeHost) ||
    ((parsed.protocol === "https:" || parsed.protocol === "http:") && sameOrigin);
  if (!allowed) throw new Error("Unexpected payment page.");
  return parsed.href;
}

type ConnectStatus = {
  mode: PaymentsMode;
  connected: boolean;
  onboardingComplete: boolean;
  chargesEnabled: boolean;
  payoutsEnabled: boolean;
  requirementsDue: number;
  payoutSchedule: string | null;
  bankAccount: string | null;
};

type Props = {
  venueId: string;
  account: VenueAccount;
  initialReaders: TerminalReader[];
  paymentsMode: PaymentsMode;
  returnedFromStripe: boolean;
  billingSaved: boolean;
};

export function PaymentSettings({ venueId, account, initialReaders, paymentsMode, returnedFromStripe, billingSaved }: Props) {
  const router = useRouter();
  const [status, setStatus] = useState<ConnectStatus | null>(null);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [pending, setPending] = useState<"connect" | "dashboard" | "billing" | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Stripe is the source of truth for onboarding; re-read it on load and after returning.
  useEffect(() => {
    let cancelled = false;
    callApi<ConnectStatus>("/api/stripe/connect/status", { venueId })
      .then((result) => {
        if (cancelled) return;
        setStatus(result);
        if (result.onboardingComplete !== account.stripe_onboarding_complete) router.refresh();
      })
      .catch((cause: Error) => !cancelled && setStatusError(cause.message));
    return () => {
      cancelled = true;
    };
  }, [venueId, account.stripe_onboarding_complete, router]);

  async function go(action: "connect" | "dashboard" | "billing") {
    setPending(action);
    setError(null);
    try {
      const path =
        action === "connect"
          ? "/api/stripe/connect/onboard"
          : action === "dashboard"
            ? "/api/stripe/connect/dashboard"
            : "/api/stripe/billing/setup";
      const url = trustedPaymentUrl((await callApi<{ url: string }>(path, { venueId })).url);
      if (action === "dashboard") {
        window.open(url, "_blank", "noopener");
        setPending(null);
      } else {
        // Stripe-hosted pages (or, in simulation, straight back to this page).
        window.location.assign(url);
      }
    } catch (cause) {
      setError(errorMessage(cause));
      setPending(null);
    }
  }

  const complete = status?.onboardingComplete ?? account.stripe_onboarding_complete;
  const connected = status?.connected ?? Boolean(account.stripe_account_id);

  return (
    <div className="space-y-4">
      {paymentsMode === "simulated" && (
        <FormNotice tone="warning">
          Payments are simulated on this installation. Onboarding, card charges, readers and payouts are faked and no
          money moves. Add Stripe keys to go live.
        </FormNotice>
      )}
      {paymentsMode === "disabled" && (
        <FormNotice tone="warning">
          Stripe isn&apos;t configured on this installation, so only cash checkout is available.
        </FormNotice>
      )}
      <FormError message={error} />

      <Card>
        <CardHeader
          title="Payouts with Stripe"
          description="Card payments go straight to your own Stripe account and are paid out to your IBAN daily."
          action={
            complete ? (
              <Badge tone="green">
                <CheckCircle2 className="size-3" /> Active
              </Badge>
            ) : connected ? (
              <Badge tone="amber">Action needed</Badge>
            ) : (
              <Badge tone="slate">Not connected</Badge>
            )
          }
        />
        <CardBody className="space-y-4">
          {returnedFromStripe && !complete && status && (
            <FormNotice tone="warning">
              Stripe still needs {status.requirementsDue || "some"} more detail{status.requirementsDue === 1 ? "" : "s"}{" "}
              before you can take card payments.
            </FormNotice>
          )}
          {returnedFromStripe && complete && <FormNotice tone="success">Your Stripe account is ready.</FormNotice>}

          {statusError ? (
            <FormError message={statusError} />
          ) : !status ? (
            <Spinner />
          ) : (
            <dl className="grid gap-3 text-sm sm:grid-cols-3">
              {[
                { label: "Card payments", ok: status.chargesEnabled, on: "Enabled", off: "Not yet enabled" },
                { label: "Bank payouts", ok: status.payoutsEnabled, on: `Enabled · ${status.payoutSchedule ?? "daily"}`, off: "Not yet enabled" },
                { label: "Bank account", ok: Boolean(status.bankAccount), on: status.bankAccount ?? "", off: "No IBAN linked" },
              ].map((item) => (
                <div key={item.label} className="rounded-xl bg-slate-50 p-3">
                  <dt className="flex items-center gap-1.5 text-xs text-slate-500">
                    {item.ok ? (
                      <CheckCircle2 className="size-3.5 text-emerald-600" />
                    ) : (
                      <CircleAlert className="size-3.5 text-amber-600" />
                    )}
                    {item.label}
                  </dt>
                  <dd className="mt-1 font-medium text-slate-900">{item.ok ? item.on : item.off}</dd>
                </div>
              ))}
            </dl>
          )}

          <div className="flex flex-wrap gap-2">
            {!complete && (
              <Button
                loading={pending === "connect"}
                disabled={pending !== null || paymentsMode === "disabled"}
                onClick={() => go("connect")}
              >
                <Landmark className="size-4" />
                {connected ? "Continue Stripe setup" : "Connect bank account with Stripe"}
              </Button>
            )}
            {complete && paymentsMode === "stripe" && (
              <Button variant="secondary" loading={pending === "dashboard"} disabled={pending !== null} onClick={() => go("dashboard")}>
                <ExternalLink className="size-4" /> Open Stripe dashboard
              </Button>
            )}
          </div>
        </CardBody>
      </Card>

      <Card>
        <CardHeader
          title="Cash commission billing"
          description="DineSpot's 2% on cash bills is taken from your next card payments. Anything left at month end is charged here."
        />
        <CardBody className="space-y-4">
          {billingSaved && <FormNotice tone="success">Billing method saved.</FormNotice>}
          <div className="flex flex-wrap items-center gap-3 rounded-xl bg-slate-50 p-4">
            <Banknote className="size-5 text-slate-500" />
            <div className="min-w-0 flex-1">
              <p className="text-sm text-slate-500">Current balance owed</p>
              <p className="text-lg font-semibold text-slate-900 tabular-nums">{formatMoney(account.unpaid_cash_commission)}</p>
            </div>
            <div className="text-right">
              <p className="text-sm text-slate-500">Month-end method</p>
              <p className="text-sm font-medium text-slate-900">{account.billing_payment_method_label ?? "None on file"}</p>
            </div>
          </div>
          <Button
            variant="secondary"
            loading={pending === "billing"}
            disabled={pending !== null || paymentsMode === "disabled"}
            onClick={() => go("billing")}
          >
            {account.billing_payment_method_label ? "Replace SEPA mandate or card" : "Add SEPA Direct Debit or card"}
          </Button>
        </CardBody>
      </Card>

      <ReaderSettings venueId={venueId} initialReaders={initialReaders} paymentsMode={paymentsMode} ready={complete} />
    </div>
  );
}

function ReaderSettings({
  venueId,
  initialReaders,
  paymentsMode,
  ready,
}: {
  venueId: string;
  initialReaders: TerminalReader[];
  paymentsMode: PaymentsMode;
  ready: boolean;
}) {
  const router = useRouter();
  const [readers, setReaders] = useState(initialReaders);
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [confirmRemoveId, setConfirmRemoveId] = useState<string | null>(null);

  async function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    setPending("add");
    setError(null);
    setNotice(null);
    try {
      const { reader } = await callApi<{ reader: TerminalReader }>("/api/terminal/readers", {
        venueId,
        label: String(data.get("label") ?? ""),
        registrationCode: String(data.get("code") ?? "") || "simulated",
      });
      setReaders((current) => [...current, reader]);
      setNotice(`${reader.label} added. It now appears as a payment option at checkout.`);
      form.reset();
      router.refresh();
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setPending(null);
    }
  }

  async function remove(reader: TerminalReader) {
    if (confirmRemoveId !== reader.id) {
      setConfirmRemoveId(reader.id);
      return;
    }
    setPending(reader.id);
    setError(null);
    setNotice(null);
    setConfirmRemoveId(null);
    try {
      await callApi("/api/terminal/readers", { readerId: reader.id }, "DELETE");
      setReaders((current) => current.filter((item) => item.id !== reader.id));
      setNotice(`${reader.label} removed.`);
      router.refresh();
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setPending(null);
    }
  }

  return (
    <Card>
      <CardHeader title="Card readers" description="Stripe Terminal readers for Tap to Pay at the table" />
      <CardBody className="space-y-4">
        {readers.length > 0 && (
          <ul className="divide-y divide-slate-100 rounded-xl ring-1 ring-slate-200">
            {readers.map((reader) => (
              <li key={reader.id} className="flex items-center gap-3 px-4 py-3">
                <CreditCard className="size-5 text-slate-500" />
                <p className="min-w-0 flex-1 truncate text-sm font-medium text-slate-900">{reader.label}</p>
                {reader.is_simulated && <Badge tone="amber">Simulated</Badge>}
                <button
                  type="button"
                  aria-label={
                    confirmRemoveId === reader.id ? `Tap again to remove ${reader.label}` : `Remove ${reader.label}`
                  }
                  disabled={pending !== null}
                  onClick={() => remove(reader)}
                  onBlur={() => setConfirmRemoveId(null)}
                  className={
                    confirmRemoveId === reader.id
                      ? "inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-3 py-2 text-sm font-semibold text-white hover:bg-rose-700 disabled:opacity-40"
                      : "rounded-lg p-2 text-slate-400 hover:bg-rose-50 hover:text-rose-600 disabled:opacity-40"
                  }
                >
                  <Trash2 className="size-4" />
                  {confirmRemoveId === reader.id && "Tap again to remove"}
                </button>
              </li>
            ))}
          </ul>
        )}

        <form onSubmit={add} className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
          <div>
            <Label htmlFor="reader-label">Reader name</Label>
            <Input id="reader-label" name="label" required maxLength={40} placeholder="Terrace reader" />
          </div>
          {paymentsMode === "stripe" ? (
            <div>
              <Label htmlFor="reader-code" hint="Shown on the reader">
                Pairing code
              </Label>
              <Input id="reader-code" name="code" required maxLength={80} placeholder="sunny-apple-coast" />
            </div>
          ) : (
            <p className="pb-2.5 text-sm text-slate-500">A simulated reader is added in simulation mode.</p>
          )}
          <Button type="submit" variant="secondary" loading={pending === "add"} disabled={pending !== null || !ready}>
            Add reader
          </Button>
        </form>
        {!ready && <p className="text-sm text-slate-500">Finish Stripe setup before adding a reader.</p>}
        {paymentsMode === "stripe" && (
          <p className="text-xs text-slate-500">
            In Stripe test mode, use the pairing code <code className="font-mono">simulated-wpe</code> to add a
            simulated reader.
          </p>
        )}
        <FormError message={error} />
        {notice && <FormNotice tone="success">{notice}</FormNotice>}
      </CardBody>
    </Card>
  );
}
