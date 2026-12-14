import "server-only";
import Stripe from "stripe";

let client: Stripe | null = null;

export function getStripe(): Stripe {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) throw new Error("STRIPE_SECRET_KEY is not configured.");
  if (!client) {
    client = new Stripe(key, {
      appInfo: { name: "DineSpot" },
      // Lets the test suite point the SDK at a local Stripe API double.
      ...(process.env.STRIPE_API_HOST
        ? {
            host: process.env.STRIPE_API_HOST,
            port: Number(process.env.STRIPE_API_PORT ?? 12111),
            protocol: "http" as const,
          }
        : {}),
    });
  }
  return client;
}

export function stripeErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof Stripe.errors.StripeCardError) return error.message;
  if (error instanceof Stripe.errors.StripeInvalidRequestError) return error.message;
  return fallback;
}
