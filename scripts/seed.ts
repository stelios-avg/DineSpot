/**
 * Demo data for local development: three sign-in accounts, seven venues with floor plans, two
 * months of bookings and bills, and a live service in progress at the main venue.
 *
 *   npm run seed            (local Supabase only)
 *   npm run seed -- --force (any database; deletes and recreates the demo accounts' data)
 */
import { config } from "dotenv";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "../src/lib/supabase/database.types";
import { commissionFor } from "../src/lib/fees";
import { addDays, dateInTz, zonedTimeToUtc } from "../src/lib/time";

config({ path: ".env.local", quiet: true });
config({ quiet: true });

type Tables = Database["public"]["Tables"];
type TableInsert = Tables["floor_tables"]["Insert"];
type ReservationInsert = Tables["reservations"]["Insert"];
type TransactionInsert = Tables["transactions"]["Insert"];
type LedgerInsert = Tables["commission_ledger"]["Insert"];
type InvoiceInsert = Tables["commission_invoices"]["Insert"];

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const secretKey = process.env.SUPABASE_SECRET_KEY;
const demoPassword = process.env.DEMO_PASSWORD;
if (!demoPassword) {
  console.error("Set DEMO_PASSWORD in .env.local before seeding (see .env.example).");
  process.exit(1);
}
if (!url || !secretKey) {
  console.error("Set NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SECRET_KEY (see .env.example).");
  process.exit(1);
}
const isLocal = /\/\/(127\.0\.0\.1|localhost)[:/]/.test(url);
if (!isLocal && !process.argv.includes("--force")) {
  console.error(`Refusing to seed ${url}. Pass --force to seed a non-local database.`);
  process.exit(1);
}

const db = createClient<Database>(url, secretKey, { auth: { persistSession: false, autoRefreshToken: false } });
const TZ = "Europe/Nicosia";
const DOMAIN = "demo.dinespot.app";
const HISTORY_DAYS = 60;

