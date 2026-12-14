/**
 * Commission maths, mirrored from the database (private.commission_for and
 * create_payment_request). The database is authoritative; this copy powers previews in the UI
 * and is covered by tests that pin both to the same numbers.
 */

export const DEFAULT_COMMISSION_BPS = 200;

/** Commission in cents, rounded half up. */
export function commissionFor(billAmount: number, bps: number = DEFAULT_COMMISSION_BPS): number {
  return Math.floor((billAmount * bps + 5000) / 10000);
}

export type SplitInput = {
  billAmount: number;
  isWalkIn: boolean;
  commissionBps?: number;
  /** Venue's unpaid cash commission that is free to be netted. */
  availableCashCommission?: number;
  processingFeeBps?: number;
  processingFeeFixed?: number;
};

export type DigitalSplit = {
  platformFee: number;
  processingFeePassthrough: number;
  nettedCashFee: number;
  /** Stripe `application_fee_amount`. */
  applicationFeeAmount: number;
  /** What Stripe transfers to the venue's connected account. */
  venueTransfer: number;
};

export function splitDigitalPayment(input: SplitInput): DigitalSplit {
  const {
    billAmount,
    isWalkIn,
    commissionBps = DEFAULT_COMMISSION_BPS,
    availableCashCommission = 0,
    processingFeeBps = 0,
    processingFeeFixed = 0,
  } = input;

  const platformFee = isWalkIn ? 0 : commissionFor(billAmount, commissionBps);
  const passthroughEnabled = processingFeeBps > 0 || processingFeeFixed > 0;
  const processingFeePassthrough = Math.min(
    billAmount - platformFee,
    commissionFor(billAmount, processingFeeBps) + (passthroughEnabled ? processingFeeFixed : 0),
  );
  const nettedCashFee = Math.max(
    0,
    Math.min(availableCashCommission, billAmount - platformFee - processingFeePassthrough),
  );
  const applicationFeeAmount = platformFee + processingFeePassthrough + nettedCashFee;

  return {
    platformFee,
    processingFeePassthrough,
    nettedCashFee,
    applicationFeeAmount,
    venueTransfer: billAmount - applicationFeeAmount,
  };
}

/** Cash bills: the commission is not collected now, it is added to the venue's owed balance. */
export function cashCommission(billAmount: number, isWalkIn: boolean, commissionBps = DEFAULT_COMMISSION_BPS) {
  return isWalkIn ? 0 : commissionFor(billAmount, commissionBps);
}
