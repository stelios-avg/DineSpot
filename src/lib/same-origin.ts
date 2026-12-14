import { ApiError } from "./api-error";

/**
 * Rejects cross-site browser calls on state-changing routes.
 *
 * Browsers send `Sec-Fetch-Site`. That is the check, rather than comparing `Origin` to `Host`:
 * once the app is hosted, the page's origin is its public address and `Host` is the platform's,
 * so those two never match and a comparison would refuse every payment from the app itself.
 * When the header is absent (a non-browser client), a present `Origin` is allowed and a missing
 * one is refused.
 */
export function assertSameOrigin(request: Request): void {
  // The phone app sends its session as a bearer token. Browsers cannot attach that on their own,
  // so it is not a cross-site cookie request.
  const authorization = request.headers.get("authorization");
  if (authorization?.toLowerCase().startsWith("bearer ")) return;

  const site = request.headers.get("sec-fetch-site");
  if (site === "same-origin" || site === "none") return;
  if (site) throw new ApiError("Cross-origin requests are not allowed.", 403);
  const origin = request.headers.get("origin");
  if (!origin || origin === "null") throw new ApiError("Cross-origin requests are not allowed.", 403);
}

/**
 * Public address of the page that called this route, when the browser says the call came from
 * that page. `Sec-Fetch-Site` is a forbidden header, so page scripts cannot set it.
 */
export function browserPublicOrigin(request: Request): string | null {
  const site = request.headers.get("sec-fetch-site");
  if (site !== "same-origin" && site !== "none") return null;
  const origin = request.headers.get("origin");
  if (!origin || origin === "null") return null;
  try {
    const url = new URL(origin);
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    return url.origin;
  } catch {
    return null;
  }
}
