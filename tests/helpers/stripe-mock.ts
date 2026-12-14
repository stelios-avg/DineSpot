const HOST = process.env.STRIPE_MOCK_HOST ?? "localhost";
const PORT = process.env.STRIPE_MOCK_PORT ?? "12111";

/**
 * stripe-mock validates every request against Stripe's OpenAPI spec and answers with fixtures.
 * Start it with: docker run -d --name stripe-mock -p 12111:12111 stripe/stripe-mock
 */
export async function stripeMockAvailable(): Promise<boolean> {
  try {
    const response = await fetch(`http://${HOST}:${PORT}/v1/balance`, {
      headers: { authorization: "Bearer sk_test_123" },
      signal: AbortSignal.timeout(2000),
    });
    return response.ok;
  } catch {
    return false;
  }
}

/** Points the app's Stripe client at stripe-mock. Call before the first Stripe request. */
export function useStripeMock() {
  process.env.STRIPE_SECRET_KEY = "sk_test_123";
  process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY = "pk_test_123";
  process.env.STRIPE_API_HOST = HOST;
  process.env.STRIPE_API_PORT = PORT;
}
