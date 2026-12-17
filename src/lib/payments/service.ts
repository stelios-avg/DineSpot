import "server-only";
import type Stripe from "stripe";
import { createAdminClient } from "@/lib/supabase/admin";
import { ApiError, dbError } from "@/lib/api-error";
import type { Database } from "@/lib/supabase/database.types";
import type { Transaction, UserProfile } from "@/lib/types";
import { appUrl, paymentsMode } from "./config";
import { commissionInvoiceParams, destinationChargeParams, isOnboardingComplete } from "./intents";
import { getStripe, stripeErrorMessage } from "./stripe";

type Admin = ReturnType<typeof createAdminClient>;
type VenueRow = Database["public"]["Tables"]["venues"]["Row"];

const NOT_CONFIGURED = "Card payments aren't set up yet. Use Cash / external POS for now.";

function requireCardPayments() {
  const mode = paymentsMode();
  if (mode === "disabled") throw new ApiError(NOT_CONFIGURED, 409);
  return mode;
}

/** The venue row including its private Stripe fields, only if `userId` owns it. */
export async function getOwnedVenue(admin: Admin, userId: string, venueId: string): Promise<VenueRow> {
  const { data } = await admin.from("venues").select("*").eq("id", venueId).eq("owner_id", userId).maybeSingle();
  if (!data) throw new ApiError("Venue not found.", 404);
  return data;
}

// ---------------------------------------------------------------------------------------------
// Checkout options A (send bill to the guest's app) and B (card reader)
// ---------------------------------------------------------------------------------------------

export async function requestCheckout(input: {
  actor: UserProfile;
  reservationId: string;
  billAmount: number;
  method: "in_app" | "tap_to_pay";
  readerId?: string;
}): Promise<Transaction> {
  const mode = requireCardPayments();
  const admin = createAdminClient();

  let stripeReaderId: string | null = null;
  if (input.method === "tap_to_pay") {
    const { data: reservation } = await admin
      .from("reservations")
      .select("venue_id")
      .eq("id", input.reservationId)
      .maybeSingle();
    const { data: reader } = input.readerId
      ? await admin
          .from("venue_terminal_readers")
          .select("stripe_reader_id, venue_id")
          .eq("id", input.readerId)
          .maybeSingle()
      : { data: null };
    if (!reservation || !reader || reader.venue_id !== reservation.venue_id) {
      throw new ApiError("Choose a card reader first. You can add one under Settings.");
    }
    stripeReaderId = reader.stripe_reader_id;
  }

  const { data: transaction, error } = await admin.rpc("create_payment_request", {
    p_actor_id: input.actor.id,
    p_reservation_id: input.reservationId,
    p_bill_amount: input.billAmount,
    p_method: input.method,
  });
  if (error) throw dbError(error);

  if (input.method === "in_app") return transaction;

  await admin.from("transactions").update({ terminal_reader_id: stripeReaderId }).eq("id", transaction.id);
  if (mode === "simulated") return { ...transaction, terminal_reader_id: stripeReaderId };

  const stripe = getStripe();
  let intentId: string | null = null;
  try {
    const { data: venue } = await admin
      .from("venues")
      .select("stripe_account_id")
      .eq("id", transaction.venue_id)
      .single();
    const intent = await stripe.paymentIntents.create(
      {
        ...destinationChargeParams(transaction, venue!.stripe_account_id!),
        allowed_payment_method_types: ["card_present"],
        capture_method: "automatic",
      },
      { idempotencyKey: `bill_${transaction.id}` },
    );
    intentId = intent.id;
    await admin.from("transactions").update({ stripe_payment_intent_id: intent.id }).eq("id", transaction.id);
    await stripe.terminal.readers.processPaymentIntent(stripeReaderId!, { payment_intent: intent.id });
    return { ...transaction, terminal_reader_id: stripeReaderId, stripe_payment_intent_id: intent.id };
  } catch (cause) {
    console.error("Card reader checkout failed", cause);
    const message = stripeErrorMessage(cause, "The card reader couldn't be reached. Check that it is online.");
    if (intentId) await stripe.paymentIntents.cancel(intentId).catch(() => undefined);
    await admin.rpc("fail_payment", { p_transaction_id: transaction.id, p_reason: message });
    throw new ApiError(message, 502);
  }
}

