import { z } from "zod";
import { handle, parseBody } from "@/lib/api";
import { settleGuestPayLink, startGuestPayLink } from "@/lib/payments/service";

const schema = z.object({
  token: z.string().regex(/^[0-9a-f]{32}$/),
  action: z.enum(["start", "pay"]),
});

/** Pays a bill from its link. No account is required; the token is the permission. */
export function POST(request: Request) {
  return handle(async () => {
    const body = await parseBody(request, schema);
    if (body.action === "pay") {
      await settleGuestPayLink(body.token);
      return { status: "paid" as const };
    }
    return startGuestPayLink(body.token);
  });
}
