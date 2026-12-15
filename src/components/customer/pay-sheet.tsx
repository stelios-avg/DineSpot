"use client";

import { useEffect, useMemo, useState } from "react";
import { Elements, ExpressCheckoutElement, PaymentElement, useElements, useStripe } from "@stripe/react-stripe-js";
import { loadStripe } from "@stripe/stripe-js";
import { CheckCircle2, CreditCard, Smartphone } from "lucide-react";
import { callApi } from "@/lib/api-client";
import { formatMoney } from "@/lib/money";
import { Button } from "@/components/ui/button";
import { FormError, FormNotice } from "@/components/ui/field";
import { Modal } from "@/components/ui/modal";
import { Spinner } from "@/components/ui/misc";

type Session =
  | { mode: "simulated"; amount: number; venueName: string }
  | {
      mode: "stripe";
      amount: number;
      venueName: string;
      clientSecret: string;
      customerSessionClientSecret: string;
      publishableKey: string;
    };

type Props = {
  open: boolean;
  onClose: () => void;
  transactionId: string;
  amount: number;
  venueName: string;
  onPaid: () => void | Promise<void>;
};

export function PaySheet({ open, onClose, transactionId, amount, venueName, onPaid }: Props) {
  return (
    <Modal open={open} onClose={onClose} title={`Pay ${formatMoney(amount)}`} description={venueName}>
      {/* Mounted per opening, so each attempt starts from a fresh payment session. */}
      {open && <PaySession key={transactionId} transactionId={transactionId} onClose={onClose} onPaid={onPaid} />}
    </Modal>
  );
}

function PaySession({ transactionId, onClose, onPaid }: Pick<Props, "transactionId" | "onClose" | "onPaid">) {
  const [session, setSession] = useState<Session | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [paid, setPaid] = useState(false);

  useEffect(() => {
    let cancelled = false;
    callApi<Session>("/api/payments/intent", { transactionId })
      .then((result) => !cancelled && setSession(result))
      .catch((cause: Error) => !cancelled && setError(cause.message));
    return () => {
      cancelled = true;
    };
  }, [transactionId]);

  async function handlePaid() {
    setPaid(true);
    await onPaid();
  }

  if (paid) {
    return (
      <div className="flex flex-col items-center py-6 text-center" role="status">
        <CheckCircle2 className="size-12 text-emerald-500" />
        <p className="mt-3 text-lg font-semibold text-slate-900">Payment received</p>
        <p className="mt-1 text-sm text-slate-500">Thank you. You&apos;re all set to leave whenever you like.</p>
        <Button className="mt-5" variant="secondary" onClick={onClose}>
          Done
        </Button>
      </div>
    );
  }
  if (error) return <FormError message={error} />;
  if (!session) {
    return (
      <div className="flex justify-center py-10">
        <Spinner className="size-7" />
      </div>
    );
  }
  return session.mode === "simulated" ? (
    <SimulatedPayment transactionId={transactionId} amount={session.amount} onPaid={handlePaid} />
  ) : (
    <StripePayment session={session} onPaid={handlePaid} />
  );
}

/** Stand-in wallet used only when the server runs without Stripe keys. No money moves. */
function SimulatedPayment({
  transactionId,
  amount,
  onPaid,
}: {
  transactionId: string;
  amount: number;
  onPaid: () => void;
}) {
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function pay(method: string, outcome: "success" | "decline") {
    setPending(method);
    setError(null);
    try {
      await callApi("/api/payments/simulate", { transactionId, outcome });
      onPaid();
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setPending(null);
    }
  }

  return (
    <div className="space-y-3">
      <FormNotice tone="warning">
        Simulated payment. Stripe is not connected on this installation, so no real charge is made.
      </FormNotice>
      <Button
        block
        size="lg"
        className="bg-black hover:bg-slate-800"
        loading={pending === "apple"}
        disabled={pending !== null}
        onClick={() => pay("apple", "success")}
      >
        <Smartphone className="size-5" /> Apple Pay
      </Button>
      <Button
        block
        size="lg"
        variant="secondary"
        loading={pending === "google"}
        disabled={pending !== null}
        onClick={() => pay("google", "success")}
      >
        <Smartphone className="size-5" /> Google Pay
      </Button>
      <Button
        block
        size="lg"
        variant="secondary"
        loading={pending === "card"}
        disabled={pending !== null}
        onClick={() => pay("card", "success")}
      >
        <CreditCard className="size-5" /> Visa ···· 4242 · {formatMoney(amount)}
      </Button>
      <FormError message={error} />
      <button
        type="button"
        className="mx-auto block text-xs text-slate-400 underline-offset-2 hover:text-slate-600 hover:underline"
        disabled={pending !== null}
        onClick={() => pay("decline", "decline")}
      >
        Simulate a declined card
      </button>
    </div>
  );
}

function StripePayment({ session, onPaid }: { session: Extract<Session, { mode: "stripe" }>; onPaid: () => void }) {
  const stripePromise = useMemo(() => loadStripe(session.publishableKey), [session.publishableKey]);
  return (
    <Elements
      stripe={stripePromise}
      options={{
        clientSecret: session.clientSecret,
        customerSessionClientSecret: session.customerSessionClientSecret,
        appearance: { theme: "stripe", variables: { colorPrimary: "#f85030", borderRadius: "12px" } },
      }}
    >
      <StripeForm session={session} onPaid={onPaid} />
    </Elements>
  );
}

function StripeForm({ session, onPaid }: { session: Extract<Session, { mode: "stripe" }>; onPaid: () => void }) {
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
      clientSecret: session.clientSecret,
      confirmParams: { return_url: window.location.href },
      redirect: "if_required",
    });
    setPending(false);
    if (result.error) {
      setError(result.error.message ?? "The payment didn't go through. Try another method.");
      return;
    }
    // The webhook marks the bill as paid; the booking screen updates live.
    onPaid();
  }

  return (
    <div className="space-y-4">
      <ExpressCheckoutElement
        onConfirm={confirm}
        options={{ paymentMethods: { applePay: "always", googlePay: "always" } }}
      />
      <PaymentElement options={{ layout: "accordion" }} />
      <FormError message={error} />
      <Button block size="lg" loading={pending} disabled={!stripe || !elements} onClick={confirm}>
        Pay {formatMoney(session.amount)}
      </Button>
    </div>
  );
}