/** Withdraws an open bill so staff can choose another way to pay. */
export async function cancelCheckout(actor: UserProfile, transactionId: string): Promise<Transaction> {
  const admin = createAdminClient();
  const { data: transaction } = await admin
    .from("transactions")
    .select("*, venue:venues!inner(owner_id)")
    .eq("id", transactionId)
    .maybeSingle();
  if (!transaction || transaction.venue.owner_id !== actor.id) throw new ApiError("Payment request not found.", 404);

  if (paymentsMode() === "stripe" && transaction.stripe_payment_intent_id) {
    const stripe = getStripe();
    if (transaction.terminal_reader_id) {
      await stripe.terminal.readers.cancelAction(transaction.terminal_reader_id).catch(() => undefined);
    }
    try {
      // Once cancelled in Stripe the intent can never be paid, so the bill is safe to withdraw.
      await stripe.paymentIntents.cancel(transaction.stripe_payment_intent_id);
    } catch (cause) {
      const intent = await stripe.paymentIntents.retrieve(transaction.stripe_payment_intent_id);
      if (intent.status === "succeeded") {
        await admin.rpc("finalize_payment", { p_transaction_id: transaction.id });
        throw new ApiError("This bill has just been paid.", 409);
      }
      if (intent.status !== "canceled") {
        console.error("Could not cancel PaymentIntent", cause);
        throw new ApiError("The payment is being processed and can't be cancelled right now.", 409);
      }
    }
  }

  const { data, error } = await admin.rpc("cancel_payment_request", {
    p_actor_id: actor.id,
    p_transaction_id: transactionId,
  });
  if (error) throw dbError(error);
  return data;
}

// ---------------------------------------------------------------------------------------------
// Guest side of option A
// ---------------------------------------------------------------------------------------------

/** An in-app bill opened from the secret link, or a 404. */
async function getBillByToken(admin: Admin, token: string) {
  if (!/^[0-9a-f]{32}$/.test(token)) throw new ApiError("Bill not found.", 404);
  const { data } = await admin
    .from("transactions")
    .select("*, venue:venues!inner(name, stripe_account_id)")
    .eq("pay_token", token)
    .eq("payment_method", "in_app")
    .maybeSingle();
  if (!data) throw new ApiError("Bill not found.", 404);
  return data;
}

/**
 * Starts payment for a bill link. Signed-in guests and guests without an account use the same link.
 * Simulation settles immediately when the guest confirms. Stripe returns a card session with no saved cards.
 */
export async function startGuestPayLink(token: string): Promise<
  | { status: "paid" }
  | { mode: "simulated"; amount: number; venueName: string }
  | { mode: "stripe"; amount: number; venueName: string; clientSecret: string; publishableKey: string }
> {
  const mode = requireCardPayments();
  const admin = createAdminClient();
  const bill = await getBillByToken(admin, token);
  if (bill.status === "paid") return { status: "paid" };
  if (bill.status !== "requested") throw new ApiError("This bill is no longer waiting for payment.", 409);
  if (mode === "simulated") return { mode, amount: bill.bill_amount, venueName: bill.venue.name };

  const publishableKey = process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY;
  if (!publishableKey || !bill.venue.stripe_account_id) throw new ApiError(NOT_CONFIGURED, 409);

  const stripe = getStripe();
  let intent = bill.stripe_payment_intent_id
    ? await stripe.paymentIntents.retrieve(bill.stripe_payment_intent_id)
    : null;
  if (intent?.status === "succeeded") {
    await admin.rpc("finalize_payment", { p_transaction_id: bill.id });
    return { status: "paid" };
  }
  if (!intent || intent.status === "canceled") {
    const idempotencyKey = intent ? `bill_${bill.id}_after_${intent.id}` : `bill_${bill.id}`;
    intent = await stripe.paymentIntents.create(
      {
        ...destinationChargeParams(bill, bill.venue.stripe_account_id),
        description: `Bill at ${bill.venue.name}`,
        allowed_payment_method_types: ["card"],
      },
      { idempotencyKey },
    );
    await admin.from("transactions").update({ stripe_payment_intent_id: intent.id }).eq("id", bill.id);
  }
  if (!intent.client_secret) throw new ApiError("This bill can't be paid right now.", 409);
  return {
    mode,
    amount: bill.bill_amount,
    venueName: bill.venue.name,
    clientSecret: intent.client_secret,
    publishableKey,
  };
}

