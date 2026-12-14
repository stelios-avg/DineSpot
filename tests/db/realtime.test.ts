import type { RealtimeChannel } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  admin,
  anon,
  cleanup,
  createTable,
  createUser,
  createVenue,
  seatBooking,
  supabaseAvailable,
  type Client,
  type TestUser,
} from "../helpers/supabase";

const available = await supabaseAvailable();

type Listener = { channel: RealtimeChannel; events: string[]; status: string };

/** Joins a private broadcast topic and records the events it receives. */
async function listen(client: Client, topic: string): Promise<Listener> {
  await client.realtime.setAuth();
  const listener: Listener = { channel: client.channel(topic, { config: { private: true } }), events: [], status: "" };
  listener.channel.on("broadcast", { event: "*" }, (message) => listener.events.push(message.event));
  await new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, 8_000);
    listener.channel.subscribe((status) => {
      listener.status = status;
      if (status === "SUBSCRIBED" || status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
        clearTimeout(timer);
        resolve();
      }
    });
  });
  return listener;
}

async function waitFor(check: () => boolean, timeout = 8_000) {
  const deadline = Date.now() + timeout;
  while (!check() && Date.now() < deadline) await new Promise((resolve) => setTimeout(resolve, 100));
}

describe.skipIf(!available)("realtime channels", () => {
  let owner: TestUser;
  let rival: TestUser;
  let customer: TestUser;
  let stranger: TestUser;
  let venueId: string;
  let tableId: string;
  const clients: Client[] = [];

  beforeAll(async () => {
    [owner, rival, customer, stranger] = await Promise.all([
      createUser("merchant"),
      createUser("merchant"),
      createUser("customer"),
      createUser("customer"),
    ]);
    venueId = (await createVenue(owner.id)).id;
    tableId = (await createTable(venueId, "1")).id;
    clients.push(owner.client, rival.client, customer.client, stranger.client);
  });
  afterAll(async () => {
    await Promise.all(clients.map((client) => client.removeAllChannels()));
    await cleanup();
  });

  it("delivers booking, seating and bill events to the right audiences only", async () => {
    const visitor = anon();
    clients.push(visitor);

    const publicFloor = await listen(visitor, `venue:${venueId}`);
    const staff = await listen(owner.client, `venue-staff:${venueId}`);
    const guest = await listen(customer.client, `user:${customer.id}`);
    expect(publicFloor.status).toBe("SUBSCRIBED");
    expect(staff.status).toBe("SUBSCRIBED");
    expect(guest.status).toBe("SUBSCRIBED");

    const rivalOnStaff = await listen(rival.client, `venue-staff:${venueId}`);
    const strangerOnGuest = await listen(stranger.client, `user:${customer.id}`);
    const visitorOnStaff = await listen(visitor, `venue-staff:${venueId}`);
    expect(rivalOnStaff.status).not.toBe("SUBSCRIBED");
    expect(strangerOnGuest.status).not.toBe("SUBSCRIBED");
    expect(visitorOnStaff.status).not.toBe("SUBSCRIBED");

    const reservation = await seatBooking(customer, owner, tableId, 2);
    await waitFor(() => publicFloor.events.length >= 2 && staff.events.length >= 2 && guest.events.length >= 2);
    expect(publicFloor.events).toContain("tables_changed");
    expect(staff.events).toContain("reservations_changed");
    expect(guest.events).toContain("reservation_changed");

    // Option A: the waiter sends the bill and the guest's screen hears about it.
    const bill = await admin.rpc("create_payment_request", {
      p_actor_id: owner.id,
      p_reservation_id: reservation.id,
      p_bill_amount: 6_400,
      p_method: "in_app",
    });
    await waitFor(() => guest.events.includes("bill_changed") && staff.events.includes("transactions_changed"));
    expect(guest.events).toContain("bill_changed");
    expect(staff.events).toContain("transactions_changed");
    expect(publicFloor.events).not.toContain("bill_changed");
    expect(publicFloor.events).not.toContain("transactions_changed");

    await admin.rpc("finalize_payment", { p_transaction_id: bill.data!.id });
    const before = publicFloor.events.length;
    await waitFor(() => publicFloor.events.length > before);
    expect(publicFloor.events.length).toBeGreaterThan(before);

    expect(rivalOnStaff.events).toEqual([]);
    expect(strangerOnGuest.events).toEqual([]);
    expect(visitorOnStaff.events).toEqual([]);
  });

  it("tells guests when the venue changes its floor plan", async () => {
    const visitor = anon();
    clients.push(visitor);
    const publicFloor = await listen(visitor, `venue:${venueId}`);
    await owner.client.from("floor_tables").update({ pos_x: 480 }).eq("id", tableId);
    await waitFor(() => publicFloor.events.includes("layout_changed"));
    expect(publicFloor.events).toContain("layout_changed");
  });

  it("does not let clients publish on a channel", async () => {
    const visitor = anon();
    clients.push(visitor);
    const victim = await listen(visitor, `venue:${venueId}`);
    const attacker = await listen(stranger.client, `venue:${venueId}`);
    await attacker.channel.send({ type: "broadcast", event: "tables_changed", payload: { forged: true } });
    await new Promise((resolve) => setTimeout(resolve, 1_500));
    expect(victim.events).toEqual([]);
  });
});
