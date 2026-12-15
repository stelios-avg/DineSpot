import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { pendingFeedback } from "@/lib/feedback";
import { fetchCustomerReservations } from "@/lib/queries";
import {
  admin,
  cleanup,
  createTable,
  createUser,
  createVenue,
  futureDate,
  supabaseAvailable,
  type TestUser,
} from "../helpers/supabase";

const available = await supabaseAvailable();

describe.skipIf(!available)("no-shows and post-visit verification", () => {
  let owner: TestUser;
  let customer: TestUser;
  let venueId: string;
  let tableId: string;

  /** A booking that started `minutesAgo` minutes ago, written directly as the server would. */
  async function pastBooking(minutesAgo: number, status: "confirmed" | "completed" | "no_show" = "confirmed") {
    const start = Date.now() - minutesAgo * 60_000;
    const { data, error } = await admin
      .from("reservations")
      .insert({
        venue_id: venueId,
        table_id: tableId,
        customer_id: customer.id,
        reservation_time: new Date(start).toISOString(),
        end_time: new Date(start + 60 * 60_000).toISOString(),
        party_size: 2,
        status,
        completed_at: status === "completed" ? new Date(start + 60 * 60_000).toISOString() : null,
      })
      .select()
      .single();
    if (error) throw error;
    return data;
  }

  const noShowCount = async () =>
    (await admin.from("users").select("no_show_count").eq("id", customer.id).single()).data!.no_show_count;

  beforeAll(async () => {
    [owner, customer] = await Promise.all([createUser("merchant"), createUser("customer")]);
    venueId = (await createVenue(owner.id)).id;
    tableId = (await createTable(venueId, "1")).id;
  });
  afterAll(cleanup);

  it("only allows a no-show report once the grace period has passed", async () => {
    const early = await pastBooking(5);
    const tooSoon = await owner.client.rpc("mark_no_show", { p_reservation_id: early.id });
    expect(tooSoon.error?.message).toMatch(/can be reported \d+ minutes after/);
    await admin.from("reservations").delete().eq("id", early.id);

    const late = await pastBooking(26 * 60);
    const reported = await owner.client.rpc("mark_no_show", { p_reservation_id: late.id });
    expect(reported.data?.status).toBe("no_show");
    expect(await noShowCount()).toBe(1);
  });

  it("lets the guest dispute a false no-show, which removes the strike and flags the venue", async () => {
    // The guest's own reservation list is what drives the next-day prompt.
    const mine = await fetchCustomerReservations(customer.client, customer.id);
    const reservation = mine.find((item) => item.status === "no_show");
    expect(pendingFeedback(mine, new Date()).map((item) => item.id)).toEqual([reservation!.id]);

    const disputed = await customer.client.rpc("submit_visit_feedback", {
      p_reservation_id: reservation!.id,
      p_attended: true,
      p_comment: "We were there from 8 to 10.",
    });
    expect(disputed.error).toBeNull();
    expect(disputed.data).toMatchObject({ status: "no_show", customer_verified_visit: true });
    expect(await noShowCount()).toBe(0);

    const superAdmin = await createUser("super_admin");
    const { data: stats } = await superAdmin.client.rpc("admin_venue_stats");
    expect(stats!.find((row) => row.venue_id === venueId)).toMatchObject({ no_shows: 1, disputed_no_shows: 1 });

    const twice = await customer.client.rpc("submit_visit_feedback", {
      p_reservation_id: reservation!.id,
      p_attended: false,
    });
    expect(twice.error?.message).toMatch(/already answered/);
  });

  it("records a rating for a completed visit and keeps strangers out", async () => {
    const visit = await pastBooking(27 * 60, "completed");

    const stranger = await createUser("customer");
    const denied = await stranger.client.rpc("submit_visit_feedback", { p_reservation_id: visit.id, p_attended: true });
    expect(denied.error).not.toBeNull();

    const invalid = await customer.client.rpc("submit_visit_feedback", {
      p_reservation_id: visit.id,
      p_attended: true,
      p_rating: 9,
    });
    expect(invalid.error?.message).toMatch(/between 1 and 5/);

    const answered = await customer.client.rpc("submit_visit_feedback", {
      p_reservation_id: visit.id,
      p_attended: true,
      p_rating: 5,
      p_comment: "  Lovely evening  ",
    });
    expect(answered.data).toMatchObject({
      customer_verified_visit: true,
      feedback_rating: 5,
      feedback_comment: "Lovely evening",
    });
  });

  it("does not ask for feedback on the day of the visit or before it is over", async () => {
    const today = await pastBooking(1, "completed");
    const rows = (await fetchCustomerReservations(customer.client, customer.id)).filter((item) => item.id === today.id);
    expect(rows).toHaveLength(1);
    expect(pendingFeedback(rows, new Date())).toEqual([]);
    expect(pendingFeedback(rows, new Date(Date.now() + 26 * 3_600_000))).toHaveLength(1);

    const upcoming = await customer.client.rpc("book_table", {
      p_table_id: tableId,
      p_date: futureDate(3),
      p_time: "19:00",
      p_party_size: 4,
    });
    const early = await customer.client.rpc("submit_visit_feedback", {
      p_reservation_id: upcoming.data!.id,
      p_attended: true,
    });
    expect(early.error?.message).toMatch(/once the visit is over/);
  });

  it("seats a confirmed party once, and never onto an occupied table", async () => {
    const { data: reservation } = await admin
      .from("reservations")
      .select("id")
      .eq("customer_id", customer.id)
      .eq("status", "confirmed")
      .single();
    const walkIn = await owner.client.rpc("create_walk_in", { p_table_id: tableId, p_party_size: 2, p_guest_name: "Nikos" });
    expect(walkIn.error).toBeNull();

    const blocked = await owner.client.rpc("seat_reservation", { p_reservation_id: reservation!.id });
    expect(blocked.error?.message).toMatch(/still occupied/);
    const secondWalkIn = await owner.client.rpc("create_walk_in", { p_table_id: tableId, p_party_size: 2 });
    expect(secondWalkIn.error?.message).toMatch(/occupied/);

    await owner.client.rpc("checkout_cash", { p_reservation_id: walkIn.data!.id, p_bill_amount: 2_400 });
    const seated = await owner.client.rpc("seat_reservation", { p_reservation_id: reservation!.id });
    expect(seated.data?.status).toBe("seated");
    expect((await owner.client.rpc("seat_reservation", { p_reservation_id: reservation!.id })).error?.message).toMatch(
      /Only confirmed/,
    );
  });
});