/** Simulation only: the guest confirmed the bill link. */
export async function settleGuestPayLink(token: string) {
  if (paymentsMode() !== "simulated") throw new ApiError("Not found.", 404);
  const admin = createAdminClient();
  const bill = await getBillByToken(admin, token);
  if (bill.status === "paid") return;
  if (bill.status !== "requested") throw new ApiError("This bill is no longer waiting for payment.", 409);
  const { error } = await admin.rpc("finalize_payment", { p_transaction_id: bill.id });
  if (error) throw dbError(error);
}

/** The guest's own open in-app bill, or a 404. */
async function getGuestBill(admin: Admin, customerId: string, transactionId: string) {
  const { data } = await admin
    .from("transactions")
    .select("*, reservation:reservations!inner(customer_id), venue:venues!inner(name, stripe_account_id)")
    .eq("id", transactionId)
    .maybeSingle();
  if (!data || data.reservation.customer_id !== customerId || data.payment_method !== "in_app") {
    throw new ApiError("Bill not found.", 404);
  }
  return data;
}

async function ensureStripeCustomer(admin: Admin, stripe: Stripe, user: UserProfile): Promise<string> {
  const { data: existing } = await admin
    .from("customer_payment_profiles")
    .select("stripe_customer_id")
    .eq("user_id", user.id)
    .maybeSingle();
  if (existing) return existing.stripe_customer_id;

  const customer = await stripe.customers.create(
    { email: user.email ?? undefined, name: user.name, metadata: { user_id: user.id } },
    { idempotencyKey: `customer_${user.id}` },
  );
  await admin
    .from("customer_payment_profiles")
    .upsert({ user_id: user.id, stripe_customer_id: customer.id }, { onConflict: "user_id", ignoreDuplicates: true });
  return customer.id;
}

export type PaymentSession =
  | { mode: "simulated"; amount: number; venueName: string }
  | {
      mode: "stripe";
      amount: number;
      venueName: string;
      clientSecret: string;
      customerSessionClientSecret: string;
      publishableKey: string;
    };

/**
 * Prepares the guest's payment sheet: one PaymentIntent per bill (reused across retries) plus a
 * CustomerSession so saved cards can be offered.
 */
export async function startGuestPayment(user: UserProfile, transactionId: string): Promise<PaymentSession> {
  const mode = requireCardPayments();
  const admin = createAdminClient();
  const bill = await getGuestBill(admin, user.id, transactionId);
  if (bill.status !== "requested") throw new ApiError("This bill is no longer waiting for payment.", 409);

  if (mode === "simulated") return { mode, amount: bill.bill_amount, venueName: bill.venue.name };

  const publishableKey = process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY;
  if (!publishableKey || !bill.venue.stripe_account_id) throw new ApiError(NOT_CONFIGURED, 409);

  const stripe = getStripe();
  const customerId = await ensureStripeCustomer(admin, stripe, user);

  let intent = bill.stripe_payment_intent_id
    ? await stripe.paymentIntents.retrieve(bill.stripe_payment_intent_id)
    : null;
  if (intent?.status === "succeeded") {
    await admin.rpc("finalize_payment", { p_transaction_id: bill.id });
    throw new ApiError("This bill is already paid.", 409);
  }
  if (!intent || intent.status === "canceled") {
    // One intent per bill, reused across retries; a cancelled one is replaced.
    const idempotencyKey = intent ? `bill_${bill.id}_after_${intent.id}` : `bill_${bill.id}`;
    intent = await stripe.paymentIntents.create(
      {
        ...destinationChargeParams(bill, bill.venue.stripe_account_id),
        customer: customerId,
        description: `Bill at ${bill.venue.name}`,
        // "card" covers saved cards, Apple Pay and Google Pay, and always settles while the
        // guest is still at the table (no delayed-notification methods).
        allowed_payment_method_types: ["card"],
      },
      { idempotencyKey },
    );
    await admin.from("transactions").update({ stripe_payment_intent_id: intent.id }).eq("id", bill.id);
  }
  if (!intent.client_secret) throw new ApiError("This bill can't be paid right now.", 409);

  const session = await stripe.customerSessions.create({
    customer: customerId,
    components: {
      payment_element: {
        enabled: true,
        features: {
          payment_method_redisplay: "enabled",
          payment_method_save: "enabled",
          payment_method_save_usage: "on_session",
          payment_method_remove: "enabled",
        },
      },
    },
  });

  return {
    mode,
    amount: bill.bill_amount,
    venueName: bill.venue.name,
    clientSecret: intent.client_secret,
    customerSessionClientSecret: session.client_secret,
    publishableKey,
  };
}

