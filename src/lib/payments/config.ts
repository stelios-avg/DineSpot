import "server-only";

/**
 * - `stripe`: real Stripe Connect (test or live keys).
 * - `simulated`: no Stripe account. Charges are faked so the product can be explored locally.
 *   Only reachable when PAYMENTS_SIMULATION=true and no Stripe key is configured.
 * - `disabled`: card payments are unavailable; cash checkout still works.
 */
export type PaymentsMode = "stripe" | "simulated" | "disabled";

export function paymentsMode(): PaymentsMode {
  if (process.env.STRIPE_SECRET_KEY) return "stripe";
  if (process.env.PAYMENTS_SIMULATION === "true") return "simulated";
  return "disabled";
}

export function appUrl(): string {
  return (process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000").replace(/\/$/, "");
}

export { CURRENCY } from "./intents";
