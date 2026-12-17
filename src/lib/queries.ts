import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database.types";
import { VENUE_COLUMNS, type FloorFixture, type FloorTable, type Reservation, type Transaction, type Venue } from "@/lib/types";

/** Queries shared by Server Components (first paint) and Client Components (live refetch). */

type Client = SupabaseClient<Database>;

export async function fetchVenue(client: Client, venueId: string): Promise<Venue | null> {
  const { data } = await client.from("venues").select(VENUE_COLUMNS).eq("id", venueId).maybeSingle();
  return data;
}

export async function fetchFloorTables(client: Client, venueId: string): Promise<FloorTable[]> {
  const { data, error } = await client
    .from("floor_tables")
    .select("*")
    .eq("venue_id", venueId)
    .eq("is_active", true)
    .order("table_number");
  if (error) throw error;
  return data;
}

export async function fetchFloorFixtures(client: Client, venueId: string): Promise<FloorFixture[]> {
  const { data, error } = await client
    .from("floor_fixtures")
    .select("*")
    .eq("venue_id", venueId)
    .order("created_at");
  if (error) throw error;
  return data;
}

export type Guest = { name: string; phone: string | null; no_show_count: number };
export type BoardReservation = Reservation & { customer: Guest | null };

const BOARD_SELECT = "*, customer:users(name, phone, no_show_count)" as const;

/**
 * Everything the live board needs: whoever is seated right now, plus all bookings in the window.
 */
export async function fetchBoardReservations(
  client: Client,
  venueId: string,
  fromIso: string,
  toIso: string,
): Promise<BoardReservation[]> {
  const [inWindow, seated] = await Promise.all([
    client
      .from("reservations")
      .select(BOARD_SELECT)
      .eq("venue_id", venueId)
      .gte("reservation_time", fromIso)
      .lt("reservation_time", toIso)
      .order("reservation_time"),
    client.from("reservations").select(BOARD_SELECT).eq("venue_id", venueId).eq("status", "seated"),
  ]);
  if (inWindow.error) throw inWindow.error;
  if (seated.error) throw seated.error;

  const byId = new Map<string, BoardReservation>();
  for (const row of [...seated.data, ...inWindow.data]) byId.set(row.id, row);
  return [...byId.values()].sort((a, b) => a.reservation_time.localeCompare(b.reservation_time));
}

/** Every bill attempt for the given reservations, including failed card attempts. */
export async function fetchTransactionsForReservations(
  client: Client,
  venueId: string,
  reservationIds: string[],
): Promise<Transaction[]> {
  if (reservationIds.length === 0) return [];
  const { data, error } = await client
    .from("transactions")
    .select("*")
    .eq("venue_id", venueId)
    .in("reservation_id", reservationIds)
    .in("status", ["requested", "processing", "paid", "failed"]);
  if (error) throw error;
  return data;
}

export type CustomerReservation = Reservation & {
  venue: Pick<Venue, "id" | "name" | "address" | "city" | "timezone" | "category"> | null;
  table: Pick<FloorTable, "table_number" | "capacity" | "zone"> | null;
};

const CUSTOMER_RESERVATION_SELECT =
  "*, venue:venues(id, name, address, city, timezone, category), table:floor_tables(table_number, capacity, zone)" as const;

export async function fetchCustomerReservations(client: Client, userId: string): Promise<CustomerReservation[]> {
  const { data, error } = await client
    .from("reservations")
    .select(CUSTOMER_RESERVATION_SELECT)
    .eq("customer_id", userId)
    .order("reservation_time", { ascending: false })
    .limit(100);
  if (error) throw error;
  return data;
}

export async function fetchCustomerReservation(
  client: Client,
  userId: string,
  reservationId: string,
): Promise<CustomerReservation | null> {
  const { data } = await client
    .from("reservations")
    .select(CUSTOMER_RESERVATION_SELECT)
    .eq("id", reservationId)
    .eq("customer_id", userId)
    .maybeSingle();
  return data;
}
