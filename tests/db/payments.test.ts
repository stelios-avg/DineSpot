import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  admin,
  anon,
  cleanup,
  createTable,
  createUser,
  createVenue,
  seatBooking,
  supabaseAvailable,
  type TestUser,
} from "../helpers/supabase";

const available = await supabaseAvailable();

async function owed(venueId: string): Promise<number> {
  const { data, error } = await admin.from("venues").select("unpaid_cash_commission").eq("id", venueId).single();
  if (error) throw error;
  return data.unpaid_cash_commission;
}

async function reservationStatus(id: string): Promise<string> {
  const { data, error } = await admin.from("reservations").select("status").eq("id", id).single();
  if (error) throw error;
  return data.status;
}

describe.skipIf(!available)("checkout and commission ledger", () => {
  let merchant: TestUser;
  let customer: TestUser;
  let venueId: string;
  let tables: string[];
  let day = 2;

  const openBill = (reservationId: string, amount: number, method: "in_app" | "tap_to_pay" = "in_app") =>
    admin.rpc("create_payment_request", {
      p_actor_id: merchant.id,
      p_reservation_id: reservationId,
      p_bill_amount: amount,
      p_method: method,
    });

  /** Each call books a different day so one guest can be seated at several tables. */
  const seat = (tableIndex: number) => seatBooking(customer, merchant, tables[tableIndex], day++);

  beforeAll(async () => {
    [merchant, customer] = await Promise.all([createUser("merchant"), createUser("customer")]);
    const venue = await createVenue(merchant.id);
    venueId = venue.id;
    tables = [];
    for (const number of ["1", "2", "3", "4"]) tables.push((await createTable(venueId, number)).id);
  });
  afterAll(cleanup);

  it("option C: logs a cash bill, adds 2% to the venue's owed commission and frees the table", async () => {
    const reservation = await seat(0);
    const { data, error } = await merchant.client.rpc("checkout_cash", {
      p_reservation_id: reservation.id,
      p_bill_amount: 36_500,
    });
    expect(error).toBeNull();
    expect(data).toMatchObject({
      payment_method: "cash",
      status: "paid",
      bill_amount: 36_500,
      platform_fee_2_percent: 730,
      netted_cash_fee: 0,
      stripe_payment_intent_id: null,
    });
    expect(await owed(venueId)).toBe(730);
    expect(await reservationStatus(reservation.id)).toBe("completed");

    const { data: ledger } = await admin.from("commission_ledger").select("*").eq("venue_id", venueId);
    expect(ledger).toHaveLength(1);
    expect(ledger![0]).toMatchObject({ entry_type: "cash_commission_accrued", amount: 730, balance_after: 730 });
  });

  it("walk-ins pay 0% commission in cash", async () => {
    const walkIn = await merchant.client.rpc("create_walk_in", { p_table_id: tables[0], p_party_size: 3 });
    expect(walkIn.error).toBeNull();
    expect(walkIn.data).toMatchObject({ is_walk_in: true, status: "seated", customer_id: null });

    const { data } = await merchant.client.rpc("checkout_cash", {
      p_reservation_id: walkIn.data!.id,
      p_bill_amount: 10_000,
    });
    expect(data?.platform_fee_2_percent).toBe(0);
    expect(await owed(venueId)).toBe(730);
  });

  it("option A: nets the owed cash commission into the next digital payment", async () => {
    const reservation = await seat(0);
    const { data: bill, error } = await openBill(reservation.id, 10_000);
    expect(error).toBeNull();
    expect(bill).toMatchObject({
      status: "requested",
      payment_method: "in_app",
      platform_fee_2_percent: 200,
      netted_cash_fee: 730,
    });
    // Nothing moves until the charge succeeds.
    expect(await owed(venueId)).toBe(730);
    expect(await reservationStatus(reservation.id)).toBe("seated");

    const paid = await admin.rpc("finalize_payment", { p_transaction_id: bill!.id });
    expect(paid.data?.status).toBe("paid");
    expect(await owed(venueId)).toBe(0);
    expect(await reservationStatus(reservation.id)).toBe("completed");

    // Stripe can deliver the same webhook twice.
    const again = await admin.rpc("finalize_payment", { p_transaction_id: bill!.id });
    expect(again.error).toBeNull();
    expect(await owed(venueId)).toBe(0);
    const { data: ledger } = await admin
      .from("commission_ledger")
      .select("amount")
      .eq("venue_id", venueId)
      .eq("entry_type", "netted_from_digital_payment");
    expect(ledger).toEqual([{ amount: -730 }]);
  });

  it("never nets the same debt into two open bills, and releases it when a bill is withdrawn", async () => {
    const cash = await seat(0);
    await merchant.client.rpc("checkout_cash", { p_reservation_id: cash.id, p_bill_amount: 20_000 });
    expect(await owed(venueId)).toBe(400);

    const first = await seat(1);
    const second = await seat(2);
    const billOne = await openBill(first.id, 5_000);
    const billTwo = await openBill(second.id, 5_000, "tap_to_pay");
    expect(billOne.data?.netted_cash_fee).toBe(400);
    expect(billTwo.data).toMatchObject({ netted_cash_fee: 0, status: "processing" });

    const account = await merchant.client.rpc("get_venue_account", { p_venue_id: venueId });
    expect(account.data?.[0]).toMatchObject({ unpaid_cash_commission: 400, earmarked_cash_commission: 400 });

    const cancelled = await admin.rpc("cancel_payment_request", {
      p_actor_id: merchant.id,
      p_transaction_id: billOne.data!.id,
    });
    expect(cancelled.data?.status).toBe("cancelled");
    expect(await reservationStatus(first.id)).toBe("seated");

    const third = await seat(3);
    const billThree = await openBill(third.id, 5_000);
    expect(billThree.data?.netted_cash_fee).toBe(400);

    await admin.rpc("finalize_payment", { p_transaction_id: billTwo.data!.id });
    await admin.rpc("finalize_payment", { p_transaction_id: billThree.data!.id });
    expect(await owed(venueId)).toBe(0);

    // Close the withdrawn bill in cash so the table is free for later tests.
    await merchant.client.rpc("checkout_cash", { p_reservation_id: first.id, p_bill_amount: 5_000 });
    expect(await owed(venueId)).toBe(100);
  });

  it("caps netting at what the bill can absorb and carries the rest forward", async () => {
    await admin.from("venues").update({ unpaid_cash_commission: 5_000 }).eq("id", venueId);
    const reservation = await seat(0);
    const { data: bill } = await openBill(reservation.id, 1_000);
    expect(bill).toMatchObject({ platform_fee_2_percent: 20, netted_cash_fee: 980 });
    await admin.rpc("finalize_payment", { p_transaction_id: bill!.id });
    expect(await owed(venueId)).toBe(4_020);
  });

  it("option B: a declined terminal payment closes the request; a declined in-app payment reopens it", async () => {
    const reservation = await seat(0);
    const terminal = await openBill(reservation.id, 4_000, "tap_to_pay");
    await admin.rpc("fail_payment", { p_transaction_id: terminal.data!.id, p_reason: "Card declined" });
    const { data: failed } = await admin.from("transactions").select("status").eq("id", terminal.data!.id).single();
    expect(failed?.status).toBe("failed");
    expect(await reservationStatus(reservation.id)).toBe("seated");

    const inApp = await openBill(reservation.id, 4_000);
    expect(inApp.error).toBeNull();
    await admin.rpc("mark_payment_processing", { p_transaction_id: inApp.data!.id });
    await admin.rpc("fail_payment", { p_transaction_id: inApp.data!.id, p_reason: "Insufficient funds" });
    const { data: reopened } = await admin
      .from("transactions")
      .select("status, failure_reason")
      .eq("id", inApp.data!.id)
      .single();
    expect(reopened).toEqual({ status: "requested", failure_reason: "Insufficient funds" });

    await admin.rpc("finalize_payment", { p_transaction_id: inApp.data!.id });
    expect(await reservationStatus(reservation.id)).toBe("completed");
  });

  it("guards the checkout rules", async () => {
    const reservation = await seat(0);
    expect((await openBill(reservation.id, 49)).error?.message).toMatch(/start at EUR 0.50/);

    const stranger = await createUser("merchant");
    const foreign = await admin.rpc("create_payment_request", {
      p_actor_id: stranger.id,
      p_reservation_id: reservation.id,
      p_bill_amount: 5_000,
      p_method: "in_app",
    });
    expect(foreign.error).not.toBeNull();

    const bill = await openBill(reservation.id, 5_000);
    expect((await openBill(reservation.id, 5_000)).error?.message).toMatch(/already in progress/);
    const cash = await merchant.client.rpc("checkout_cash", { p_reservation_id: reservation.id, p_bill_amount: 5_000 });
    expect(cash.error?.message).toMatch(/already in progress/);
    await admin.rpc("finalize_payment", { p_transaction_id: bill.data!.id });

    const walkIn = await merchant.client.rpc("create_walk_in", { p_table_id: tables[1], p_party_size: 2 });
    const walkInBill = await openBill(walkIn.data!.id, 5_000);
    expect(walkInBill.error).toBeNull();
    expect(walkInBill.data?.pay_token).toMatch(/^[0-9a-f]{32}$/);
    const seen = await anon().rpc("guest_bill", { p_token: walkInBill.data!.pay_token! });
    expect(seen.data?.[0]).toMatchObject({ bill_amount: 5_000, status: "requested" });
    await admin.rpc("cancel_payment_request", {
      p_actor_id: merchant.id,
      p_transaction_id: walkInBill.data!.id,
    });
    const walkInCard = await openBill(walkIn.data!.id, 5_000, "tap_to_pay");
    expect(walkInCard.data?.platform_fee_2_percent).toBe(0);
    await admin.rpc("finalize_payment", { p_transaction_id: walkInCard.data!.id });
  });

  it("refuses card payments until the venue has finished Stripe onboarding", async () => {
    const owner = await createUser("merchant");
    const venue = await createVenue(owner.id, { stripe_account_id: null, stripe_onboarding_complete: false });
    const table = await createTable(venue.id, "1");
    const reservation = await seatBooking(customer, owner, table.id, day++, "12:00");
    const { error } = await admin.rpc("create_payment_request", {
      p_actor_id: owner.id,
      p_reservation_id: reservation.id,
      p_bill_amount: 5_000,
      p_method: "in_app",
    });
    expect(error?.message).toMatch(/Finish Stripe onboarding/);
  });

  it("monthly fallback: invoices the remaining cash commission and clears it only once collected", async () => {
    const cash = await seat(1);
    await merchant.client.rpc("checkout_cash", { p_reservation_id: cash.id, p_bill_amount: 107_500 });
    const before = await owed(venueId);
    expect(before).toBe(2_150);

    const first = await admin.rpc("create_commission_invoice", {
      p_venue_id: venueId,
      p_period_start: "2026-11-01",
      p_period_end: "2026-11-30",
    });
    expect(first.error).toBeNull();
    expect(first.data).toMatchObject({ amount: before, status: "processing" });

    // While the debit is in flight the balance is earmarked: not netted again, not billed again.
    const reservation = await seat(0);
    const bill = await openBill(reservation.id, 5_000);
    expect(bill.data?.netted_cash_fee).toBe(0);
    await admin.rpc("cancel_payment_request", { p_actor_id: merchant.id, p_transaction_id: bill.data!.id });
    const duplicate = await admin.rpc("create_commission_invoice", {
      p_venue_id: venueId,
      p_period_start: "2026-11-01",
      p_period_end: "2026-11-30",
    });
    expect(duplicate.data?.id ?? null).toBeNull();

    const failed = await admin.rpc("settle_commission_invoice", {
      p_invoice_id: first.data!.id,
      p_paid: false,
      p_reason: "Mandate revoked",
    });
    expect(failed.data).toMatchObject({ status: "failed", failure_reason: "Mandate revoked" });
    expect(await owed(venueId)).toBe(before);

    const retry = await admin.rpc("create_commission_invoice", {
      p_venue_id: venueId,
      p_period_start: "2026-11-01",
      p_period_end: "2026-11-30",
    });
    const paid = await admin.rpc("settle_commission_invoice", { p_invoice_id: retry.data!.id, p_paid: true });
    expect(paid.data?.status).toBe("paid");
    expect(await owed(venueId)).toBe(0);

    // Settling twice must not credit twice.
    await admin.rpc("settle_commission_invoice", { p_invoice_id: retry.data!.id, p_paid: true });
    expect(await owed(venueId)).toBe(0);

    await merchant.client.rpc("checkout_cash", { p_reservation_id: reservation.id, p_bill_amount: 1_000 });
  });

  it("reports the venue's bookings, revenue and fees", async () => {
    const { data, error } = await merchant.client.rpc("merchant_financials", {
      p_venue_id: venueId,
      p_from: new Date(Date.now() - 86_400_000).toISOString(),
      p_to: new Date(Date.now() + 86_400_000).toISOString(),
    });
    expect(error).toBeNull();
    const totals = (data as { totals: Record<string, number> }).totals;
    expect(totals.paid_bills).toBeGreaterThanOrEqual(8);
    expect(totals.revenue).toBe(totals.digital_revenue + totals.cash_revenue);
    expect(totals.platform_fees).toBe(totals.platform_fees_digital + totals.platform_fees_cash);

    const stranger = await createUser("merchant");
    const denied = await stranger.client.rpc("merchant_financials", {
      p_venue_id: venueId,
      p_from: new Date(Date.now() - 86_400_000).toISOString(),
      p_to: new Date().toISOString(),
    });
    expect(denied.error).not.toBeNull();
  });
});
