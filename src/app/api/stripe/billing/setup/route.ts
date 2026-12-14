import { z } from "zod";
import { handle, parseBody, requireApiUser } from "@/lib/api";
import { appUrl } from "@/lib/payments/config";
import { startBillingSetup } from "@/lib/payments/service";
import { browserPublicOrigin } from "@/lib/same-origin";

const schema = z.object({ venueId: z.uuid() });

/** Saves a SEPA Direct Debit mandate or card for month-end cash commission billing. */
export function POST(request: Request) {
  return handle(async () => {
    const body = await parseBody(request, schema);
    const actor = await requireApiUser("merchant");
    return startBillingSetup(actor, body.venueId, browserPublicOrigin(request) ?? appUrl());
  });
}
