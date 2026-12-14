import "server-only";
import { NextResponse } from "next/server";
import type { z } from "zod";
import { getSessionUser } from "@/lib/auth";
import type { UserProfile, UserRole } from "@/lib/types";

/** An error whose message is safe to show to the user. */
export class ApiError extends Error {
  constructor(
    message: string,
    readonly status = 400,
  ) {
    super(message);
  }
}

export async function requireApiUser(role: UserRole): Promise<UserProfile> {
  const user = await getSessionUser();
  if (!user) throw new ApiError("Please sign in again.", 401);
  if (user.role !== role) throw new ApiError("You don't have access to this.", 403);
  return user;
}

/** Session cookies are SameSite=Lax; this additionally rejects any cross-origin browser request. */
export function assertSameOrigin(request: Request) {
  const origin = request.headers.get("origin");
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  if (!origin) return;
  let originHost: string | null = null;
  try {
    originHost = new URL(origin).host;
  } catch {
    originHost = null;
  }
  if (!originHost || originHost !== host) throw new ApiError("Cross-origin requests are not allowed.", 403);
}

export async function parseBody<T extends z.ZodType>(request: Request, schema: T): Promise<z.infer<T>> {
  assertSameOrigin(request);
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    throw new ApiError("Invalid request.");
  }
  const result = schema.safeParse(body);
  if (!result.success) throw new ApiError("Invalid request.");
  return result.data;
}

/** Database functions raise user-facing messages with the default P0001 code. */
export function dbError(error: { code?: string; message: string }): ApiError {
  if (error.code === "P0001") return new ApiError(error.message);
  if (error.code === "42501") return new ApiError("Not found.", 404);
  console.error("Database error", error);
  return new ApiError("Something went wrong. Please try again.", 500);
}

export async function handle(run: () => Promise<unknown>): Promise<NextResponse> {
  try {
    return NextResponse.json((await run()) ?? { ok: true });
  } catch (error) {
    if (error instanceof ApiError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    console.error("Unhandled API error", error);
    return NextResponse.json({ error: "Something went wrong. Please try again." }, { status: 500 });
  }
}