// Deterministic randomness so every seed produces the same demo.
let state = 20261214;
function random(): number {
  state |= 0;
  state = (state + 0x6d2b79f5) | 0;
  let t = Math.imul(state ^ (state >>> 15), 1 | state);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const pick = <T>(items: readonly T[]): T => items[Math.floor(random() * items.length)];
const between = (min: number, max: number) => Math.floor(min + random() * (max - min + 1));

function check<T>(result: { data: T; error: { message: string } | null }, what: string): T {
  if (result.error) throw new Error(`${what}: ${result.error.message}`);
  return result.data;
}

async function insertInBatches<T>(rows: T[], insert: (batch: T[]) => PromiseLike<{ error: { message: string } | null }>, what: string) {
  for (let i = 0; i < rows.length; i += 400) {
    const { error } = await insert(rows.slice(i, i + 400));
    if (error) throw new Error(`${what}: ${error.message}`);
  }
}

// ---------------------------------------------------------------------------------------------
// Accounts
// ---------------------------------------------------------------------------------------------

const ACCOUNTS = [
  { key: "maria", name: "Maria Georgiou", phone: "+357 99 123456", role: "customer" },
  { key: "admin", name: "Eleni Platform", phone: null, role: "customer" },
  { key: "owner", name: "Andreas Christou", phone: "+357 25 100200", role: "merchant" },
  ...["Sofia Marino", "Kostas Ioannou", "Daniel Reyes", "Yuki Tanaka", "Anna Pavlou", "Marios Demetriou"].map(
    (name, index) => ({ key: `owner${index + 2}`, name, phone: null, role: "merchant" }),
  ),
  ...[
    "Christos Nicolaou",
    "Elena Petrou",
    "James Miller",
    "Katerina Loizou",
    "Omar Haddad",
    "Stella Antoniou",
    "Tom Becker",
    "Ioanna Savva",
  ].map((name, index) => ({ key: `guest${index + 1}`, name, phone: `+357 96 55${String(1000 + index * 37)}`, role: "customer" })),
] as const;

async function resetDemoData() {
  const { data: existing } = await db.from("users").select("id").like("email", `%@${DOMAIN}`);
  const userIds = (existing ?? []).map((user) => user.id);
  if (userIds.length === 0) return;

  const { data: venues } = await db.from("venues").select("id").in("owner_id", userIds);
  const venueIds = (venues ?? []).map((venue) => venue.id);
  if (venueIds.length > 0) {
    for (const table of ["commission_ledger", "transactions", "commission_invoices", "reservations"] as const) {
      check(await db.from(table).delete().in("venue_id", venueIds), `clear ${table}`);
    }
    check(await db.from("venues").delete().in("id", venueIds), "clear venues");
  }
  for (const id of userIds) {
    const { error } = await db.auth.admin.deleteUser(id);
    if (error) throw new Error(`delete user: ${error.message}`);
  }
}

async function createAccounts(): Promise<Record<string, string>> {
  const ids: Record<string, string> = {};
  for (const account of ACCOUNTS) {
    const { data, error } = await db.auth.admin.createUser({
      email: `${account.key}@${DOMAIN}`,
      password: demoPassword,
      email_confirm: true,
      user_metadata: { name: account.name, phone: account.phone, role: account.role },
    });
    if (error || !data.user) throw new Error(`create ${account.key}: ${error?.message}`);
    ids[account.key] = data.user.id;
  }
  check(await db.from("users").update({ role: "super_admin" }).eq("id", ids.admin), "promote admin");
  return ids;
}

// ---------------------------------------------------------------------------------------------
// Venues and floor plans
// ---------------------------------------------------------------------------------------------

type Spot = [number: string, shape: "round" | "square" | "rectangle", capacity: number, x: number, y: number, width?: number, rotation?: number];

const SIZE = { round: { 2: 70, 4: 90, 6: 110, 8: 130 }, square: { 2: 70, 4: 90 } } as const;

function tableRow(venueId: string, zone: "indoor" | "outdoor", [number, shape, capacity, x, y, width, rotation]: Spot): TableInsert {
  const side =
    shape === "rectangle"
      ? 90
      : ((SIZE[shape] as Record<number, number>)[capacity] ?? 90);
  return {
    id: crypto.randomUUID(),
    venue_id: venueId,
    table_number: number,
    capacity,
    pos_x: x,
    pos_y: y,
    width: shape === "rectangle" ? (width ?? 150) : side,
    height: side,
    rotation: rotation ?? 0,
    shape,
    zone,
  };
}

const MAIN_INDOOR: Spot[] = [
  ["1", "round", 2, 130, 140],
  ["2", "round", 2, 290, 140],
  ["3", "square", 4, 470, 140],
  ["4", "square", 4, 650, 140],
  ["5", "rectangle", 6, 860, 140],
  ["6", "round", 4, 150, 350],
  ["7", "rectangle", 8, 430, 350, 210],
  ["8", "round", 4, 710, 350],
  ["9", "square", 4, 880, 350],
  ["10", "round", 8, 200, 560],
  ["11", "rectangle", 6, 470, 560],
  ["12", "square", 4, 700, 560, undefined, 45],
  ["13", "round", 2, 870, 560],
];
const MAIN_OUTDOOR: Spot[] = [
  ["20", "round", 4, 160, 170],
  ["21", "round", 4, 400, 170],
  ["22", "round", 4, 640, 170],
  ["23", "round", 2, 860, 170],
  ["24", "rectangle", 6, 250, 450],
  ["25", "rectangle", 8, 560, 450, 210],
  ["26", "round", 4, 850, 450],
];
const SMALL_INDOOR: Spot[] = [
  ["1", "round", 2, 150, 150],
  ["2", "square", 4, 380, 150],
  ["3", "square", 4, 610, 150],
  ["4", "round", 2, 840, 150],
  ["5", "rectangle", 6, 220, 400],
  ["6", "round", 4, 500, 400],
  ["7", "rectangle", 6, 780, 400],
  ["8", "round", 6, 500, 590],
];
const SMALL_OUTDOOR: Spot[] = [
  ["T1", "round", 4, 220, 220],
  ["T2", "round", 4, 500, 220],
  ["T3", "round", 4, 780, 220],
  ["T4", "rectangle", 6, 500, 480],
];

type VenueSeed = {
  owner: string;
  name: string;
  category: string;
  city: string;
  address: string;
  description: string;
  opens: string;
  closes: string;
  /** Typical bill per guest in euro. */
  spend: [number, number];
  connected: boolean;
  billing: boolean;
  cashShare: number;
  noShowRate: number;
  billsPerDay: [number, number];
  main?: boolean;
  /** Hidden from the guest app. Kept for the platform demo. */
  listed?: boolean;
};

const VENUES: VenueSeed[] = [
  {
    owner: "owner",
    name: "Clasico All Day Bar",
    category: "Bar & Cocktails",
    city: "Limassol",
    address: "28 Oktovriou Avenue 114",
    description: "All-day bar, from a late lunch through the last round.",
    opens: "12:00",
    closes: "23:30",
    spend: [24, 46],
    connected: true,
    billing: true,
    cashShare: 0.3,
    noShowRate: 0.05,
    billsPerDay: [5, 9],
    main: true,
  },
  {
    owner: "owner2",
    name: "Taverna Pinelia",
    category: "Meze",
    city: "Nicosia",
    address: "Ledra Street 62",
    description: "A taverna table: grilled meats, meze and a long evening.",
    opens: "12:30",
    closes: "23:00",
    spend: [18, 34],
    connected: true,
    billing: true,
    cashShare: 0.2,
    noShowRate: 0.06,
    billsPerDay: [4, 7],
  },
  {
    owner: "owner3",
    name: "COZO | Comfort Zone",
    category: "Cafe & Brunch",
    city: "Larnaca",
    address: "Piale Pasha 37",
    description: "Comfort plates and an easy table, any time of day.",
    opens: "13:00",
    closes: "23:30",
    spend: [20, 30],
    connected: true,
    billing: false,
    cashShare: 0.45,
    noShowRate: 0.07,
    billsPerDay: [3, 6],
  },
  {
    owner: "owner4",
    name: "Crosta Nostra",
    category: "Italian",
    city: "Limassol",
    address: "Agiou Andreou 205",
    description: "Wood-fired pizza and the plates that go with it.",
    opens: "18:00",
    closes: "23:30",
    spend: [38, 70],
    connected: true,
    billing: true,
    cashShare: 0.1,
    noShowRate: 0.04,
    billsPerDay: [3, 6],
  },
  {
    owner: "owner5",
    name: "Tocayo",
    category: "Mediterranean",
    city: "Paphos",
    address: "Poseidonos Avenue 41",
    description: "A neighbourhood table for dinner with friends.",
    opens: "12:00",
    closes: "22:30",
    spend: [22, 40],
    connected: true,
    billing: true,
    cashShare: 0.15,
    noShowRate: 0.05,
    billsPerDay: [3, 5],
  },
  {
    owner: "owner6",
    name: "Kafeneio 1924",
    category: "Cafe & Brunch",
    city: "Nicosia",
    address: "Onasagorou 15",
    description: "All-day brunch, Cypriot coffee and pastries in a restored townhouse.",
    opens: "08:00",
    closes: "18:00",
    spend: [9, 18],
    // Not yet onboarded with Stripe: every bill is cash, so commission accrues.
    listed: false,
    connected: false,
    billing: false,
    cashShare: 1,
    noShowRate: 0.05,
    billsPerDay: [3, 6],
  },
  {
    owner: "owner7",
    name: "Blue Lantern Bar",
    category: "Bar & Cocktails",
    city: "Ayia Napa",
    address: "Nissi Avenue 8",
    description: "Signature cocktails and small plates until late.",
    opens: "17:00",
    closes: "23:30",
    // Deliberately suspicious: many no-shows and implausibly small cash bills.
    spend: [3, 6],
    listed: false,
    connected: true,
    billing: false,
    cashShare: 0.9,
    noShowRate: 0.36,
    billsPerDay: [2, 4],
  },
];

// ---------------------------------------------------------------------------------------------
// History
// ---------------------------------------------------------------------------------------------

type History = {
  reservations: ReservationInsert[];
  transactions: TransactionInsert[];
  ledger: LedgerInsert[];
  invoices: InvoiceInsert[];
  balance: number;
};

const COMMENTS = ["Lovely evening, great service.", "Food was excellent.", "A bit slow but worth it.", null, null, null];

function buildHistory(
  venue: VenueSeed & { id: string },
  tables: TableInsert[],
  guests: string[],
  now: Date,
): History {
  const history: History = { reservations: [], transactions: [], ledger: [], invoices: [], balance: 0 };
  const today = dateInTz(now, TZ);
  const openMinutes = Number(venue.opens.slice(0, 2)) * 60 + Number(venue.opens.slice(3));
  const closeMinutes = Number(venue.closes.slice(0, 2)) * 60 + Number(venue.closes.slice(3));
  const lastSeating = closeMinutes - 90;

  for (let offset = HISTORY_DAYS; offset >= 1; offset -= 1) {
    const day = addDays(today, -offset);

    // Month-end fallback on the 1st: bill whatever cash commission was not netted.
    if (day.endsWith("-01") && history.balance >= 50) {
      const periodEnd = addDays(day, -1);
      const invoiceId = crypto.randomUUID();
      const createdAt = zonedTimeToUtc(day, "05:00", TZ).toISOString();
      history.invoices.push({
        id: invoiceId,
        venue_id: venue.id,
        period_start: `${periodEnd.slice(0, 8)}01`,
        period_end: periodEnd,
        amount: history.balance,
        status: venue.billing ? "paid" : "failed",
        failure_reason: venue.billing ? null : "No SEPA mandate or card on file.",
        created_at: createdAt,
        settled_at: createdAt,
      });
      if (venue.billing) {
        history.ledger.push({
          venue_id: venue.id,
          invoice_id: invoiceId,
          entry_type: "monthly_billing_collected",
          amount: -history.balance,
          balance_after: 0,
          created_at: createdAt,
        });
        history.balance = 0;
      }
    }

    const slots = Array.from({ length: between(...venue.billsPerDay) }, () =>
      Math.round(between(openMinutes, lastSeating) / 30) * 30,
    ).sort((a, b) => a - b);

    for (const minutes of slots) {
      const table = pick(tables);
      const party = between(1, Math.min(table.capacity, 6));
      const time = `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
      const start = zonedTimeToUtc(day, time, TZ);
      const end = new Date(start.getTime() + 105 * 60_000);
      const isWalkIn = random() < 0.2;
      const noShow = !isWalkIn && random() < venue.noShowRate;
      const reservationId = crypto.randomUUID();
      const answered = !isWalkIn && random() < 0.55;
      // A few guests of the suspicious venue insist they were there.
      const disputed = noShow && venue.noShowRate > 0.3 && random() < 0.3;
      const responded = disputed || (!noShow && answered);

      history.reservations.push({
        id: reservationId,
        venue_id: venue.id,
        table_id: table.id!,
        customer_id: isWalkIn ? null : pick(guests),
        guest_name: isWalkIn ? pick(["Walk-in", "Walk-in", "Nikos", "Hotel guest"]) : null,
        reservation_time: start.toISOString(),
        end_time: end.toISOString(),
        party_size: party,
        status: noShow ? "no_show" : "completed",
        is_walk_in: isWalkIn,
        seated_at: noShow ? null : start.toISOString(),
        completed_at: noShow ? null : end.toISOString(),
        customer_verified_visit: responded ? true : null,
        customer_responded_at: responded ? addHours(end, 20).toISOString() : null,
        feedback_rating: !noShow && answered ? between(3, 5) : null,
        feedback_comment: !noShow && answered ? pick(COMMENTS) : null,
        created_at: addHours(start, -between(3, 72)).toISOString(),
      });
      if (noShow) continue;

      const bill = Math.round(party * between(venue.spend[0] * 100, venue.spend[1] * 100));
      const fee = isWalkIn ? 0 : commissionFor(bill);
      // Yesterday's bills at the main venue are cash, so it starts the demo owing commission.
      const cash = !venue.connected || (venue.main && offset === 1) || random() < venue.cashShare;
      const method = cash ? "cash" : isWalkIn || random() < 0.35 ? "tap_to_pay" : "in_app";
      const netted = cash ? 0 : Math.min(history.balance, bill - fee);
      const transactionId = crypto.randomUUID();
      const paidAt = end.toISOString();

      history.transactions.push({
        id: transactionId,
        reservation_id: reservationId,
        venue_id: venue.id,
        bill_amount: bill,
        platform_fee_2_percent: fee,
        netted_cash_fee: netted,
        payment_method: method,
        status: "paid",
        stripe_payment_intent_id: cash ? null : `pi_sim_${transactionId.replaceAll("-", "").slice(0, 24)}`,
        created_at: paidAt,
        paid_at: paidAt,
      });

      if (cash && fee > 0) {
        history.balance += fee;
        history.ledger.push({
          venue_id: venue.id,
          transaction_id: transactionId,
          entry_type: "cash_commission_accrued",
          amount: fee,
          balance_after: history.balance,
          created_at: paidAt,
        });
      } else if (netted > 0) {
        history.balance -= netted;
        history.ledger.push({
          venue_id: venue.id,
          transaction_id: transactionId,
          entry_type: "netted_from_digital_payment",
          amount: -netted,
          balance_after: history.balance,
          created_at: paidAt,
        });
      }
    }
  }
  return history;
}

function addHours(date: Date, hours: number): Date {
  return new Date(date.getTime() + hours * 3_600_000);
}

// ---------------------------------------------------------------------------------------------

async function main() {
  const now = new Date();
  console.log(`Seeding ${url}`);
  await resetDemoData();
  const ids = await createAccounts();
  const guests = Object.entries(ids)
    .filter(([key]) => key.startsWith("guest"))
    .map(([, id]) => id);

  const venueIds: Record<string, string> = {};
  const venueTables: Record<string, TableInsert[]> = {};

  for (const venue of VENUES) {
    const id = crypto.randomUUID();
    venueIds[venue.name] = id;
    check(
      await db.from("venues").insert({
        id,
        owner_id: ids[venue.owner],
        name: venue.name,
        description: venue.description,
        category: venue.category,
        address: venue.address,
        city: venue.city,
        opens_at: venue.opens,
        closes_at: venue.closes,
        stripe_account_id: venue.connected ? `acct_sim_${id.replaceAll("-", "").slice(0, 16)}` : null,
        stripe_onboarding_complete: venue.connected,
        is_active: venue.listed !== false,
        created_at: addHours(now, -24 * (HISTORY_DAYS + 5)).toISOString(),
      }),
      `venue ${venue.name}`,
    );

    const tables = [
      ...(venue.main ? MAIN_INDOOR : SMALL_INDOOR).map((spot) => tableRow(id, "indoor", spot)),
      ...(venue.main ? MAIN_OUTDOOR : SMALL_OUTDOOR).map((spot) => tableRow(id, "outdoor", spot)),
    ];
    venueTables[venue.name] = tables;
    check(await db.from("floor_tables").insert(tables), `tables ${venue.name}`);

    if (venue.billing) {
      check(
        await db.from("venue_payment_settings").insert({
          venue_id: id,
          billing_payment_method_id: "pm_sim_sepa_debit",
          billing_payment_method_type: "sepa_debit",
          billing_payment_method_label: "SEPA Direct Debit ···· 3000 (simulated)",
        }),
        `billing ${venue.name}`,
      );
    }
    if (venue.main) {
      check(
        await db.from("venue_terminal_readers").insert({
          venue_id: id,
          label: "Front desk reader",
          stripe_reader_id: `tmr_sim_${id.replaceAll("-", "").slice(0, 16)}`,
          is_simulated: true,
        }),
        "reader",
      );
    }

    const history = buildHistory({ ...venue, id }, tables, guests, now);
    await insertInBatches(history.reservations, (batch) => db.from("reservations").insert(batch), "reservations");
    await insertInBatches(history.transactions, (batch) => db.from("transactions").insert(batch), "transactions");
    await insertInBatches(history.invoices, (batch) => db.from("commission_invoices").insert(batch), "invoices");
    await insertInBatches(history.ledger, (batch) => db.from("commission_ledger").insert(batch), "ledger");
    check(await db.from("venues").update({ unpaid_cash_commission: history.balance }).eq("id", id), "balance");
    console.log(
      `  ${venue.name.padEnd(24)} ${String(history.transactions.length).padStart(4)} bills, owes ${(history.balance / 100).toFixed(2)}`,
    );
  }

  // --- A service in progress at the main venue ---------------------------------------------
  const mainId = venueIds["Clasico All Day Bar"];
  const table = (number: string) => venueTables["Clasico All Day Bar"].find((t) => t.table_number === number)!.id!;
  const minutes = (delta: number) => new Date(Math.round((now.getTime() + delta * 60_000) / 300_000) * 300_000);
  const live = (
    tableNumber: string,
    startIn: number,
    party: number,
    extra: Partial<ReservationInsert>,
  ): ReservationInsert => ({
    venue_id: mainId,
    table_id: table(tableNumber),
    reservation_time: minutes(startIn).toISOString(),
    end_time: minutes(startIn + 120).toISOString(),
    party_size: party,
    // Bulk inserts need the same keys on every row.
    customer_id: null,
    guest_name: null,
    is_walk_in: false,
    notes: null,
    seated_at: null,
    ...extra,
  });

  check(
    await db.from("reservations").insert([
      // Maria is at table 5 right now: send her the bill from the venue dashboard.
      live("5", -50, 4, { customer_id: ids.maria, status: "seated", seated_at: minutes(-45).toISOString(), notes: "Birthday dinner, candle on the dessert please" }),
      live("3", -35, 2, { customer_id: ids.guest1, status: "seated", seated_at: minutes(-30).toISOString() }),
      live("7", -70, 6, { status: "seated", is_walk_in: true, guest_name: "Nikos", seated_at: minutes(-70).toISOString() }),
      live("21", -20, 3, { status: "seated", is_walk_in: true, guest_name: "Walk-in", seated_at: minutes(-20).toISOString() }),
      // Running late: can be seated or marked as a no-show.
      live("1", -25, 2, { customer_id: ids.guest4, status: "confirmed" }),
      live("2", 40, 2, { customer_id: ids.guest2, status: "confirmed", notes: "Window seat if possible" }),
      live("8", 55, 4, { customer_id: ids.guest5, status: "confirmed" }),
      live("9", 180, 4, { customer_id: ids.guest3, status: "confirmed" }),
      live("24", 150, 5, { customer_id: ids.guest6, status: "confirmed", notes: "One guest is gluten-free" }),
    ]),
    "live service",
  );
  check(await db.from("users").update({ no_show_count: 2 }).eq("id", ids.guest4), "guest4 history");

  // --- Maria's history: yesterday's visit awaiting feedback, and a no-show report to dispute --
  const today = dateInTz(now, TZ);
  const fellini = venueIds["Taverna Pinelia"];
  const felliniTable = venueTables["Taverna Pinelia"][1].id!;
  const visitStart = zonedTimeToUtc(addDays(today, -1), "20:00", TZ);
  const visitId = crypto.randomUUID();
  check(
    await db.from("reservations").insert({
      id: visitId,
      venue_id: fellini,
      table_id: felliniTable,
      customer_id: ids.maria,
      reservation_time: visitStart.toISOString(),
      end_time: addHours(visitStart, 2).toISOString(),
      party_size: 2,
      status: "completed",
      seated_at: visitStart.toISOString(),
      completed_at: addHours(visitStart, 1.75).toISOString(),
    }),
    "maria visit",
  );
  check(
    await db.from("transactions").insert({
      reservation_id: visitId,
      venue_id: fellini,
      bill_amount: 6450,
      platform_fee_2_percent: commissionFor(6450),
      payment_method: "in_app",
      status: "paid",
      stripe_payment_intent_id: `pi_sim_${visitId.replaceAll("-", "").slice(0, 24)}`,
      paid_at: addHours(visitStart, 1.75).toISOString(),
    }),
    "maria bill",
  );

  const lanternStart = zonedTimeToUtc(addDays(today, -3), "21:00", TZ);
  check(
    await db.from("reservations").insert({
      venue_id: venueIds["Blue Lantern Bar"],
      table_id: venueTables["Blue Lantern Bar"][2].id!,
      customer_id: ids.maria,
      reservation_time: lanternStart.toISOString(),
      end_time: addHours(lanternStart, 2).toISOString(),
      party_size: 2,
      status: "no_show",
    }),
    "maria no-show report",
  );
  check(await db.from("users").update({ no_show_count: 1 }).eq("id", ids.maria), "maria no-show count");

  const { data: codes } = await db.from("venues").select("name, staff_login_code").order("name");
  console.log("\nRestaurant codes (website login, one per venue)");
  for (const venue of codes ?? []) console.log(`  ${venue.staff_login_code}   ${venue.name}`);

  console.log("\nDemo accounts (password: the DEMO_PASSWORD value in .env.local)");
  console.log(`  Guest           maria@${DOMAIN}`);
  console.log(`  Venue           owner@${DOMAIN}   (Clasico All Day Bar)`);
  console.log(`  Platform owner  admin@${DOMAIN}`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
