import { z } from "zod";
import { handle, parseBody, requireApiUser } from "@/lib/api";
import { registerReader, removeReader } from "@/lib/payments/service";

const createSchema = z.object({
  venueId: z.uuid(),
  label: z.string().trim().min(1).max(40),
  registrationCode: z.string().trim().min(1).max(80),
});
const deleteSchema = z.object({ readerId: z.uuid() });

export function POST(request: Request) {
  return handle(async () => {
    const body = await parseBody(request, createSchema);
    const actor = await requireApiUser("merchant");
    return { reader: await registerReader(actor, body) };
  });
}

export function DELETE(request: Request) {
  return handle(async () => {
    const body = await parseBody(request, deleteSchema);
    const actor = await requireApiUser("merchant");
    await removeReader(actor, body.readerId);
  });
}
