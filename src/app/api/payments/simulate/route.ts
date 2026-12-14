import { z } from "zod";
import { handle, parseBody, requireApiUser } from "@/lib/api";
import { simulateGuestPayment } from "@/lib/payments/service";

const schema = z.object({ transactionId: z.uuid(), outcome: z.enum(["success", "decline"]) });

/** Simulation mode only. Returns 404 whenever Stripe is configured. */
export function POST(request: Request) {
  return handle(async () => {
    const body = await parseBody(request, schema);
    const user = await requireApiUser("customer");
    await simulateGuestPayment(user, body.transactionId, body.outcome);
  });
}
