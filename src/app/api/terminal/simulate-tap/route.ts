import { z } from "zod";
import { handle, parseBody, requireApiUser } from "@/lib/api";
import { simulateReaderTap } from "@/lib/payments/service";

const schema = z.object({ transactionId: z.uuid() });

/** Presents a test card on a simulated reader. Refused for physical readers. */
export function POST(request: Request) {
  return handle(async () => {
    const body = await parseBody(request, schema);
    const actor = await requireApiUser("merchant");
    await simulateReaderTap(actor, body.transactionId);
  });
}
