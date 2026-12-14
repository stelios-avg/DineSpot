import Stripe from "stripe";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { stripeMockAvailable, useStripeMock } from "../helpers/stripe-mock";
import {
  admin,
  cleanup,
  createTable,
  createUser,
  createVenue,
  seatBooking,
  supabaseAvailable,
  type TestUser,
} from "../helpers/supabase";

const available = (await supabaseAvailable()) && (await stripeMockAvailable());

const PLATFORM_SECRET = "whsec_test_platform";
const CONNECT_SECRET = "whsec_test_connect";

/** Calls the real webhook handler with events signed the way Stripe signs them. */
describe.skipIf(!available)("Stripe webhook", () => {
  let POST: (request: Request) => Promise<Response>;
  let owner: TestUser;
  let customer: TestUser;
  let venueId: string;
  let accountId: string;
  let tables: string[];
  let day = 2;
  const eventIds: string[] = [];

  function deliver(type: string, object: Record<string, unknown>, options: { secret?: string; id?: string } = {}) {
    const id = options.id ?? `evt_test_${crypto.randomUUID().replaceAll("-", "")}`;
    eventIds.push(id);
    const payload = JSON.stringify({ id, object: "event", type, data: { object } });
    const signature = Stripe.webhooks.generateTestHeaderString({ payload, secret: options.secret ?? PLATFORM_SECRET });
    return POST(
      new Request("http://localhost/api/stripe/webhook", {
        method: "POST",
        headers: { "stripe-signature": signature },
        body: payload,
      }),
    );
  }

  const intent = (bill: { id: string }, extra: Record<string, unknown> = {}) => ({
    id: `pi_test_${bill.id.replaceAll("-", "")}`,
    object: "payment_intent",
    metadata: { kind: "bill", transaction_id: bill.id },
    ...extra,
  });

  const openBill = async (tableIndex: number, method: "in_app" | "tap_to_pay" = "in_app") => {
    const reservation = await seatBooking(customer, owner, tables[tableIndex], day++);
    const { data, error } = await admin.rpc("create_payment_request", {
      p_actor_id: owner.id,
      p_reservation_id: reservation.id,
      p_bill_amount: 10_000,
      p_method: method,
    });
    if (error) throw error;
    return { bill: data, reservation };
  };
  const row = async (table: "transactions" | "reservations", id: string) =>
    (await admin.from(table).select("*").eq("id", id).single()).data as Record<string, unknown>;
  const owed = async () =>
    (await admin.from("venues").select("unpaid_cash_commission").eq("id", venueId).single()).data!.unpaid_cash_commission;

  beforeAll(async () => {
    useStripeMock();
    process.env.STRIPE_WEBHOOK_SECRET = PLATFORM_SECRET;
    process.env.STRIPE_CONNECT_WEBHOOK_SECRET = CONNECT_SECRET;
    ({ POST } = await import("@/app/api/stripe/webhook/route"));

    [owner, customer] = await Promise.all([createUser("merchant"), createUser("customer")]);
    const venue = await createVenue(owner.id, { unpaid_cash_commission: 730 });
    venueId = venue.id;
    accountId = venue.stripe_account_id!;
    tables = [];
    for (const number of ["1", "2", "3"]) tables.push((await createTable(venueId, number)).id);
  });
  afterAll(async () => {
    await admin.from("stripe_events").delete().in("id", eventIds);
    await cleanup();
  });

  it("rejects unsigned, tampered and wrongly-signed events", async () => {
    const { bill } = await openBill(0);
    const payload = JSON.stringify({
      id: "evt_forged",
      object: "event",
      type: "payment_intent.succeeded",
      data: { object: intent(bill) },
    });
    const request = (headers: Record<string, string>, body = payload) =>
      POST(new Request("http://localhost/api/stripe/webhook", { method: "POST", headers, body }));

    expect((await request({})).status).toBe(400);
    expect((await request({ "stripe-signature": "t=1,v1=deadbeef" })).status).toBe(400);
    const forged = Stripe.webhooks.generateTestHeaderString({ payload, secret: "whsec_attacker" });
    expect((await request({ "stripe-signature": forged })).status).toBe(400);
    const valid = Stripe.webhooks.generateTestHeaderString({ payload, secret: PLATFORM_SECRET });
    expect((await request({ "stripe-signature": valid }, payload.replace("evt_forged", "evt_other"))).status).toBe(400);
    const stale = Stripe.webhooks.generateTestHeaderString({
      payload,
      secret: PLATFORM_SECRET,
      timestamp: Math.floor(Date.now() / 1000) - 3_600,
    });
    expect((await request({ "stripe-signature": stale })).status).toBe(400);

    expect((await row("transactions", bill.id)).status).toBe("requested");
    await admin.rpc("cancel_payment_request", { p_actor_id: owner.id, p_transaction_id: bill.id });
  });

  it("settles a bill once on payment_intent.succeeded, however often Stripe delivers it", async () => {
    const { data: reservation } = await admin
      .from("reservations")
      .select("id")
      .eq("venue_id", venueId)
      .eq("status", "seated")
      .single();
    const { data: bill } = await admin.rpc("create_payment_request", {
      p_actor_id: owner.id,
      p_reservation_id: reservation!.id,
      p_bill_amount: 10_000,
      p_method: "in_app",
    });
    expect(bill!.netted_cash_fee).toBe(730);

    const processing = await deliver("payment_intent.processing", intent(bill!));
    expect(processing.status).toBe(200);
    expect((await row("transactions", bill!.id)).status).toBe("processing");

    const eventId = `evt_test_${crypto.randomUUID().replaceAll("-", "")}`;
    const first = await deliver("payment_intent.succeeded", intent(bill!), { id: eventId });
    expect(await first.json()).toEqual({ received: true });
    expect(await row("transactions", bill!.id)).toMatchObject({ status: "paid" });
    expect((await row("reservations", reservation!.id)).status).toBe("completed");
    expect(await owed()).toBe(0);

    const replay = await deliver("payment_intent.succeeded", intent(bill!), { id: eventId });
    expect(await replay.json()).toEqual({ received: true, duplicate: true });
    // A different event for the same payment is also harmless.
    expect((await deliver("payment_intent.succeeded", intent(bill!))).status).toBe(200);
    expect(await owed()).toBe(0);
    const { data: ledger } = await admin
      .from("commission_ledger")
      .select("amount")
      .eq("venue_id", venueId)
      .eq("entry_type", "netted_from_digital_payment");
    expect(ledger).toEqual([{ amount: -730 }]);
  });

  it("reopens an in-app bill after a decline and closes a reader request", async () => {
    const inApp = await openBill(1);
    const declined = await deliver(
      "payment_intent.payment_failed",
      intent(inApp.bill, { last_payment_error: { message: "Your card has insufficient funds." } }),
    );
    expect(declined.status).toBe(200);
    expect(await row("transactions", inApp.bill.id)).toMatchObject({
      status: "requested",
      failure_reason: "Your card has insufficient funds.",
    });
    expect((await row("reservations", inApp.reservation.id)).status).toBe("seated");
    await admin.rpc("cancel_payment_request", { p_actor_id: owner.id, p_transaction_id: inApp.bill.id });

    const reader = await openBill(2, "tap_to_pay");
    await deliver("payment_intent.payment_failed", intent(reader.bill, { last_payment_error: { message: "Card declined." } }));
    expect(await row("transactions", reader.bill.id)).toMatchObject({ status: "failed", failure_reason: "Card declined." });
    expect((await row("reservations", reader.reservation.id)).status).toBe("seated");
  });

  it("settles month-end commission invoices from the webhook", async () => {
    await admin.from("venues").update({ unpaid_cash_commission: 2_150 }).eq("id", venueId);
    const { data: invoice } = await admin.rpc("create_commission_invoice", {
      p_venue_id: venueId,
      p_period_start: "2026-11-01",
      p_period_end: "2026-11-30",
    });
    const object = {
      id: "pi_test_invoice",
      object: "payment_intent",
      metadata: { kind: "commission_invoice", invoice_id: invoice!.id },
    };

    // SEPA debits can sit in processing for days; nothing is credited until they clear.
    await deliver("payment_intent.processing", object);
    expect(await owed()).toBe(2_150);

    await deliver("payment_intent.succeeded", object);
    await deliver("payment_intent.succeeded", object);
    expect(await owed()).toBe(0);
    const { data: settled } = await admin.from("commission_invoices").select("status").eq("id", invoice!.id).single();
    expect(settled?.status).toBe("paid");
  });

  it("tracks Connect onboarding from account.updated on the Connect endpoint", async () => {
    await admin.from("venues").update({ stripe_onboarding_complete: false }).eq("id", venueId);
    const account = (overrides: Record<string, boolean>) => ({
      id: accountId,
      object: "account",
      charges_enabled: true,
      payouts_enabled: true,
      details_submitted: true,
      ...overrides,
    });
    const complete = async () =>
      (await admin.from("venues").select("stripe_onboarding_complete").eq("id", venueId).single()).data!
        .stripe_onboarding_complete;

    await deliver("account.updated", account({ payouts_enabled: false }), { secret: CONNECT_SECRET });
    expect(await complete()).toBe(false);
    await deliver("account.updated", account({}), { secret: CONNECT_SECRET });
    expect(await complete()).toBe(true);
    // Stripe can switch charges off again later (for example missing documents).
    await deliver("account.updated", account({ charges_enabled: false }), { secret: CONNECT_SECRET });
    expect(await complete()).toBe(false);
  });
});