/** Simulation only: stands in for the guest confirming (or failing) a wallet payment. */
export async function simulateGuestPayment(user: UserProfile, transactionId: string, outcome: "success" | "decline") {
  if (paymentsMode() !== "simulated") throw new ApiError("Not found.", 404);
  const admin = createAdminClient();
  const bill = await getGuestBill(admin, user.id, transactionId);
  if (bill.status !== "requested") throw new ApiError("This bill is no longer waiting for payment.", 409);

  if (outcome === "decline") {
    await admin.rpc("fail_payment", { p_transaction_id: bill.id, p_reason: "Your card was declined." });
    throw new ApiError("Your card was declined. Try another payment method.", 402);
  }
  const { error } = await admin.rpc("finalize_payment", { p_transaction_id: bill.id });
  if (error) throw dbError(error);
}

/**
 * Presents a card on a simulated reader. With Stripe test mode this drives the real Terminal
 * test helper and the webhook settles the bill; in simulated mode it settles directly.
 */
export async function simulateReaderTap(actor: UserProfile, transactionId: string) {
  const mode = requireCardPayments();
  const admin = createAdminClient();
  const { data: transaction } = await admin
    .from("transactions")
    .select("*, venue:venues!inner(owner_id)")
    .eq("id", transactionId)
    .maybeSingle();
  if (
    !transaction ||
    transaction.venue.owner_id !== actor.id ||
    transaction.payment_method !== "tap_to_pay" ||
    !transaction.terminal_reader_id
  ) {
    throw new ApiError("Payment request not found.", 404);
  }
  if (transaction.status !== "processing") throw new ApiError("This payment is no longer waiting for a card.", 409);

  const { data: reader } = await admin
    .from("venue_terminal_readers")
    .select("is_simulated")
    .eq("stripe_reader_id", transaction.terminal_reader_id)
    .maybeSingle();
  if (!reader?.is_simulated) throw new ApiError("Only simulated readers can be tapped from here.", 409);

  if (mode === "simulated") {
    const { error } = await admin.rpc("finalize_payment", { p_transaction_id: transaction.id });
    if (error) throw dbError(error);
    return;
  }
  try {
    await getStripe().testHelpers.terminal.readers.presentPaymentMethod(transaction.terminal_reader_id);
  } catch (cause) {
    throw new ApiError(stripeErrorMessage(cause, "The simulated reader didn't respond."), 502);
  }
}

// ---------------------------------------------------------------------------------------------
// Stripe Connect onboarding (Express)
// ---------------------------------------------------------------------------------------------

