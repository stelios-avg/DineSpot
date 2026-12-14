import { z } from "zod";
import { handle, parseBody, requireApiUser } from "@/lib/api";
import { listPayouts } from "@/lib/payments/service";

const schema = z.object({ venueId: z.uuid() });

export function POST(request: Request) {
  return handle(async () => {
    const body = await parseBody(request, schema);
    const actor = await requireApiUser("merchant");
    return { payouts: await listPayouts(actor, body.venueId) };
  });
}
