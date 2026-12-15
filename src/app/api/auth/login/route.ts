import { NextResponse } from "next/server";
import { ApiError } from "@/lib/api-error";
import { assertSameOrigin } from "@/lib/same-origin";
import { createClient } from "@/lib/supabase/server";
import { destinationAfterAuth, safeNextPath } from "@/components/auth/redirects";
import type { UserRole } from "@/lib/types";

function redirectTo(path: string) {
  return new NextResponse(null, { status: 303, headers: { location: path } });
}

function loginErrorPath(next: string | null, message: string) {
  const params = new URLSearchParams();
  if (next) params.set("next", next);
  params.set("error", message);
  return `/login?${params.toString()}`;
}

/** Signs in from the login form and opens the right dashboard. Works without page JavaScript. */
export async function POST(request: Request) {
  const form = await request.formData();
  const next = safeNextPath(String(form.get("next") ?? "") || null);
  try {
    assertSameOrigin(request);
    const email = String(form.get("email") ?? "").trim();
    const password = String(form.get("password") ?? "");
    if (!email || !password) {
      return redirectTo(loginErrorPath(next, "Enter your email and password."));
    }

    const supabase = await createClient();
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    if (error || !data.user) {
      return redirectTo(loginErrorPath(next, "That email and password don't match."));
    }

    const { data: profile } = await supabase.from("users").select("role").eq("id", data.user.id).maybeSingle();
    const role = (profile?.role ?? "customer") as UserRole;
    return redirectTo(destinationAfterAuth(role, next));
  } catch (error) {
    const message = error instanceof ApiError ? error.message : "Could not sign in.";
    return redirectTo(loginErrorPath(next, message));
  }
}
