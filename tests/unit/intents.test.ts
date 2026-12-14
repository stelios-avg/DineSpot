import { describe, expect, it } from "vitest";
import {
  applicationFeeAmount,
  commissionInvoiceParams,
  destinationChargeParams,
  isOnboardingComplete,
} from "@/lib/payments/intents";

const bill = {
  id: "11111111-1111-4111-8111-111111111111",
  reservation_id: "22222222-2222-4222-8222-222222222222",
  venue_id: "33333333-3333-4333-8333-333333333333",
  bill_amount: 10_000,
  platform_fee_2_percent: 200,
  netted_cash_fee: 0,
  processing_fee_passthrough: 0,
};

describe("destinationChargeParams", () => {
  it("builds a destination charge for the full bill with a 2% application fee", () => {
    const params = destinationChargeParams(bill, "acct_venue");
    expect(params.amount).toBe(10_000);
    expect(params.currency).toBe("eur");
    expect(params.application_fee_amount).toBe(200);
    expect(params.transfer_data).toEqual({ destination: "acct_venue" });
    expect(params.on_behalf_of).toBe("acct_venue");
    expect(params.metadata).toMatchObject({ kind: "bill", transaction_id: bill.id, venue_id: bill.venue_id });
  });

  it("adds netted cash commission to the application fee", () => {
    const withNetting = { ...bill, netted_cash_fee: 730 };
    expect(applicationFeeAmount(withNetting)).toBe(930);
    expect(destinationChargeParams(withNetting, "acct_venue").application_fee_amount).toBe(930);
  });

  it("includes the processing-fee pass-through when configured", () => {
    expect(
      destinationChargeParams({ ...bill, processing_fee_passthrough: 175 }, "acct_venue").application_fee_amount,
    ).toBe(375);
  });

  it("omits the fee for a commission-free walk-in bill", () => {
    const params = destinationChargeParams({ ...bill, platform_fee_2_percent: 0 }, "acct_venue");
    expect(params).not.toHaveProperty("application_fee_amount");
    expect(params.transfer_data).toEqual({ destination: "acct_venue" });
  });

  it("refuses a fee larger than the bill", () => {
    expect(() => destinationChargeParams({ ...bill, netted_cash_fee: 9_900 }, "acct_venue")).toThrow();
  });
});

describe("commissionInvoiceParams", () => {
  it("charges the saved mandate off-session without touching the venue's connected account", () => {
    const params = commissionInvoiceParams(
      { id: "inv-1", venue_id: bill.venue_id, amount: 4_210, period_start: "2026-11-01", period_end: "2026-11-30" },
      { customerId: "cus_venue", paymentMethodId: "pm_sepa", paymentMethodType: "sepa_debit" },
    );
    expect(params).toMatchObject({
      amount: 4_210,
      currency: "eur",
      customer: "cus_venue",
      payment_method: "pm_sepa",
      allowed_payment_method_types: ["sepa_debit"],
      off_session: true,
      confirm: true,
      metadata: { kind: "commission_invoice", invoice_id: "inv-1" },
    });
    expect(params).not.toHaveProperty("transfer_data");
  });
});

describe("isOnboardingComplete", () => {
  it("requires charges, payouts and submitted details", () => {
    expect(isOnboardingComplete({ charges_enabled: true, payouts_enabled: true, details_submitted: true })).toBe(true);
    expect(isOnboardingComplete({ charges_enabled: true, payouts_enabled: false, details_submitted: true })).toBe(false);
    expect(isOnboardingComplete({ charges_enabled: false, payouts_enabled: true, details_submitted: true })).toBe(false);
  });
});