export async function startConnectOnboarding(
  actor: UserProfile,
  venueId: string,
  baseUrl = appUrl(),
): Promise<{ url: string }> {
  const mode = requireCardPayments();
  const admin = createAdminClient();
  const venue = await getOwnedVenue(admin, actor.id, venueId);
  const returnUrl = `${baseUrl}/merchant/settings?stripe=return`;

  if (mode === "simulated") {
    await admin
      .from("venues")
      .update({
        stripe_account_id: venue.stripe_account_id ?? `acct_sim_${venue.id.replaceAll("-", "").slice(0, 16)}`,
        stripe_onboarding_complete: true,
      })
      .eq("id", venue.id);
    return { url: returnUrl };
  }

  const stripe = getStripe();
  let accountId = venue.stripe_account_id;
  if (!accountId) {
    const account = await stripe.accounts.create(
      {
        type: "express",
        country: venue.country,
        email: actor.email ?? undefined,
        business_type: "company",
        capabilities: { card_payments: { requested: true }, transfers: { requested: true } },
        business_profile: { name: venue.name, mcc: "5812", product_description: "Restaurant" },
        // Funds settle on the venue's own Stripe balance and go out to its IBAN every day.
        settings: { payouts: { schedule: { interval: "daily" } } },
        metadata: { venue_id: venue.id },
      },
      { idempotencyKey: `connect_${venue.id}` },
    );
    accountId = account.id;
    await admin.from("venues").update({ stripe_account_id: accountId }).eq("id", venue.id);
  }

  const link = await stripe.accountLinks.create({
    account: accountId,
    type: "account_onboarding",
    refresh_url: `${baseUrl}/merchant/settings?stripe=refresh`,
    return_url: returnUrl,
  });
  return { url: link.url };
}

/** Re-reads the connected account from Stripe; also called from the account.updated webhook. */
export async function syncConnectAccount(admin: Admin, account: Stripe.Account) {
  await admin
    .from("venues")
    .update({ stripe_onboarding_complete: isOnboardingComplete(account) })
    .eq("stripe_account_id", account.id);
}

export type ConnectStatus = {
  mode: "stripe" | "simulated" | "disabled";
  connected: boolean;
  onboardingComplete: boolean;
  chargesEnabled: boolean;
  payoutsEnabled: boolean;
  requirementsDue: number;
  payoutSchedule: string | null;
  bankAccount: string | null;
};

export async function getConnectStatus(actor: UserProfile, venueId: string): Promise<ConnectStatus> {
  const mode = paymentsMode();
  const admin = createAdminClient();
  const venue = await getOwnedVenue(admin, actor.id, venueId);

  if (mode !== "stripe" || !venue.stripe_account_id) {
    const simulated = mode === "simulated" && venue.stripe_onboarding_complete;
    return {
      mode,
      connected: Boolean(venue.stripe_account_id),
      onboardingComplete: venue.stripe_onboarding_complete,
      chargesEnabled: simulated,
      payoutsEnabled: simulated,
      requirementsDue: 0,
      payoutSchedule: simulated ? "daily" : null,
      bankAccount: simulated ? "Simulated IBAN ···· 0000" : null,
    };
  }

  const account = await getStripe().accounts.retrieve(venue.stripe_account_id);
  await syncConnectAccount(admin, account);
  const bank = account.external_accounts?.data.find((item) => item.object === "bank_account");
  return {
    mode,
    connected: true,
    onboardingComplete: isOnboardingComplete(account),
    chargesEnabled: account.charges_enabled,
    payoutsEnabled: account.payouts_enabled,
    requirementsDue: account.requirements?.currently_due?.length ?? 0,
    payoutSchedule: account.settings?.payouts?.schedule.interval ?? null,
    bankAccount: bank && bank.object === "bank_account" ? `${bank.bank_name ?? "IBAN"} ···· ${bank.last4}` : null,
  };
}

export async function createExpressDashboardLink(actor: UserProfile, venueId: string): Promise<{ url: string }> {
  if (paymentsMode() !== "stripe") throw new ApiError("The Stripe dashboard isn't available in simulation mode.", 409);
  const venue = await getOwnedVenue(createAdminClient(), actor.id, venueId);
  if (!venue.stripe_account_id) throw new ApiError("Connect Stripe first.", 409);
  const link = await getStripe().accounts.createLoginLink(venue.stripe_account_id);
  return { url: link.url };
}

// ---------------------------------------------------------------------------------------------
// Billing method for the month-end cash commission fallback
// ---------------------------------------------------------------------------------------------

