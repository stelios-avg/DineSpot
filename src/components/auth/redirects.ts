import type { UserRole } from "@/lib/types";

/** Only same-site paths are accepted as a post-login destination. */
export function safeNextPath(next: string | null): string | null {
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\")) return null;
  return next;
}

export function destinationAfterAuth(role: UserRole, next: string | null): string {
  if (role === "merchant") return next?.startsWith("/merchant") ? next : "/merchant";
  if (role === "super_admin") return next?.startsWith("/admin") ? next : "/admin";
  return next && !next.startsWith("/merchant") && !next.startsWith("/admin") ? next : "/";
}
