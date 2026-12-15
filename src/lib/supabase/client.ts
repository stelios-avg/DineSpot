import { createBrowserClient } from "@supabase/ssr";
import type { Database } from "./database.types";
import { SESSION_COOKIE } from "./session";

/**
 * On this machine the API is on port 54321. Through the public site, the same host
 * forwards /auth and /rest, so the browser must call that host instead of localhost.
 */
export function supabaseUrlForBrowser(pageOrigin: string, configured: string): string {
  try {
    const host = new URL(pageOrigin).hostname;
    if (host === "localhost" || host === "127.0.0.1" || host === "[::1]") return configured;
    return pageOrigin.replace(/\/$/, "");
  } catch {
    return configured;
  }
}

export function createClient() {
  const configured = process.env.NEXT_PUBLIC_SUPABASE_URL!;
  const url =
    typeof window === "undefined" ? configured : supabaseUrlForBrowser(window.location.origin, configured);
  return createBrowserClient<Database>(url, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, {
    cookieOptions: { name: SESSION_COOKIE },
  });
}
