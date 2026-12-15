import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { admin, anon, cleanup, createUser, createVenue, supabaseAvailable, type TestUser } from "../helpers/supabase";

const available = await supabaseAvailable();

describe.skipIf(!available)("restaurant staff login codes", () => {
  let owner: TestUser;
  let superAdmin: TestUser;
  let venueId: string;

  beforeAll(async () => {
    [owner, superAdmin] = await Promise.all([createUser("merchant", "Owner"), createUser("super_admin", "Platform")]);
    venueId = (await createVenue(owner.id)).id;
  });
  afterAll(cleanup);

  it("assigns a unique code and keeps it off the public API", async () => {
    const { data, error } = await admin.from("venues").select("staff_login_code").eq("id", venueId).single();
    expect(error).toBeNull();
    expect(data?.staff_login_code).toMatch(/^[A-Z2-9]{4}-[A-Z2-9]{4}$/);

    const leaked = await anon().from("venues").select("staff_login_code").limit(1);
    expect(leaked.error).not.toBeNull();
    const asOwner = await owner.client.from("venues").select("staff_login_code").eq("id", venueId);
    expect(asOwner.error).not.toBeNull();
  });

  it("shows codes only to the platform owner, who can replace one", async () => {
    const hidden = await owner.client.rpc("admin_staff_login_codes");
    expect(hidden.data ?? []).toEqual([]);

    const listed = await superAdmin.client.rpc("admin_staff_login_codes");
    expect(listed.error).toBeNull();
    const current = listed.data?.find((row) => row.venue_id === venueId)?.staff_login_code;
    expect(current).toMatch(/^[A-Z2-9]{4}-[A-Z2-9]{4}$/);

    const replaced = await superAdmin.client.rpc("admin_regenerate_staff_code", { p_venue_id: venueId });
    expect(replaced.error).toBeNull();
    expect(replaced.data).toMatch(/^[A-Z2-9]{4}-[A-Z2-9]{4}$/);
    expect(replaced.data).not.toBe(current);

    const refused = await owner.client.rpc("admin_regenerate_staff_code", { p_venue_id: venueId });
    expect(refused.error).not.toBeNull();
  });
});
