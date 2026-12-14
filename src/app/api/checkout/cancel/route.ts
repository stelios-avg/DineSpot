import { z } from "zod";
import { handle, parseBody, requireApiUser } from "@/lib/api";
import { cancelCheckout } from "@/lib/payments/service";

const schema = z.object({ transactionId: z.uuid() });

export function POST(request: Request) {
  return handle(async () => {
    const body = await parseBody(request, schema);
    const actor = await requireApiUser("merchant");
    return { transaction: await cancelCheckout(actor, body.transactionId) };
  });
}
