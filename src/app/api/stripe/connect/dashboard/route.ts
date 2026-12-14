import { z } from "zod";
import { handle, parseBody, requireApiUser } from "@/lib/api";
import { createExpressDashboardLink } from "@/lib/payments/service";

const schema = z.object({ venueId: z.uuid() });

export function POST(request: Request) {
  return handle(async () => {
    const body = await parseBody(request, schema);
    const actor = await requireApiUser("merchant");
    return createExpressDashboardLink(actor, body.venueId);
  });
}