export async function startBillingSetup(
  actor: UserProfile,
  venueId: string,
  baseUrl = appUrl(),
): Promise<{ url: string }> {
  const mode = requireCardPayments();
  const admin = createAdminClient();
  const venue = await getOwnedVenue(admin, actor.id, venueId);
  const returnUrl = `${baseUrl}/merchant/settings`;

  if (mode === "simulated") {
    await admin.from("venue_payment_settings").upsert({
      venue_id: venue.id,
      billing_payment_method_id: "pm_sim_sepa_debit",
      billing_payment_method_type: "sepa_debit",
      billing_payment_method_label: "SEPA Direct Debit ···· 3000 (simulated)",
    });
    return { url: `${returnUrl}?billing=saved` };
  }

  const stripe = getStripe();
  const { data: settings } = await admin
    .from("venue_payment_settings")
    .select("stripe_customer_id")
    .eq("venue_id", venue.id)
    .maybeSingle();
  let customerId = settings?.stripe_customer_id ?? null;
  if (!customerId) {
    const customer = await stripe.customers.create(
      { name: venue.name, email: actor.email ?? undefined, metadata: { venue_id: venue.id } },
      { idempotencyKey: `venue_customer_${venue.id}` },
    );
    customerId = customer.id;
    await admin.from("venue_payment_settings").upsert({ venue_id: venue.id, stripe_customer_id: customerId });
  }

  const session = await stripe.checkout.sessions.create({
    mode: "setup",
    customer: customerId,
    allowed_payment_method_types: ["sepa_debit", "card"],
    success_url: `${returnUrl}?billing=saved`,
    cancel_url: `${returnUrl}?billing=cancelled`,
    metadata: { kind: "venue_billing_setup", venue_id: venue.id },
  });
  if (!session.url) throw new ApiError("Stripe didn't return a setup page. Please try again.", 502);
  return { url: session.url };
}

/** checkout.session.completed (setup mode): remember the mandate/card for month-end billing. */
export async function saveBillingMethod(admin: Admin, session: Stripe.Checkout.Session) {
  const venueId = session.metadata?.venue_id;
  if (session.metadata?.kind !== "venue_billing_setup" || !venueId || !session.setup_intent) return;

  const stripe = getStripe();
  const setupIntentId = typeof session.setup_intent === "string" ? session.setup_intent : session.setup_intent.id;
  const setupIntent = await stripe.setupIntents.retrieve(setupIntentId, { expand: ["payment_method"] });
  const method = setupIntent.payment_method;
  if (!method || typeof method === "string") return;

  const isSepa = method.type === "sepa_debit";
  if (!isSepa && method.type !== "card") return;
  const label = isSepa
    ? `SEPA Direct Debit ···· ${method.sepa_debit?.last4 ?? ""}`
    : `${(method.card?.brand ?? "Card").toUpperCase()} ···· ${method.card?.last4 ?? ""}`;

  await admin.from("venue_payment_settings").upsert({
    venue_id: venueId,
    stripe_customer_id: typeof session.customer === "string" ? session.customer : session.customer?.id,
    billing_payment_method_id: method.id,
    billing_payment_method_type: isSepa ? "sepa_debit" : "card",
    billing_payment_method_label: label,
  });
}

// ---------------------------------------------------------------------------------------------
// Month-end billing of unpaid cash commission
// ---------------------------------------------------------------------------------------------

export type BillingRunResult = { venueId: string; outcome: "paid" | "processing" | "failed" | "skipped"; amount: number };

