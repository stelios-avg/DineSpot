import { createServerClient } from "@supabase/ssr";
import { SUPABASE_URL } from "./supabase";

export const APP_URL = process.env.TEST_APP_URL ?? "http://localhost:3000";

/** HTTP tests need the app running in simulated payments mode (npm run dev with .env.local). */
export async function appAvailable(): Promise<boolean> {
  try {
    const response = await fetch(`${APP_URL}/login`, { signal: AbortSignal.timeout(20_000) });
    return response.ok;
  } catch {
    return false;
  }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- response bodies are asserted on, not typed
type ResponseBody = any;

export type Session = {
  post: (
    path: string,
    body?: unknown,
    init?: { origin?: string; method?: string; site?: string },
  ) => Promise<{ status: number; body: ResponseBody }>;
  get: (path: string) => Promise<Response>;
};

/** Signs in the way the browser does and returns a fetch wrapper carrying the session cookies. */
export async function signIn(email: string, password = "Test-password-1"): Promise<Session> {
  const jar = new Map<string, string>();
  const supabase = createServerClient(SUPABASE_URL, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, {
    cookies: {
      getAll: () => [...jar].map(([name, value]) => ({ name, value })),
      setAll: (cookies) => cookies.forEach(({ name, value }) => (value ? jar.set(name, value) : jar.delete(name))),
    },
  });
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) throw error;
  return session([...jar].map(([name, value]) => `${name}=${value}`).join("; "));
}

export const signedOut = (): Session => session("");

function session(cookie: string): Session {
  const headers = (extra: Record<string, string> = {}) => ({ ...(cookie ? { cookie } : {}), ...extra });
  return {
    async post(path, body, init = {}) {
      const response = await fetch(`${APP_URL}${path}`, {
        method: init.method ?? "POST",
        headers: headers({
          "content-type": "application/json",
          origin: init.origin ?? APP_URL,
          // Browsers send this and scripts cannot override it. A foreign origin is a cross-site call.
          "sec-fetch-site": init.site ?? (init.origin && init.origin !== APP_URL ? "cross-site" : "same-origin"),
        }),
        body: JSON.stringify(body ?? {}),
      });
      const text = await response.text();
      let parsed: unknown = text;
      try {
        parsed = JSON.parse(text);
      } catch {
        // Not JSON (an HTML error page); keep the text for the assertion message.
      }
      return { status: response.status, body: parsed };
    },
    get: (path) => fetch(`${APP_URL}${path}`, { headers: headers(), redirect: "manual" }),
  };
}
