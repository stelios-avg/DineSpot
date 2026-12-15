import { NextResponse } from "next/server";
import { z } from "zod";
import { handle, parseBody } from "@/lib/api";
import { ApiError } from "@/lib/api-error";
import { normalizeStaffCode } from "@/lib/staff-code";
import { assertSameOrigin } from "@/lib/same-origin";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

const schema = z.object({ code: z.string().trim().min(1).max(40) });

const failures = new Map<string, { count: number; resetAt: number }>();

function clientKey(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return forwarded || "local";
}

function tooManyAttempts(key: string): boolean {
  const entry = failures.get(key);
  return Boolean(entry && entry.resetAt > Date.now() && entry.count >= 8);
}

function noteFailure(key: string) {
  const now = Date.now();
  const entry = failures.get(key);
  if (!entry || entry.resetAt <= now) {
    failures.set(key, { count: 1, resetAt: now + 10 * 60_000 });
    return;
  }
  entry.count += 1;
}

function redirectTo(path: string) {
  return new NextResponse(null, { status: 303, headers: { location: path } });
}

async function signInWithCode(request: Request, rawCode: string) {
  const key = clientKey(request);
  if (tooManyAttempts(key)) {
    throw new ApiError("Too many attempts. Wait a few minutes and try again.", 429);
  }

  const code = normalizeStaffCode(rawCode);
  if (!code) {
    noteFailure(key);
    throw new ApiError("That code doesn't match a restaurant.", 401);
  }

  const admin = createAdminClient();
  const { data: venue } = await admin
    .from("venues")
    .select("id, owner_id, is_active")
    .eq("staff_login_code", code)
    .maybeSingle();
  if (!venue?.is_active) {
    noteFailure(key);
    throw new ApiError("That code doesn't match a restaurant.", 401);
  }

  const { data: owner } = await admin.from("users").select("email").eq("id", venue.owner_id).maybeSingle();
  if (!owner?.email) throw new ApiError("This restaurant has no owner account yet.", 409);

  const link = await admin.auth.admin.generateLink({ type: "magiclink", email: owner.email });
  const tokenHash = link.data?.properties?.hashed_token;
  if (link.error || !tokenHash) throw new ApiError("Could not open the restaurant dashboard. Try again.", 502);

  const supabase = await createClient();
  const verified = await supabase.auth.verifyOtp({ token_hash: tokenHash, type: "magiclink" });
  if (verified.error) throw new ApiError("Could not open the restaurant dashboard. Try again.", 502);

  failures.delete(key);
}

/** Signs the restaurant in from its own code and opens only that venue's dashboard. */
export async function POST(request: Request) {
  const contentType = request.headers.get("content-type") ?? "";
  const formPost = contentType.includes("application/x-www-form-urlencoded") || contentType.includes("multipart/form-data");

  if (!formPost) {
    return handle(async () => {
      const body = await parseBody(request, schema);
      await signInWithCode(request, body.code);
      return { ok: true };
    });
  }

  try {
    assertSameOrigin(request);
    const form = await request.formData();
    await signInWithCode(request, String(form.get("code") ?? ""));
    return redirectTo("/merchant");
  } catch (error) {
    const message = error instanceof ApiError ? error.message : "That code doesn't match a restaurant.";
    return redirectTo(`/?error=${encodeURIComponent(message)}`);
  }
}
