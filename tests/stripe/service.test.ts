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
import type { UserProfile } from "@/lib/types";

const available = (await supabaseAvailable()) && (await stripeMockAvailable());
if (!available) console.warn("Skipping Stripe request tests: needs local Supabase and stripe-mock on :12111.");

/**
 * Runs the real Stripe code paths against stripe-mock, which rejects any request whose
 * parameters don't match Stripe's API spec. It does not move money or simulate outcomes.
 */
describe.skipIf(!available)("Stripe Connect integration (request validation against stripe-mock)", () => {
  let service: typeof import("@/lib/payments/service");
  let stripeRequests: { method: string; path: string }[];
  let owner: TestUser;
  let customer: TestUser;
  let ownerProfile: UserProfile;
  let customerProfile: UserProfile;
  let venueId: string;
  let tables: string[];
  let day = 2;

  const profile = (user: TestUser, role: "merchant" | "customer"): UserProfile => ({
    id: user.id,
    name: "Test",
    email: user.email,
    phone: null,
    role,
    no_show_count: 0,
  });
  const transaction = async (id: string) =>
    (await admin.from("transactions").select("*").eq("id", id).single()).data!;

  beforeAll(async () => {
    useStripeMock();
    service = await import("@/lib/payments/service");
    const { getStripe } = await import("@/lib/payments/stripe");
    stripeRequests = [];
    getStripe().on("request", (event: { method: string; path: string }) => stripeRequests.push({ method: event.method, path: event.path }));

    [owner, customer] = await Promise.all([createUser("merchant"), createUser("customer")]);
    ownerProfile = profile(owner, "merchant");
    customerProfile = profile(customer, "customer");
    venueId = (await createVenue(owner.id, { stripe_account_id: null, stripe_onboarding_complete: false })).id;
    tables = [];
    for (const number of ["1", "2", "3"]) tables.push((await createTable(venueId, number)).id);
  });
  afterAll(async () => {
    await admin.from("customer_payment_profiles").delete().eq("user_id", customer?.id ?? crypto.randomUUID());
    await cleanup();
  });

  it("onboards a venue as an Express connected account with daily payouts", async () => {
    const { url } = await service.startConnectOnboarding(ownerProfile, venueId);
    expect(url).toMatch(/^https:\/\//);
    expect(stripeRequests.map((request) => `${request.method} ${request.path}`)).toEqual([
      "POST /v1/accounts",
      "POST /v1/account_links",
    ]);

    const { data: venue } = await admin
      .from("venues")
      .select("stripe_account_id, stripe_onboarding_complete")
      .eq("id", venueId)
      .single();
    expect(venue?.stripe_account_id).toMatch(/^acct_/);
    // Creating the account is not enough: Stripe has to confirm charges and payouts first.
    expect(venue?.stripe_onboarding_complete).toBe(false);

    const status = await service.getConnectStatus(ownerProfile, venueId);
    expect(status).toMatchObject({ mode: "stripe", connected: true });
    expect((await service.createExpressDashboardLink(ownerProfile, venueId)).url).toMatch(/^https:\/\//);
    expect(Array.isArray(await service.listPayouts(ownerProfile, venueId))).toBe(true);
  });

  it("refuses to act on another owner's venue", async () => {
    const stranger = await createUser("merchant");
    await expect(service.startConnectOnboarding(profile(stranger, "merchant"), venueId)).rejects.toThrow(/not found/i);
    await expect(service.listPayouts(profile(stranger, "merchant"), venueId)).rejects.toThrow(/not found/i);
  });

  it("option A: creates one destination-charge PaymentIntent per bill and a customer session", async () => {
    await admin.from("venues").update({ stripe_onboarding_complete: true, unpaid_cash_commission: 730 }).eq("id", venueId);
    const reservation = await seatBooking(customer, owner, tables[0], day++);
    const bill = await service.requestCheckout({
      actor: ownerProfile,
      reservationId: reservation.id,
      billAmount: 10_000,
      method: "in_app",
    });
    expect(bill).toMatchObject({ status: "requested", platform_fee_2_percent: 200, netted_cash_fee: 730 });

    stripeRequests.length = 0;
    const session = await service.startGuestPayment(customerProfile, bill.id);
    expect(session).toMatchObject({ mode: "stripe", amount: 10_000, publishableKey: "pk_test_123" });
    if (session.mode !== "stripe") throw new Error("expected a Stripe session");
    expect(session.clientSecret).toBeTruthy();
    expect(session.customerSessionClientSecret).toBeTruthy();
    expect(stripeRequests.map((request) => `${request.method} ${request.path}`)).toEqual([
      "POST /v1/customers",
      "POST /v1/payment_intents",
      "POST /v1/customer_sessions",
    ]);
    expect((await transaction(bill.id)).stripe_payment_intent_id).toMatch(/^pi_/);

    // Reopening the sheet reuses the bill's intent instead of creating a second charge.
    stripeRequests.length = 0;
    await service.startGuestPayment(customerProfile, bill.id);
    expect(stripeRequests.filter((request) => request.method === "POST" && request.path === "/v1/payment_intents")).toEqual([]);

    // Another guest can't open someone else's bill.
    const other = await createUser("customer");
    await expect(service.startGuestPayment(profile(other, "customer"), bill.id)).rejects.toThrow(/not found/i);

    // Withdrawing the bill cancels the intent in Stripe before the database lets it go.
    stripeRequests.length = 0;
    const cancelled = await service.cancelCheckout(ownerProfile, bill.id);
    expect(cancelled.status).toBe("cancelled");
    expect(stripeRequests.some((request) => /^\/v1\/payment_intents\/pi_.+\/cancel$/.test(request.path))).toBe(true);
    await expect(service.startGuestPayment(customerProfile, bill.id)).rejects.toThrow(/no longer waiting/);
  });

  it("option B: registers a reader and hands a card-present destination charge to it", async () => {
    const reader = await service.registerReader(ownerProfile, {
      venueId,
      label: "Front counter",
      registrationCode: "simulated-wpe",
    });
    expect(reader.stripe_reader_id).toMatch(/^tmr_/);

    const { data: reservation } = await admin
      .from("reservations")
      .select("id")
      .eq("venue_id", venueId)
      .eq("status", "seated")
      .single();

    stripeRequests.length = 0;
    const bill = await service.requestCheckout({
      actor: ownerProfile,
      reservationId: reservation!.id,
      billAmount: 8_600,
      method: "tap_to_pay",
      readerId: reader.id,
    });
    expect(bill).toMatchObject({ status: "processing", payment_method: "tap_to_pay", netted_cash_fee: 730 });
    expect(stripeRequests.map((request) => `${request.method} ${request.path}`)).toEqual([
      "POST /v1/payment_intents",
      `POST /v1/terminal/readers/${reader.stripe_reader_id}/process_payment_intent`,
    ]);
    const stored = await transaction(bill.id);
    expect(stored.stripe_payment_intent_id).toMatch(/^pi_/);
    expect(stored.terminal_reader_id).toBe(reader.stripe_reader_id);

    // A reader that belongs to another venue is never used.
    const rival = await createUser("merchant");
    const rivalVenue = await createVenue(rival.id);
    const rivalTable = await createTable(rivalVenue.id, "1");
    const rivalReservation = await seatBooking(customer, rival, rivalTable.id, day++);
    await expect(
      service.requestCheckout({
        actor: profile(rival, "merchant"),
        reservationId: rivalReservation.id,
        billAmount: 5_000,
        method: "tap_to_pay",
        readerId: reader.id,
      }),
    ).rejects.toThrow(/Choose a card reader/);

    await service.cancelCheckout(ownerProfile, bill.id);
    await service.removeReader(ownerProfile, reader.id);
    const { data: readers } = await admin.from("venue_terminal_readers").select("id").eq("venue_id", venueId);
    expect(readers).toEqual([]);
  });

  it("month end: sets up SEPA/card billing and charges the saved method off-session", async () => {
    const { url } = await service.startBillingSetup(ownerProfile, venueId);
    expect(url).toMatch(/^https:\/\//);
    const { data: settings } = await admin
      .from("venue_payment_settings")
      .select("stripe_customer_id")
      .eq("venue_id", venueId)
      .single();
    expect(settings?.stripe_customer_id).toMatch(/^cus_/);

    // Without a saved mandate the invoice fails and the debt stays on the ledger.
    const noMethod = await service.billVenueCommission(admin, venueId, "2026-11-01", "2026-11-30");
    expect(noMethod).toMatchObject({ outcome: "failed", amount: 730 });

    await admin
      .from("venue_payment_settings")
      .update({ billing_payment_method_id: "pm_card_visa", billing_payment_method_type: "card" })
      .eq("venue_id", venueId);
    stripeRequests.length = 0;
    const result = await service.billVenueCommission(admin, venueId, "2026-11-01", "2026-11-30");
    expect(stripeRequests[0]).toEqual({ method: "POST", path: "/v1/payment_intents" });
    // stripe-mock always answers with an unconfirmed intent, so nothing is marked as collected.
    expect(result).toMatchObject({ outcome: "failed", amount: 730 });
    const { data: venue } = await admin.from("venues").select("unpaid_cash_commission").eq("id", venueId).single();
    expect(venue?.unpaid_cash_commission).toBe(730);
    await admin.from("venue_payment_settings").delete().eq("venue_id", venueId);
  });
});
