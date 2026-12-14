import "server-only";
import { cache } from "react";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { createBearerClient, createClient } from "@/lib/supabase/server";
import type { UserProfile, UserRole } from "@/lib/types";

/**
 * The signed-in user, verified from the session token, with their profile row.
 * Memoised per request.
 */
export const getSessionUser = cache(async (): Promise<UserProfile | null> => {
  const headerList = await headers();
  const bearer = headerList.get("authorization")?.match(/^Bearer\s+(\S+)/i)?.[1];
  const supabase = bearer ? createBearerClient(bearer) : await createClient();
  const { data, error } = await supabase.auth.getClaims(bearer);
  if (error || !data?.claims?.sub) return null;

  const { data: profile } = await supabase
    .from("users")
    .select("id, name, email, phone, role, no_show_count")
    .eq("id", data.claims.sub)
    .maybeSingle();
  return profile;
});

export function homeForRole(role: UserRole): string {
  if (role === "merchant") return "/merchant";
  if (role === "super_admin") return "/admin";
  return "/";
}

export async function requireUser(next: string): Promise<UserProfile> {
  const user = await getSessionUser();
  if (!user) redirect(`/login?next=${encodeURIComponent(next)}`);
  return user;
}

/** Sends users with a different role to their own home instead of showing a dead end. */
export async function requireRole(role: UserRole, next: string): Promise<UserProfile> {
  const user = await requireUser(next);
  if (user.role !== role) redirect(homeForRole(user.role));
  return user;
}
