import { z } from "zod";
import { handle, parseBody, requireApiUser } from "@/lib/api";
import { requestCheckout } from "@/lib/payments/service";

const schema = z.object({
  reservationId: z.uuid(),
  billAmount: z.number().int().positive().max(10_000_000),
  method: z.enum(["in_app", "tap_to_pay"]),
  readerId: z.uuid().optional(),
});

/** Checkout options A (send the bill to the guest's app) and B (card reader). */
export function POST(request: Request) {
  return handle(async () => {
    const body = await parseBody(request, schema);
    const actor = await requireApiUser("merchant");
    return { transaction: await requestCheckout({ actor, ...body }) };
  });
}
