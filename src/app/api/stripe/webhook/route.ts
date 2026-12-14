import { NextResponse } from "next/server";
import type Stripe from "stripe";
import { createAdminClient } from "@/lib/supabase/admin";
import { getStripe } from "@/lib/payments/stripe";
import { saveBillingMethod, syncConnectAccount } from "@/lib/payments/service";

type Admin = ReturnType<typeof createAdminClient>;

/** Platform events and Connect events arrive on separate Stripe endpoints with separate secrets. */
function verify(payload: string, signature: string): Stripe.Event | null {
  const stripe = getStripe();
  const secrets = [process.env.STRIPE_WEBHOOK_SECRET, process.env.STRIPE_CONNECT_WEBHOOK_SECRET].filter(
    (secret): secret is string => Boolean(secret),
  );
  for (const secret of secrets) {
    try {
      return stripe.webhooks.constructEvent(payload, signature, secret);
    } catch {
      // Try the next secret.
    }
  }
  return null;
}

async function onPaymentIntent(admin: Admin, type: string, intent: Stripe.PaymentIntent) {
  const { kind, transaction_id: transactionId, invoice_id: invoiceId } = intent.metadata ?? {};
  const failure = intent.last_payment_error?.message ?? "The payment did not go through.";

  if (kind === "bill" && transactionId) {
    if (type === "payment_intent.succeeded") {
      const { error } = await admin.rpc("finalize_payment", { p_transaction_id: transactionId });
      if (error) throw error;
    } else if (type === "payment_intent.processing") {
      const { error } = await admin.rpc("mark_payment_processing", { p_transaction_id: transactionId });
      if (error) throw error;
    } else if (type === "payment_intent.payment_failed" || type === "payment_intent.canceled") {
      const { error } = await admin.rpc("fail_payment", {
        p_transaction_id: transactionId,
        p_reason: type === "payment_intent.canceled" ? "The payment was cancelled." : failure,
      });
      if (error) throw error;

      // A declined reader payment closes the request, so its intent must never be paid later.
      if (type === "payment_intent.payment_failed") {
        const { data: transaction } = await admin
          .from("transactions")
          .select("status")
          .eq("id", transactionId)
          .maybeSingle();
        if (transaction?.status === "failed") {
          await getStripe()
            .paymentIntents.cancel(intent.id)
            .catch((cause) => console.error("Could not cancel failed PaymentIntent", intent.id, cause));
        }
      }
    }
    return;
  }

  if (kind === "commission_invoice" && invoiceId) {
    if (type === "payment_intent.succeeded" || type === "payment_intent.payment_failed") {
      const { error } = await admin.rpc("settle_commission_invoice", {
        p_invoice_id: invoiceId,
        p_paid: type === "payment_intent.succeeded",
        p_reason: failure,
      });
      if (error) throw error;
    }
  }
}

export async function POST(request: Request) {
  const signature = request.headers.get("stripe-signature");
  if (!process.env.STRIPE_SECRET_KEY || !signature) {
    return NextResponse.json({ error: "Webhook not configured" }, { status: 400 });
  }
  const event = verify(await request.text(), signature);
  if (!event) return NextResponse.json({ error: "Invalid signature" }, { status: 400 });

  const admin = createAdminClient();
  const { data: seen } = await admin.from("stripe_events").select("id").eq("id", event.id).maybeSingle();
  if (seen) return NextResponse.json({ received: true, duplicate: true });

  try {
    switch (event.type) {
      case "payment_intent.succeeded":
      case "payment_intent.processing":
      case "payment_intent.payment_failed":
      case "payment_intent.canceled":
        await onPaymentIntent(admin, event.type, event.data.object);
        break;
      case "account.updated":
        await syncConnectAccount(admin, event.data.object);
        break;
      case "checkout.session.completed":
        if (event.data.object.mode === "setup") await saveBillingMethod(admin, event.data.object);
        break;
      default:
        break;
    }
  } catch (error) {
    // A non-2xx response makes Stripe retry; every handler above is idempotent.
    console.error("Stripe webhook handler failed", event.type, event.id, error);
    return NextResponse.json({ error: "Handler failed" }, { status: 500 });
  }

  await admin.from("stripe_events").upsert({ id: event.id, type: event.type }, { ignoreDuplicates: true });
  return NextResponse.json({ received: true });
}
