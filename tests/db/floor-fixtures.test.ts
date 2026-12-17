import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { admin, anon, cleanup, createUser, createVenue, supabaseAvailable, type TestUser } from "../helpers/supabase";

const available = await supabaseAvailable();

describe.skipIf(!available)("floor fixtures", () => {
  let owner: TestUser;
  let venueId: string;

  beforeAll(async () => {
    owner = await createUser("merchant", "Owner");
    venueId = (await createVenue(owner.id)).id;
  });
  afterAll(cleanup);

  it("lets the restaurant place a landmark and guests see it, but not change it", async () => {
    const added = await owner.client.from("floor_fixtures").insert({
      venue_id: venueId,
      kind: "bar",
      pos_x: 200,
      pos_y: 80,
      width: 220,
      height: 64,
      zone: "indoor",
    }).select("id, kind").single();
    expect(added.error).toBeNull();

    const seen = await anon().from("floor_fixtures").select("kind").eq("venue_id", venueId);
    expect(seen.data).toEqual([{ kind: "bar" }]);

    const blocked = await anon().from("floor_fixtures").insert({
      venue_id: venueId,
      kind: "tv",
      pos_x: 100,
      pos_y: 40,
      width: 84,
      height: 22,
    });
    expect(blocked.error).not.toBeNull();

    const removed = await owner.client.from("floor_fixtures").delete().eq("id", added.data!.id);
    expect(removed.error).toBeNull();
    expect((await anon().from("floor_fixtures").select("id").eq("venue_id", venueId)).data).toEqual([]);
  });
});