/** Bills one venue's remaining unpaid cash commission to its saved SEPA mandate or card. */
export async function billVenueCommission(
  admin: Admin,
  venueId: string,
  periodStart: string,
  periodEnd: string,
): Promise<BillingRunResult> {
  const mode = paymentsMode();
  const { data: invoice, error: invoiceError } = await admin.rpc("create_commission_invoice", {
    p_venue_id: venueId,
    p_period_start: periodStart,
    p_period_end: periodEnd,
  });
  // A null row means the balance is below the minimum charge and rolls over.
  if (invoiceError || !invoice?.id) {
    if (invoiceError) console.error("Could not open commission invoice", venueId, invoiceError);
    return { venueId, outcome: "skipped", amount: 0 };
  }

  const settle = async (paid: boolean, reason?: string): Promise<BillingRunResult> => {
    const { error } = await admin.rpc("settle_commission_invoice", {
      p_invoice_id: invoice.id,
      p_paid: paid,
      p_reason: reason,
    });
    if (error) throw error;
    return { venueId, outcome: paid ? "paid" : "failed", amount: invoice.amount };
  };

  const { data: billing } = await admin
    .from("venue_payment_settings")
    .select("stripe_customer_id, billing_payment_method_id, billing_payment_method_type")
    .eq("venue_id", venueId)
    .maybeSingle();
  if (!billing?.billing_payment_method_id || !billing.billing_payment_method_type) {
    return settle(false, "No SEPA mandate or card on file.");
  }
  if (mode === "simulated") return settle(true);
  if (mode === "disabled" || !billing.stripe_customer_id) {
    return settle(false, "Card payments are not configured.");
  }

  let intent: Stripe.PaymentIntent;
  try {
    intent = await getStripe().paymentIntents.create(
      commissionInvoiceParams(invoice, {
        customerId: billing.stripe_customer_id,
        paymentMethodId: billing.billing_payment_method_id,
        paymentMethodType: billing.billing_payment_method_type as "sepa_debit" | "card",
      }),
      { idempotencyKey: `commission_invoice_${invoice.id}` },
    );
  } catch (cause) {
    console.error("Commission invoice charge failed", invoice.id, cause);
    return settle(false, stripeErrorMessage(cause, "The charge could not be created."));
  }

  await admin.from("commission_invoices").update({ stripe_payment_intent_id: intent.id }).eq("id", invoice.id);
  if (intent.status === "succeeded") return settle(true);
  // SEPA debits take days; the webhook settles the invoice either way.
  if (intent.status === "processing") return { venueId, outcome: "processing", amount: invoice.amount };
  await getStripe()
    .paymentIntents.cancel(intent.id)
    .catch(() => undefined);
  return settle(false, `Payment needs attention (${intent.status}).`);
}

export async function runMonthlyCommissionBilling(periodStart: string, periodEnd: string): Promise<BillingRunResult[]> {
  const admin = createAdminClient();
  const { data: venues, error } = await admin.from("venues").select("id").gt("unpaid_cash_commission", 0);
  if (error) throw error;

  const results: BillingRunResult[] = [];
  for (const venue of venues) {
    try {
      results.push(await billVenueCommission(admin, venue.id, periodStart, periodEnd));
    } catch (cause) {
      // One venue's failure must not stop the run for the others.
      console.error("Commission billing failed for venue", venue.id, cause);
      results.push({ venueId: venue.id, outcome: "skipped", amount: 0 });
    }
  }
  return results;
}

// ---------------------------------------------------------------------------------------------
// Card readers (Stripe Terminal, server-driven)
// ---------------------------------------------------------------------------------------------

export async function registerReader(
  actor: UserProfile,
  input: { venueId: string; label: string; registrationCode: string },
) {
  const mode = requireCardPayments();
  const admin = createAdminClient();
  const venue = await getOwnedVenue(admin, actor.id, input.venueId);

  if (mode === "simulated") {
    const { data, error } = await admin
      .from("venue_terminal_readers")
      .insert({
        venue_id: venue.id,
        label: input.label,
        stripe_reader_id: `tmr_sim_${crypto.randomUUID().replaceAll("-", "").slice(0, 16)}`,
        is_simulated: true,
      })
      .select()
      .single();
    if (error) throw dbError(error);
    return data;
  }

  const stripe = getStripe();
  try {
    const { data: settings } = await admin
      .from("venue_payment_settings")
      .select("stripe_terminal_location_id")
      .eq("venue_id", venue.id)
      .maybeSingle();
    let locationId = settings?.stripe_terminal_location_id ?? null;
    if (!locationId) {
      const location = await stripe.terminal.locations.create(
        {
          display_name: venue.name,
          address: { line1: venue.address, city: venue.city, country: venue.country },
          metadata: { venue_id: venue.id },
        },
        { idempotencyKey: `terminal_location_${venue.id}` },
      );
      locationId = location.id;
      await admin
        .from("venue_payment_settings")
        .upsert({ venue_id: venue.id, stripe_terminal_location_id: locationId });
    }

    const reader = await stripe.terminal.readers.create({
      registration_code: input.registrationCode,
      label: input.label,
      location: locationId,
      metadata: { venue_id: venue.id },
    });
    const { data, error } = await admin
      .from("venue_terminal_readers")
      .insert({
        venue_id: venue.id,
        label: input.label,
        stripe_reader_id: reader.id,
        is_simulated: reader.device_type.startsWith("simulated"),
      })
      .select()
      .single();
    if (error) throw dbError(error);
    return data;
  } catch (cause) {
    if (cause instanceof ApiError) throw cause;
    console.error("Reader registration failed", cause);
    throw new ApiError(stripeErrorMessage(cause, "The reader couldn't be registered. Check the pairing code."), 502);
  }
}

