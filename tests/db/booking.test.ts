import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  admin,
  anon,
  cleanup,
  createTable,
  createUser,
  createVenue,
  futureDate,
  supabaseAvailable,
  type TestUser,
} from "../helpers/supabase";

const available = await supabaseAvailable();
if (!available) console.warn("Skipping database tests: local Supabase is not running (npm run db:start).");

describe.skipIf(!available)("booking", () => {
  let merchant: TestUser;
  let alice: TestUser;
  let bob: TestUser;
  let venueId: string;
  let tableA: string;
  let tableB: string;

  beforeAll(async () => {
    [merchant, alice, bob] = await Promise.all([createUser("merchant"), createUser("customer"), createUser("customer")]);
    const venue = await createVenue(merchant.id, { opens_at: "12:00", closes_at: "23:00" });
    venueId = venue.id;
    tableA = (await createTable(venueId, "A", 4)).id;
    tableB = (await createTable(venueId, "B", 2)).id;
  });
  afterAll(cleanup);

  const book = (user: TestUser, tableId: string, time: string, party = 2, days = 2) =>
    user.client.rpc("book_table", {
      p_table_id: tableId,
      p_date: futureDate(days),
      p_time: time,
      p_party_size: party,
    });

  it("books a free table at no charge and holds it for the venue's table time", async () => {
    const { data, error } = await book(alice, tableA, "19:00", 4);
    expect(error).toBeNull();
    expect(data).toMatchObject({ status: "confirmed", customer_id: alice.id, is_walk_in: false, party_size: 4 });
    expect(Date.parse(data!.end_time) - Date.parse(data!.reservation_time)).toBe(120 * 60_000);

    const { data: transactions } = await admin.from("transactions").select("id").eq("reservation_id", data!.id);
    expect(transactions).toEqual([]);
  });

  it("shows the table as reserved to everyone, including signed-out visitors", async () => {
    const { data, error } = await anon().rpc("get_table_availability", {
      p_venue_id: venueId,
      p_date: futureDate(2),
      p_time: "20:00",
    });
    expect(error).toBeNull();
    const status = Object.fromEntries(data!.map((row) => [row.table_id, row.status]));
    expect(status[tableA]).toBe("reserved");
    expect(status[tableB]).toBe("available");
  });

  it("rejects a second booking that overlaps the same table", async () => {
    const { error } = await book(bob, tableA, "20:30", 4);
    expect(error?.message).toMatch(/just been taken/);
  });

  it("lets only one of two simultaneous bookings win", async () => {
    const [carol, dave] = await Promise.all([createUser("customer"), createUser("customer")]);
    const results = await Promise.all([book(carol, tableB, "13:00"), book(dave, tableB, "13:00")]);
    expect(results.filter((result) => !result.error)).toHaveLength(1);
    expect(results.find((result) => result.error)?.error?.message).toMatch(/just been taken/);
  });

  it("allows back-to-back bookings on the same table", async () => {
    const { error } = await book(bob, tableA, "21:00", 4);
    expect(error).toBeNull();
  });

  it("stops a guest from holding two tables at once", async () => {
    const { error } = await book(alice, tableB, "19:30");
    expect(error?.message).toMatch(/already have a booking/);
  });

  it("enforces capacity, opening hours and past times", async () => {
    expect((await book(bob, tableB, "15:00", 3)).error?.message).toMatch(/seats up to 2/);
    expect((await book(bob, tableB, "23:00")).error?.message).toMatch(/takes bookings between/);
    expect((await book(bob, tableB, "09:00")).error?.message).toMatch(/takes bookings between/);
    expect((await book(bob, tableB, "15:00", 2, -1)).error?.message).toMatch(/already passed/);
  });

  it("books a table for a guest who only leaves a name and a phone number", async () => {
    const missing = await anon().rpc("book_table", {
      p_table_id: tableB,
      p_date: futureDate(9),
      p_time: "18:00",
      p_party_size: 2,
    });
    expect(missing.error?.message).toMatch(/name for the booking/);

    const booked = await anon().rpc("book_table", {
      p_table_id: tableB,
      p_date: futureDate(9),
      p_time: "18:00",
      p_party_size: 2,
      p_guest_name: "Nikos",
      p_guest_phone: "+357 99 111222",
    });
    expect(booked.error).toBeNull();
    expect(booked.data).toMatchObject({
      customer_id: null,
      guest_name: "Nikos",
      guest_phone: "+357 99 111222",
      party_size: 2,
      status: "confirmed",
    });
  });

  it("frees the table when the guest cancels, and only the guest or venue can cancel", async () => {
    const { data: reservation } = await book(alice, tableA, "13:00", 4, 4);
    expect((await bob.client.rpc("cancel_reservation", { p_reservation_id: reservation!.id })).error).not.toBeNull();

    const cancelled = await alice.client.rpc("cancel_reservation", { p_reservation_id: reservation!.id });
    expect(cancelled.data?.status).toBe("cancelled");
    expect((await book(bob, tableA, "13:00", 4, 4)).error).toBeNull();
  });

  it("lists venues with live availability for the requested slot", async () => {
    const { data, error } = await anon().rpc("search_venues", {
      p_date: futureDate(2),
      p_time: "19:30",
      p_party_size: 2,
      p_city: "Nicosia",
    });
    expect(error).toBeNull();
    const venue = data!.find((row) => row.id === venueId);
    expect(venue).toMatchObject({ total_tables: 2, available_tables: 1, is_open_at_time: true });

    const forFour = await anon().rpc("search_venues", { p_date: futureDate(2), p_time: "19:30", p_party_size: 4 });
    expect(forFour.data!.find((row) => row.id === venueId)?.available_tables).toBe(0);
  });

  it("keeps a party of 1 or 2 on tables that seat at most 2", async () => {
    expect((await book(bob, tableA, "18:00", 1, 7)).error?.message).toMatch(/up to 2 guests/);
    expect((await book(bob, tableA, "18:00", 2, 7)).error?.message).toMatch(/up to 2 guests/);
    expect((await book(bob, tableB, "18:00", 1, 7)).error).toBeNull();

    const forTwo = await anon().rpc("search_venues", { p_date: futureDate(8), p_time: "18:00", p_party_size: 2 });
    const forFour = await anon().rpc("search_venues", { p_date: futureDate(8), p_time: "18:00", p_party_size: 4 });
    expect(forTwo.data!.find((row) => row.id === venueId)?.available_tables).toBe(1);
    expect(forFour.data!.find((row) => row.id === venueId)?.available_tables).toBe(1);
  });
});
