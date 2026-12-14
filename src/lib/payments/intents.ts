import type Stripe from "stripe";
import type { CommissionInvoice, Transaction } from "@/lib/types";

/**
 * Pure builders for the Stripe requests that move money. Kept free of I/O so the exact split
 * sent to Stripe can be unit tested.
 */

export const CURRENCY = "eur";

type Split = Pick<
  Transaction,
  | "id"
  | "reservation_id"
  | "venue_id"
  | "bill_amount"
  | "platform_fee_2_percent"
  | "netted_cash_fee"
  | "processing_fee_passthrough"
>;

/** Commission + netted cash commission (+ optional processing-fee pass-through). */
export function applicationFeeAmount(transaction: Split): number {
  return transaction.platform_fee_2_percent + transaction.netted_cash_fee + transaction.processing_fee_passthrough;
}

/**
 * Destination charge: the guest pays the full bill, Stripe routes everything except
 * `application_fee_amount` straight to the venue's connected account.
 */
export function destinationChargeParams(
  transaction: Split,
  venueStripeAccountId: string,
): Stripe.PaymentIntentCreateParams {
  const fee = applicationFeeAmount(transaction);
  if (fee > transaction.bill_amount) {
    throw new Error("Application fee cannot exceed the bill amount.");
  }
  return {
    amount: transaction.bill_amount,
    currency: CURRENCY,
    // Omitted when there is nothing to collect: a walk-in bill with no cash commission to net.
    ...(fee > 0 ? { application_fee_amount: fee } : {}),
    on_behalf_of: venueStripeAccountId,
    transfer_data: { destination: venueStripeAccountId },
    transfer_group: `reservation_${transaction.reservation_id}`,
    metadata: {
      kind: "bill",
      transaction_id: transaction.id,
      reservation_id: transaction.reservation_id,
      venue_id: transaction.venue_id,
      platform_fee: String(transaction.platform_fee_2_percent),
      netted_cash_fee: String(transaction.netted_cash_fee),
      processing_fee_passthrough: String(transaction.processing_fee_passthrough),
    },
  };
}

/** Month-end fallback: charge the venue's saved SEPA mandate or card for unpaid cash commission. */
export function commissionInvoiceParams(
  invoice: Pick<CommissionInvoice, "id" | "venue_id" | "amount" | "period_start" | "period_end">,
  billing: { customerId: string; paymentMethodId: string; paymentMethodType: "sepa_debit" | "card" },
): Stripe.PaymentIntentCreateParams {
  return {
    amount: invoice.amount,
    currency: CURRENCY,
    customer: billing.customerId,
    payment_method: billing.paymentMethodId,
    allowed_payment_method_types: [billing.paymentMethodType],
    off_session: true,
    confirm: true,
    description: `DineSpot cash commission ${invoice.period_start} to ${invoice.period_end}`,
    metadata: { kind: "commission_invoice", invoice_id: invoice.id, venue_id: invoice.venue_id },
  };
}

/** A connected account can take destination charges and be paid out. */
export function isOnboardingComplete(
  account: Pick<Stripe.Account, "charges_enabled" | "payouts_enabled" | "details_submitted">,
): boolean {
  return Boolean(account.charges_enabled && account.payouts_enabled && account.details_submitted);
}
