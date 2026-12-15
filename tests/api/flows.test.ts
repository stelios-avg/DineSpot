import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { APP_URL, appAvailable, signedOut, signIn, type Session } from "../helpers/http";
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

const available = (await supabaseAvailable()) && (await appAvailable());
if (!available) console.warn("Skipping HTTP tests: needs local Supabase and the app on http://localhost:3000.");

const status = async (table: "reservations" | "transactions", id: string) =>
  (await admin.from(table).select("status").eq("id", id).single()).data?.status;

/** End-to-end over HTTP against the running app, with payments in simulation mode. */
describe.skipIf(!available)("API routes (simulated payments)", () => {
  let owner: TestUser;
  let customer: TestUser;
  let otherCustomer: TestUser;
  let rival: TestUser;
  let ownerSession: Session;
  let customerSession: Session;
  let otherCustomerSession: Session;
  let rivalSession: Session;
  let venueId: string;
  let tables: string[];
  let day = 2;

  const seat = (tableIndex: number) => seatBooking(customer, owner, tables[tableIndex], day++);

  beforeAll(async () => {
    [owner, customer, otherCustomer, rival] = await Promise.all([
      createUser("merchant"),
      createUser("customer"),
      createUser("customer"),
      createUser("merchant"),
    ]);
    [ownerSession, customerSession, otherCustomerSession, rivalSession] = await Promise.all(
      [owner, customer, otherCustomer, rival].map((user) => signIn(user.email)),
    );
    venueId = (await createVenue(owner.id, { stripe_account_id: null, stripe_onboarding_complete: false })).id;
    tables = [];
    for (const number of ["1", "2", "3"]) tables.push((await createTable(venueId, number)).id);
  });
  afterAll(cleanup);

  it("serves the public pages and protects the private areas", async () => {
    expect((await signedOut().get("/")).status).toBe(200);
    const venuePage = await signedOut().get(`/venues/${venueId}`);
    expect(venuePage.status).toBe(307);
    expect(new URL(venuePage.headers.get("location")!, APP_URL).pathname).toBe("/");

    for (const path of ["/merchant", "/merchant/financials", "/admin"]) {
      const response = await signedOut().get(path);
      expect(response.status, path).toBe(307);
      expect(response.headers.get("location"), path).toContain("/login");
    }
    expect((await ownerSession.get("/merchant")).status).toBe(200);
    expect((await ownerSession.get("/merchant/floor-plan")).status).toBe(200);
    expect((await ownerSession.get("/merchant/financials")).status).toBe(200);
    const guestBookings = await customerSession.get("/reservations");
    expect(guestBookings.status).toBe(307);
    expect(new URL(guestBookings.headers.get("location")!, APP_URL).pathname).toBe("/");

    // The wrong role is sent away (a streamed redirect) and receives none of the area's data.
    const { data: venue } = await admin.from("venues").select("name").eq("id", venueId).single();
    expect(await (await ownerSession.get("/merchant")).text()).toContain(venue!.name);
    for (const [session, path, target] of [
      [customerSession, "/merchant", "/"],
      [customerSession, "/admin", "/"],
      [ownerSession, "/admin", "/merchant"],
    ] as const) {
      const html = await (await session.get(path)).text();
      expect(html, path).toContain(`NEXT_REDIRECT;replace;${target};307`);
      expect(html, path).not.toContain(venue!.name);
    }
  });

  it("signs a restaurant in with its own code and rejects any other code", async () => {
    const { data, error } = await admin.from("venues").select("staff_login_code").eq("id", venueId).single();
    expect(error).toBeNull();
    expect((await signedOut().post("/api/staff/login", { code: "NOPE-NOPE" })).status).toBe(401);
    expect((await signedOut().post("/api/staff/login", { code: data!.staff_login_code })).status).toBe(200);
  });

  it("rejects unauthenticated, wrong-role, cross-origin and malformed requests", async () => {
    const reservation = await seat(0);
    const body = { reservationId: reservation.id, billAmount: 5_000, method: "in_app" };

    expect((await signedOut().post("/api/checkout/request", body)).status).toBe(401);
    expect((await customerSession.post("/api/checkout/request", body)).status).toBe(403);
    expect((await ownerSession.post("/api/checkout/request", body, { origin: "https://evil.example" })).status).toBe(403);
    expect((await ownerSession.post("/api/checkout/request", { ...body, billAmount: -5 })).status).toBe(400);
    expect((await ownerSession.post("/api/checkout/request", { ...body, billAmount: 12.5 })).status).toBe(400);
    expect((await ownerSession.post("/api/checkout/request", { ...body, method: "cash" })).status).toBe(400);
    // Another venue's owner gets the same answer as for a reservation that doesn't exist.
    expect((await rivalSession.post("/api/checkout/request", body)).status).toBe(404);

    const { data } = await admin.from("transactions").select("id").eq("reservation_id", reservation.id);
    expect(data).toEqual([]);
    await owner.client.rpc("checkout_cash", { p_reservation_id: reservation.id, p_bill_amount: 36_500 });
  });

  it("requires Stripe onboarding before card payments, then onboards in simulation", async () => {
    const reservation = await seat(0);
    const body = { reservationId: reservation.id, billAmount: 5_000, method: "in_app" };
    const blocked = await ownerSession.post("/api/checkout/request", body);
    expect(blocked.status).toBe(400);
    expect(blocked.body.error).toMatch(/Finish Stripe onboarding/);

    expect((await rivalSession.post("/api/stripe/connect/onboard", { venueId })).status).toBe(404);
    expect((await customerSession.post("/api/stripe/connect/onboard", { venueId })).status).toBe(403);
    const onboarded = await ownerSession.post("/api/stripe/connect/onboard", { venueId });
    expect(onboarded.status).toBe(200);
    expect(onboarded.body.url).toContain("/merchant/settings");

    const connect = await ownerSession.post("/api/stripe/connect/status", { venueId });
    expect(connect.body).toMatchObject({ mode: "simulated", connected: true, onboardingComplete: true });

    await owner.client.rpc("checkout_cash", { p_reservation_id: reservation.id, p_bill_amount: 1_000 });
  });

  it("option A: waiter sends the bill, the guest pays in the app, the table is freed", async () => {
    // The venue owes 730 + 20 cents of cash commission from the bills above.
    const reservation = await seat(0);
    const sent = await ownerSession.post("/api/checkout/request", {
      reservationId: reservation.id,
      billAmount: 10_000,
      method: "in_app",
    });
    expect(sent.status).toBe(200);
    const bill = sent.body.transaction;
    expect(bill).toMatchObject({
      status: "requested",
      bill_amount: 10_000,
      platform_fee_2_percent: 200,
      netted_cash_fee: 750,
    });

    // The guest sees the bill, without the venue's fee breakdown.
    const { data: myBills } = await customer.client.rpc("get_my_bills");
    const mine = myBills!.find((row) => row.transaction_id === bill.id);
    expect(mine).toMatchObject({ bill_amount: 10_000, status: "requested", payment_method: "in_app" });
    expect(mine).not.toHaveProperty("netted_cash_fee");

    // Only that guest can open or pay it.
    expect((await otherCustomerSession.post("/api/payments/intent", { transactionId: bill.id })).status).toBe(404);
    expect(
      (await otherCustomerSession.post("/api/payments/simulate", { transactionId: bill.id, outcome: "success" })).status,
    ).toBe(404);
    expect((await ownerSession.post("/api/payments/simulate", { transactionId: bill.id, outcome: "success" })).status).toBe(403);
    expect(await status("transactions", bill.id)).toBe("requested");

    const sheet = await customerSession.post("/api/payments/intent", { transactionId: bill.id });
    expect(sheet.status).toBe(200);
    expect(sheet.body).toMatchObject({ mode: "simulated", amount: 10_000 });

    // A declined card leaves the bill open for another attempt.
    const declined = await customerSession.post("/api/payments/simulate", { transactionId: bill.id, outcome: "decline" });
    expect(declined.status).toBe(402);
    expect(await status("transactions", bill.id)).toBe("requested");
    expect(await status("reservations", reservation.id)).toBe("seated");

    const paid = await customerSession.post("/api/payments/simulate", { transactionId: bill.id, outcome: "success" });
    expect(paid.status).toBe(200);
    expect(await status("transactions", bill.id)).toBe("paid");
    expect(await status("reservations", reservation.id)).toBe("completed");

    const { data: venue } = await admin.from("venues").select("unpaid_cash_commission").eq("id", venueId).single();
    expect(venue?.unpaid_cash_commission).toBe(0);

    // Paying twice is refused.
    const again = await customerSession.post("/api/payments/simulate", { transactionId: bill.id, outcome: "success" });
    expect(again.status).toBe(409);
  });

  it("option B: card reader checkout on a simulated reader", async () => {
    expect((await rivalSession.post("/api/terminal/readers", { venueId, label: "Bar", registrationCode: "simulated-wpe" })).status).toBe(404);
    const registered = await ownerSession.post("/api/terminal/readers", {
      venueId,
      label: "Front counter",
      registrationCode: "simulated-wpe",
    });
    expect(registered.status).toBe(200);
    const reader = registered.body.reader;

    const walkIn = await owner.client.rpc("create_walk_in", { p_table_id: tables[1], p_party_size: 2 });
    const noReader = await ownerSession.post("/api/checkout/request", {
      reservationId: walkIn.data!.id,
      billAmount: 4_200,
      method: "tap_to_pay",
    });
    expect(noReader.status).toBe(400);
    expect(noReader.body.error).toMatch(/Choose a card reader/);

    const sent = await ownerSession.post("/api/checkout/request", {
      reservationId: walkIn.data!.id,
      billAmount: 4_200,
      method: "tap_to_pay",
      readerId: reader.id,
    });
    expect(sent.status).toBe(200);
    // Walk-ins carry no commission.
    expect(sent.body.transaction).toMatchObject({ status: "processing", platform_fee_2_percent: 0 });

    expect((await rivalSession.post("/api/terminal/simulate-tap", { transactionId: sent.body.transaction.id })).status).toBe(404);
    const tapped = await ownerSession.post("/api/terminal/simulate-tap", { transactionId: sent.body.transaction.id });
    expect(tapped.status).toBe(200);
    expect(await status("transactions", sent.body.transaction.id)).toBe("paid");
    expect(await status("reservations", walkIn.data!.id)).toBe("completed");

    expect((await rivalSession.post("/api/terminal/readers", { readerId: reader.id }, { method: "DELETE" })).status).toBe(404);
    expect((await ownerSession.post("/api/terminal/readers", { readerId: reader.id }, { method: "DELETE" })).status).toBe(200);
  });

  it("lets staff withdraw a sent bill and switch to cash", async () => {
    const reservation = await seat(2);
    const sent = await ownerSession.post("/api/checkout/request", {
      reservationId: reservation.id,
      billAmount: 6_000,
      method: "in_app",
    });
    const id = sent.body.transaction.id;

    expect((await rivalSession.post("/api/checkout/cancel", { transactionId: id })).status).toBe(404);
    expect((await customerSession.post("/api/checkout/cancel", { transactionId: id })).status).toBe(403);
    expect((await ownerSession.post("/api/checkout/cancel", { transactionId: id })).status).toBe(200);
    expect(await status("transactions", id)).toBe("cancelled");
    expect((await customerSession.post("/api/payments/simulate", { transactionId: id, outcome: "success" })).status).toBe(409);

    const cash = await owner.client.rpc("checkout_cash", { p_reservation_id: reservation.id, p_bill_amount: 6_000 });
    expect(cash.data).toMatchObject({ payment_method: "cash", platform_fee_2_percent: 120 });
    expect(await status("reservations", reservation.id)).toBe("completed");
  });

  it("lists the venue's payouts to its owner only", async () => {
    const payouts = await ownerSession.post("/api/stripe/payouts", { venueId });
    expect(payouts.status).toBe(200);
    // 10,000 - 200 commission - 750 netted, plus the 4,200 walk-in card bill.
    expect(payouts.body.payouts).toMatchObject([{ amount: 13_250, simulated: true }]);
    expect((await rivalSession.post("/api/stripe/payouts", { venueId })).status).toBe(404);
  });

  it("locks down the webhook and the billing cron", async () => {
    const unsigned = await signedOut().post("/api/stripe/webhook", { type: "payment_intent.succeeded" });
    expect(unsigned.status).toBe(400);

    expect((await signedOut().get("/api/cron/monthly-commission-billing")).status).toBe(401);
    const wrong = await fetch(`${APP_URL}/api/cron/monthly-commission-billing`, {
      headers: { authorization: "Bearer not-the-secret" },
    });
    expect(wrong.status).toBe(401);
  });
});