export async function removeReader(actor: UserProfile, readerId: string) {
  const admin = createAdminClient();
  const { data: reader } = await admin
    .from("venue_terminal_readers")
    .select("id, stripe_reader_id, is_simulated, venue:venues!inner(owner_id)")
    .eq("id", readerId)
    .maybeSingle();
  if (!reader || reader.venue.owner_id !== actor.id) throw new ApiError("Reader not found.", 404);

  if (paymentsMode() === "stripe" && !reader.stripe_reader_id.startsWith("tmr_sim_")) {
    await getStripe()
      .terminal.readers.del(reader.stripe_reader_id)
      .catch((cause) => console.error("Could not delete reader in Stripe", cause));
  }
  await admin.from("venue_terminal_readers").delete().eq("id", reader.id);
}

// ---------------------------------------------------------------------------------------------
// Bank payout history
// ---------------------------------------------------------------------------------------------

export type PayoutRow = {
  id: string;
  amount: number;
  arrivalDate: string;
  status: string;
  simulated: boolean;
};

export async function listPayouts(actor: UserProfile, venueId: string): Promise<PayoutRow[]> {
  const mode = paymentsMode();
  const admin = createAdminClient();
  const venue = await getOwnedVenue(admin, actor.id, venueId);
  if (!venue.stripe_account_id) return [];

  if (mode === "stripe") {
    const payouts = await getStripe().payouts.list({ limit: 30 }, { stripeAccount: venue.stripe_account_id });
    return payouts.data.map((payout) => ({
      id: payout.id,
      amount: payout.amount,
      arrivalDate: new Date(payout.arrival_date * 1000).toISOString().slice(0, 10),
      status: payout.status,
      simulated: false,
    }));
  }
  if (mode === "disabled") return [];

  // Simulation: one payout per day of card takings, arriving the next day.
  const { data: paid } = await admin
    .from("transactions")
    .select("bill_amount, platform_fee_2_percent, netted_cash_fee, processing_fee_passthrough, paid_at")
    .eq("venue_id", venue.id)
    .eq("status", "paid")
    .neq("payment_method", "cash")
    .not("paid_at", "is", null)
    .order("paid_at", { ascending: false })
    .limit(1000);

  const byDay = new Map<string, number>();
  const dayFormat = new Intl.DateTimeFormat("en-CA", { timeZone: venue.timezone });
  for (const row of paid ?? []) {
    const day = dayFormat.format(new Date(row.paid_at!));
    const net = row.bill_amount - row.platform_fee_2_percent - row.netted_cash_fee - row.processing_fee_passthrough;
    byDay.set(day, (byDay.get(day) ?? 0) + net);
  }
  const today = dayFormat.format(new Date());
  return [...byDay.entries()].slice(0, 30).map(([day, amount]) => {
    const arrival = new Date(`${day}T12:00:00Z`);
    arrival.setUTCDate(arrival.getUTCDate() + 1);
    const arrivalDate = arrival.toISOString().slice(0, 10);
    return {
      id: `po_sim_${day}`,
      amount,
      arrivalDate,
      status: arrivalDate <= today ? "paid" : "in_transit",
      simulated: true,
    };
  });
}
