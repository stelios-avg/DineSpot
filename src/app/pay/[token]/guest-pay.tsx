"use client";

import { useMemo, useState } from "react";
import { Elements, PaymentElement, useElements, useStripe } from "@stripe/react-stripe-js";
import { loadStripe } from "@stripe/stripe-js";
import { useRouter } from "next/navigation";
import { callApi } from "@/lib/api-client";
import { formatMoney } from "@/lib/money";
import { Button } from "@/components/ui/button";
import { FormError, FormNotice } from "@/components/ui/field";

type StripeSession = {
  mode: "stripe";
  amount: number;
  venueName: string;
  clientSecret: string;
  publishableKey: string;
};

export function GuestPay({ token, amount, simulated }: { token: string; amount: number; simulated: boolean }) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [stripeSession, setStripeSession] = useState<StripeSession | null>(null);

  async function paySimulated() {
    setPending(true);
    setError(null);
    try {
      await callApi("/api/pay/guest", { token, action: "pay" });
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The payment didn't go through.");
      setPending(false);
    }
  }

  async function openCard() {
    setPending(true);
    setError(null);
    try {
      const session = await callApi<StripeSession | { status: "paid" } | { mode: "simulated" }>("/api/pay/guest", {
        token,
        action: "start",
      });
      if ("status" in session && session.status === "paid") {
        router.refresh();
        return;
      }
      if ("mode" in session && session.mode === "stripe") {
        setStripeSession(session);
        setPending(false);
        return;
      }
      await paySimulated();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The payment didn't go through.");
      setPending(false);
    }
  }

  if (stripeSession) {
    return <CardForm session={stripeSession} onPaid={() => router.refresh()} />;
  }

  return (
    <div className="mt-6 space-y-3">
      {simulated && (
        <FormNotice tone="warning">
          Simulated payment. Stripe is not connected on this installation, so no real charge is made.
        </FormNotice>
      )}
      <Button block size="lg" loading={pending} onClick={() => void (simulated ? paySimulated() : openCard())}>
        Pay {formatMoney(amount)}
      </Button>
      <FormError message={error} />
    </div>
  );
}

function CardForm({ session, onPaid }: { session: StripeSession; onPaid: () => void }) {
  const stripePromise = useMemo(() => loadStripe(session.publishableKey), [session.publishableKey]);
  return (
    <Elements
      stripe={stripePromise}
      options={{
        clientSecret: session.clientSecret,
        appearance: { theme: "stripe", variables: { colorPrimary: "#f85030", borderRadius: "12px" } },
      }}
    >
      <CardFields amount={session.amount} clientSecret={session.clientSecret} onPaid={onPaid} />
    </Elements>
  );
}

function CardFields({ amount, clientSecret, onPaid }: { amount: number; clientSecret: string; onPaid: () => void }) {
  const stripe = useStripe();
  const elements = useElements();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function confirm() {
    if (!stripe || !elements) return;
    setPending(true);
    setError(null);
    const { error: submitError } = await elements.submit();
    if (submitError) {
      setPending(false);
      setError(submitError.message ?? "Check your payment details.");
      return;
    }
    const result = await stripe.confirmPayment({
      elements,
      clientSecret,
      confirmParams: { return_url: window.location.href },
      redirect: "if_required",
    });
    setPending(false);
    if (result.error) {
      setError(result.error.message ?? "The payment didn't go through. Try another card.");
      return;
    }
    onPaid();
  }

  return (
    <div className="mt-6 space-y-4">
      <PaymentElement options={{ layout: "accordion" }} />
      <FormError message={error} />
      <Button block size="lg" loading={pending} disabled={!stripe || !elements} onClick={() => void confirm()}>
        Pay {formatMoney(amount)}
      </Button>
    </div>
  );
}
