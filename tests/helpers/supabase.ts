import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database.types";

export const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "http://127.0.0.1:54321";
const PUBLISHABLE_KEY = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "";
const SECRET_KEY = process.env.SUPABASE_SECRET_KEY ?? "";
const PASSWORD = "Test-password-1";

export type Client = SupabaseClient<Database>;

const options = { auth: { persistSession: false, autoRefreshToken: false } };
export const admin: Client = createClient<Database>(SUPABASE_URL, SECRET_KEY || "missing", options);
export const anon = (): Client => createClient<Database>(SUPABASE_URL, PUBLISHABLE_KEY || "missing", options);

/** Integration suites are skipped, loudly, when no local Supabase stack is running. */
export async function supabaseAvailable(): Promise<boolean> {
  if (!PUBLISHABLE_KEY || !SECRET_KEY) return false;
  try {
    const response = await fetch(`${SUPABASE_URL}/auth/v1/health`, {
      headers: { apikey: PUBLISHABLE_KEY },
      signal: AbortSignal.timeout(3000),
    });
    return response.ok;
  } catch {
    return false;
  }
}

const createdUsers: string[] = [];
const createdVenues: string[] = [];

export type TestUser = { id: string; email: string; client: Client };

export async function createUser(role: "customer" | "merchant" | "super_admin", name = "Test User"): Promise<TestUser> {
  const email = `t-${crypto.randomUUID()}@test.dinespot.app`;
  const { data, error } = await admin.auth.admin.createUser({
    email,
    password: PASSWORD,
    email_confirm: true,
    user_metadata: { name, role: role === "super_admin" ? "customer" : role },
  });
  if (error || !data.user) throw new Error(`createUser: ${error?.message}`);
  createdUsers.push(data.user.id);
  if (role === "super_admin") {
    const { error: promoteError } = await admin.from("users").update({ role }).eq("id", data.user.id);
    if (promoteError) throw promoteError;
  }

  const client = anon();
  const { error: signInError } = await client.auth.signInWithPassword({ email, password: PASSWORD });
  if (signInError) throw signInError;
  return { id: data.user.id, email, client };
}

export async function createVenue(
  ownerId: string,
  overrides: Partial<Database["public"]["Tables"]["venues"]["Insert"]> = {},
) {
  const id = crypto.randomUUID();
  const { data, error } = await admin
    .from("venues")
    .insert({
      id,
      owner_id: ownerId,
      name: `Test Venue ${id.slice(0, 6)}`,
      category: "Mediterranean",
      address: "1 Test Street",
      city: "Nicosia",
      opens_at: "00:00",
      closes_at: "23:59",
      stripe_account_id: `acct_test_${id.replaceAll("-", "").slice(0, 16)}`,
      stripe_onboarding_complete: true,
      ...overrides,
    })
    .select()
    .single();
  if (error) throw error;
  createdVenues.push(id);
  return data;
}

export async function createTable(venueId: string, tableNumber: string, capacity = 4) {
  const { data, error } = await admin
    .from("floor_tables")
    .insert({ venue_id: venueId, table_number: tableNumber, capacity, pos_x: 200, pos_y: 200 })
    .select()
    .single();
  if (error) throw error;
  return data;
}

/** A date `daysAhead` days from now, as the venue (Europe/Nicosia) writes it. */
export function futureDate(daysAhead: number): string {
  const date = new Date(Date.now() + daysAhead * 86_400_000);
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Nicosia" }).format(date);
}

/** Books a table as the customer and seats the party as the venue owner. */
export async function seatBooking(
  customer: TestUser,
  merchant: TestUser,
  tableId: string,
  daysAhead: number,
  time = "19:00",
) {
  const { data: table, error: tableError } = await admin.from("floor_tables").select("capacity").eq("id", tableId).single();
  if (tableError) throw tableError;
  const party = table.capacity <= 2 ? table.capacity : Math.min(table.capacity, 4);
  const booked = await customer.client.rpc("book_table", {
    p_table_id: tableId,
    p_date: futureDate(daysAhead),
    p_time: time,
    p_party_size: party,
  });
  if (booked.error) throw new Error(`book_table: ${booked.error.message}`);
  const seated = await merchant.client.rpc("seat_reservation", { p_reservation_id: booked.data.id });
  if (seated.error) throw new Error(`seat_reservation: ${seated.error.message}`);
  return seated.data;
}

export async function cleanup() {
  if (createdVenues.length > 0) {
    for (const table of ["commission_ledger", "transactions", "commission_invoices", "reservations"] as const) {
      await admin.from(table).delete().in("venue_id", createdVenues);
    }
    await admin.from("venues").delete().in("id", createdVenues);
    createdVenues.length = 0;
  }
  for (const id of createdUsers.splice(0)) {
    await admin.auth.admin.deleteUser(id);
  }
}
