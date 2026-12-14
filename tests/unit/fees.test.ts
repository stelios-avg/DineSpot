import { describe, expect, it } from "vitest";
import { cashCommission, commissionFor, splitDigitalPayment } from "@/lib/fees";

describe("commissionFor", () => {
  it("takes 2% of the bill", () => {
    expect(commissionFor(10_000)).toBe(200);
    expect(commissionFor(6_450)).toBe(129);
  });

  it("rounds half up to the nearest cent", () => {
    expect(commissionFor(125)).toBe(3); // 2.5 -> 3
    expect(commissionFor(124)).toBe(2); // 2.48 -> 2
    expect(commissionFor(25)).toBe(1); // 0.5 -> 1
    expect(commissionFor(24)).toBe(0);
  });

  it("supports a per-venue rate", () => {
    expect(commissionFor(10_000, 350)).toBe(350);
    expect(commissionFor(10_000, 0)).toBe(0);
  });
});

describe("splitDigitalPayment", () => {
  it("sends 98% to the venue when nothing is owed", () => {
    expect(splitDigitalPayment({ billAmount: 10_000, isWalkIn: false })).toEqual({
      platformFee: 200,
      processingFeePassthrough: 0,
      nettedCashFee: 0,
      applicationFeeAmount: 200,
      venueTransfer: 9_800,
    });
  });

  it("nets unpaid cash commission on top of the 2%", () => {
    const split = splitDigitalPayment({ billAmount: 10_000, isWalkIn: false, availableCashCommission: 730 });
    expect(split.nettedCashFee).toBe(730);
    expect(split.applicationFeeAmount).toBe(930);
    expect(split.venueTransfer).toBe(9_070);
  });

  it("never nets more than the bill can absorb", () => {
    const split = splitDigitalPayment({ billAmount: 1_000, isWalkIn: false, availableCashCommission: 5_000 });
    expect(split.platformFee).toBe(20);
    expect(split.nettedCashFee).toBe(980);
    expect(split.applicationFeeAmount).toBe(1_000);
    expect(split.venueTransfer).toBe(0);
  });

  it("charges walk-ins no commission but still nets what the venue owes", () => {
    const split = splitDigitalPayment({ billAmount: 4_000, isWalkIn: true, availableCashCommission: 300 });
    expect(split.platformFee).toBe(0);
    expect(split.applicationFeeAmount).toBe(300);
  });

  it("adds the optional processing-fee pass-through", () => {
    const split = splitDigitalPayment({
      billAmount: 10_000,
      isWalkIn: false,
      processingFeeBps: 150,
      processingFeeFixed: 25,
    });
    expect(split.processingFeePassthrough).toBe(175);
    expect(split.applicationFeeAmount).toBe(375);
    expect(split.venueTransfer).toBe(9_625);
  });

  it("applies the fixed pass-through even without a percentage", () => {
    expect(
      splitDigitalPayment({ billAmount: 10_000, isWalkIn: false, processingFeeFixed: 25 }).processingFeePassthrough,
    ).toBe(25);
  });
});

describe("cashCommission", () => {
  it("is 2% for app bookings and nothing for walk-ins", () => {
    expect(cashCommission(8_600, false)).toBe(172);
    expect(cashCommission(8_600, true)).toBe(0);
  });
});
