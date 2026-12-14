import { z } from "zod";
import { handle, parseBody, requireApiUser } from "@/lib/api";
import { startGuestPayment } from "@/lib/payments/service";

const schema = z.object({ transactionId: z.uuid() });

/** Prepares the guest's payment sheet for a bill the venue sent to their app. */
export function POST(request: Request) {
  return handle(async () => {
    const body = await parseBody(request, schema);
    const user = await requireApiUser("customer");
    return startGuestPayment(user, body.transactionId);
  });
}
