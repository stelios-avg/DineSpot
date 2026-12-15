import { handle, parseBody, requireApiUser } from "@/lib/api";
import { ApiError } from "@/lib/api-error";
import { createVenueAccountSchema } from "@/lib/admin-venue";
import { createAdminClient } from "@/lib/supabase/admin";

/** Creates a restaurant and the account that opens only that restaurant. */
export async function POST(request: Request) {
  return handle(async () => {
    await requireApiUser("super_admin");
    const input = await parseBody(request, createVenueAccountSchema);
    const admin = createAdminClient();

    const created = await admin.auth.admin.createUser({
      email: input.email,
      password: input.password,
      email_confirm: true,
      user_metadata: { name: input.ownerName, role: "merchant" },
    });
    if (created.error || !created.data.user) {
      const taken = created.error?.message.toLowerCase().includes("already");
      throw new ApiError(taken ? "That email already has an account." : "Could not create the restaurant account.", taken ? 409 : 502);
    }

    const ownerId = created.data.user.id;
    const { data: venue, error: venueError } = await admin
      .from("venues")
      .insert({
        owner_id: ownerId,
        name: input.name,
        category: input.category,
        city: input.city,
        address: input.address,
        country: "CY",
        timezone: "Europe/Nicosia",
      })
      .select("id, name, staff_login_code")
      .single();

    if (venueError || !venue) {
      await admin.auth.admin.deleteUser(ownerId);
      throw new ApiError("Could not create the restaurant. Nothing was saved.");
    }

    return {
      id: venue.id,
      name: venue.name,
      email: input.email,
      staffLoginCode: venue.staff_login_code,
    };
  });
}
