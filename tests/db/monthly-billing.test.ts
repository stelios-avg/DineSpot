import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { admin, cleanup, createUser, createVenue, supabaseAvailable } from "../helpers/supabase";

const available = await supabaseAvailable();

describe.skipIf(!available)("month-end commission billing (simulated payments)", () => {
  let service: typeof import("@/lib/payments/service");
  let ownerId: string;

  const owed = async (venueId: string) =>
    (await admin.from("venues").select("unpaid_cash_commission").eq("id", venueId).single()).data!.unpaid_cash_commission;
  const invoices = async (venueId: string) =>
    (await admin.from("commission_invoices").select("amount, status, failure_reason").eq("venue_id", venueId)).data!;

  beforeAll(async () => {
    delete process.env.STRIPE_SECRET_KEY;
    process.env.PAYMENTS_SIMULATION = "true";
    service = await import("@/lib/payments/service");
    ownerId = (await createUser("merchant")).id;
  });
  afterAll(cleanup);

  it("collects the remaining balance from the saved mandate", async () => {
    const venue = await createVenue(ownerId, { unpaid_cash_commission: 4_210 });
    await admin.from("venue_payment_settings").insert({
      venue_id: venue.id,
      billing_payment_method_id: "pm_sim_sepa_debit",
      billing_payment_method_type: "sepa_debit",
      billing_payment_method_label: "SEPA Direct Debit ···· 3000 (simulated)",
    });

    const result = await service.billVenueCommission(admin, venue.id, "2026-11-01", "2026-11-30");
    expect(result).toEqual({ venueId: venue.id, outcome: "paid", amount: 4_210 });
    expect(await owed(venue.id)).toBe(0);
    expect(await invoices(venue.id)).toEqual([{ amount: 4_210, status: "paid", failure_reason: null }]);

    // Re-running the job the same night finds nothing left to bill.
    const again = await service.billVenueCommission(admin, venue.id, "2026-11-01", "2026-11-30");
    expect(again.outcome).toBe("skipped");
    expect(await invoices(venue.id)).toHaveLength(1);
  });

  it("records a failed invoice and keeps the debt when no payment method is on file", async () => {
    const venue = await createVenue(ownerId, { unpaid_cash_commission: 1_800 });
    const result = await service.billVenueCommission(admin, venue.id, "2026-11-01", "2026-11-30");
    expect(result).toMatchObject({ outcome: "failed", amount: 1_800 });
    expect(await owed(venue.id)).toBe(1_800);
    expect(await invoices(venue.id)).toEqual([
      { amount: 1_800, status: "failed", failure_reason: "No SEPA mandate or card on file." },
    ]);
  });

  it("rolls balances under the minimum charge over to next month", async () => {
    const venue = await createVenue(ownerId, { unpaid_cash_commission: 49 });
    const result = await service.billVenueCommission(admin, venue.id, "2026-11-01", "2026-11-30");
    expect(result.outcome).toBe("skipped");
    expect(await owed(venue.id)).toBe(49);
    expect(await invoices(venue.id)).toEqual([]);
  });
});
