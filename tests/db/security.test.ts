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
  type TestUser,
} from "../helpers/supabase";

const available = await supabaseAvailable();

describe.skipIf(!available)("row-level security and privileges", () => {
  let owner: TestUser;
  let rival: TestUser;
  let customer: TestUser;
  let otherCustomer: TestUser;
  let superAdmin: TestUser;
  let venueId: string;
  let rivalVenueId: string;
  let tableId: string;
  let reservationId: string;
  let transactionId: string;

  beforeAll(async () => {
    [owner, rival, customer, otherCustomer, superAdmin] = await Promise.all([
      createUser("merchant", "Owner"),
      createUser("merchant", "Rival"),
      createUser("customer", "Guest One"),
      createUser("customer", "Guest Two"),
      createUser("super_admin", "Platform"),
    ]);
    venueId = (await createVenue(owner.id, { unpaid_cash_commission: 1_234 })).id;
    rivalVenueId = (await createVenue(rival.id)).id;
    tableId = (await createTable(venueId, "1")).id;

    const reservation = await seatBooking(customer, owner, tableId, 2);
    reservationId = reservation.id;
    const bill = await admin.rpc("create_payment_request", {
      p_actor_id: owner.id,
      p_reservation_id: reservationId,
      p_bill_amount: 8_000,
      p_method: "in_app",
    });
    transactionId = bill.data!.id;
  });
  afterAll(cleanup);

  describe("venues", () => {
    it("never exposes Stripe account ids or commission balances through the Data API", async () => {
      for (const client of [anon(), customer.client, rival.client, owner.client]) {
        for (const column of ["stripe_account_id", "unpaid_cash_commission", "commission_bps"]) {
          const { data, error } = await client.from("venues").select(column).eq("id", venueId);
          expect(data).toBeNull();
          expect(error?.code).toBe("42501");
        }
      }
      const { error } = await anon().from("venues").select("*").eq("id", venueId);
      expect(error?.code).toBe("42501");
    });

    it("shows the public profile to anyone and the account only to its owner and the platform", async () => {
      const { data } = await anon().from("venues").select("id, name, stripe_onboarding_complete").eq("id", venueId);
      expect(data).toHaveLength(1);

      const own = await owner.client.rpc("get_venue_account", { p_venue_id: venueId });
      expect(own.data?.[0]).toMatchObject({ unpaid_cash_commission: 1_234 });
      expect((await superAdmin.client.rpc("get_venue_account", { p_venue_id: venueId })).data).toHaveLength(1);
      expect((await rival.client.rpc("get_venue_account", { p_venue_id: venueId })).data).toEqual([]);
      expect((await customer.client.rpc("get_venue_account", { p_venue_id: venueId })).data).toEqual([]);
    });

    it("stops owners from editing platform-controlled fields or other venues", async () => {
      for (const patch of [
        { unpaid_cash_commission: 0 },
        { commission_bps: 0 },
        { stripe_account_id: "acct_attacker" },
        { stripe_onboarding_complete: true },
        { is_active: true },
        { owner_id: rival.id },
      ]) {
        const { error } = await owner.client.from("venues").update(patch).eq("id", venueId);
        expect(error?.code, JSON.stringify(patch)).toBe("42501");
      }

      await rival.client.from("venues").update({ name: "Hijacked" }).eq("id", venueId);
      const { data } = await admin.from("venues").select("name, unpaid_cash_commission").eq("id", venueId).single();
      expect(data?.name).not.toBe("Hijacked");
      expect(data?.unpaid_cash_commission).toBe(1_234);

      const renamed = await owner.client.from("venues").update({ description: "Fresh fish daily" }).eq("id", venueId);
      expect(renamed.error).toBeNull();
    });

    it("lets only merchants create venues, and only for themselves", async () => {
      const venue = { name: "Sneaky", category: "Bar", address: "1 Street", city: "Nicosia" };
      expect((await customer.client.from("venues").insert({ ...venue, owner_id: customer.id })).error).not.toBeNull();
      expect((await rival.client.from("venues").insert({ ...venue, owner_id: owner.id })).error).not.toBeNull();
    });

    it("hides suspended venues from guests but not from their owner", async () => {
      await admin.from("venues").update({ is_active: false }).eq("id", rivalVenueId);
      expect((await anon().from("venues").select("id").eq("id", rivalVenueId)).data).toEqual([]);
      expect((await rival.client.from("venues").select("id").eq("id", rivalVenueId)).data).toHaveLength(1);
      await admin.from("venues").update({ is_active: true }).eq("id", rivalVenueId);
    });
  });

  describe("users", () => {
    it("keeps role and no-show count out of the user's hands", async () => {
      expect((await customer.client.from("users").update({ role: "super_admin" }).eq("id", customer.id)).error?.code).toBe(
        "42501",
      );
      expect((await customer.client.from("users").update({ no_show_count: 0 }).eq("id", customer.id)).error?.code).toBe(
        "42501",
      );
      expect((await customer.client.from("users").update({ name: "Renamed Guest" }).eq("id", customer.id)).error).toBeNull();

      await customer.client.from("users").update({ name: "Defaced" }).eq("id", otherCustomer.id);
      const { data } = await admin.from("users").select("name").eq("id", otherCustomer.id).single();
      expect(data?.name).toBe("Guest Two");
    });

    it("cannot be signed up as a super admin", async () => {
      const email = `t-${crypto.randomUUID()}@test.dinespot.app`;
      const { data } = await anon().auth.signUp({
        email,
        password: "Test-password-1",
        options: { data: { name: "Mallory", role: "super_admin" } },
      });
      const { data: profile } = await admin.from("users").select("role").eq("id", data.user!.id).single();
      expect(profile?.role).toBe("customer");
      await admin.auth.admin.deleteUser(data.user!.id);
    });

    it("shows a profile to its owner, to venues the guest has booked, and to nobody else", async () => {
      const visibleTo = async (client: TestUser["client"]) =>
        (await client.from("users").select("id").eq("id", customer.id)).data?.length ?? 0;
      expect(await visibleTo(customer.client)).toBe(1);
      expect(await visibleTo(owner.client)).toBe(1);
      expect(await visibleTo(superAdmin.client)).toBe(1);
      expect(await visibleTo(rival.client)).toBe(0);
      expect(await visibleTo(otherCustomer.client)).toBe(0);
      expect((await anon().from("users").select("id")).error?.code).toBe("42501");
    });
  });

  describe("floor plans", () => {
    it("are public to read and editable only by the venue owner", async () => {
      expect((await anon().from("floor_tables").select("id").eq("venue_id", venueId)).data).toHaveLength(1);

      const row = { venue_id: venueId, table_number: "99", capacity: 2, pos_x: 10, pos_y: 10 };
      expect((await rival.client.from("floor_tables").insert(row)).error).not.toBeNull();
      expect((await customer.client.from("floor_tables").insert(row)).error).not.toBeNull();

      await rival.client.from("floor_tables").update({ capacity: 12 }).eq("id", tableId);
      await rival.client.from("floor_tables").delete().eq("id", tableId);
      const { data } = await admin.from("floor_tables").select("capacity").eq("id", tableId).single();
      expect(data?.capacity).toBe(4);

      const moved = await owner.client.from("floor_tables").update({ pos_x: 320, zone: "outdoor" }).eq("id", tableId);
      expect(moved.error).toBeNull();
    });
  });

  describe("reservations and bills", () => {
    it("are visible to the guest and the venue only", async () => {
      const visibleTo = async (client: TestUser["client"]) =>
        (await client.from("reservations").select("id").eq("id", reservationId)).data?.length ?? 0;
      expect(await visibleTo(customer.client)).toBe(1);
      expect(await visibleTo(owner.client)).toBe(1);
      expect(await visibleTo(superAdmin.client)).toBe(1);
      expect(await visibleTo(otherCustomer.client)).toBe(0);
      expect(await visibleTo(rival.client)).toBe(0);
    });

    it("cannot be written directly; every change goes through a function", async () => {
      const insert = await customer.client.from("reservations").insert({
        venue_id: venueId,
        table_id: tableId,
        customer_id: customer.id,
        reservation_time: new Date(Date.now() + 5 * 86_400_000).toISOString(),
        end_time: new Date(Date.now() + 5 * 86_400_000 + 7_200_000).toISOString(),
        party_size: 2,
      });
      expect(insert.error?.code).toBe("42501");
      expect((await owner.client.from("reservations").update({ status: "completed" }).eq("id", reservationId)).error?.code).toBe(
        "42501",
      );
      expect((await owner.client.from("transactions").update({ status: "paid" }).eq("id", transactionId)).error?.code).toBe(
        "42501",
      );
      expect((await owner.client.from("commission_ledger").delete().eq("venue_id", venueId)).error?.code).toBe("42501");
    });

    it("shows guests their bill without the venue's fee breakdown", async () => {
      expect((await customer.client.from("transactions").select("id").eq("id", transactionId)).data).toEqual([]);
      const { data } = await customer.client.rpc("get_my_bills");
      expect(data).toHaveLength(1);
      expect(data![0]).toMatchObject({ transaction_id: transactionId, bill_amount: 8_000, status: "requested" });
      expect(data![0]).not.toHaveProperty("platform_fee_2_percent");
      expect((await otherCustomer.client.rpc("get_my_bills")).data).toEqual([]);
      expect((await owner.client.from("transactions").select("id").eq("id", transactionId)).data).toHaveLength(1);
      expect((await rival.client.from("transactions").select("id").eq("id", transactionId)).data).toEqual([]);
    });

    it("keeps table management to the venue that owns the table", async () => {
      expect((await rival.client.rpc("checkout_cash", { p_reservation_id: reservationId, p_bill_amount: 100 })).error).not.toBeNull();
      expect((await customer.client.rpc("checkout_cash", { p_reservation_id: reservationId, p_bill_amount: 100 })).error).not.toBeNull();
      expect((await rival.client.rpc("create_walk_in", { p_table_id: tableId, p_party_size: 2 })).error).not.toBeNull();
      expect((await customer.client.rpc("seat_reservation", { p_reservation_id: reservationId })).error).not.toBeNull();
      expect((await rival.client.rpc("mark_no_show", { p_reservation_id: reservationId })).error).not.toBeNull();
    });
  });

  describe("payment functions", () => {
    it("cannot be called from a browser session", async () => {
      for (const client of [anon(), customer.client, owner.client, superAdmin.client]) {
        const calls = [
          client.rpc("finalize_payment", { p_transaction_id: transactionId }),
          client.rpc("fail_payment", { p_transaction_id: transactionId, p_reason: "x" }),
          client.rpc("mark_payment_processing", { p_transaction_id: transactionId }),
          client.rpc("cancel_payment_request", { p_actor_id: owner.id, p_transaction_id: transactionId }),
          client.rpc("create_payment_request", {
            p_actor_id: owner.id,
            p_reservation_id: reservationId,
            p_bill_amount: 100,
            p_method: "in_app",
          }),
          client.rpc("create_commission_invoice", {
            p_venue_id: venueId,
            p_period_start: "2026-11-01",
            p_period_end: "2026-11-30",
          }),
          client.rpc("settle_commission_invoice", { p_invoice_id: crypto.randomUUID(), p_paid: true }),
        ];
        for (const { error } of await Promise.all(calls)) {
          expect(error?.code).toBe("42501");
        }
      }
      const { data } = await admin.from("transactions").select("status").eq("id", transactionId).single();
      expect(data?.status).toBe("requested");
    });

    it("keeps Stripe customer, billing and webhook tables server-only", async () => {
      for (const table of ["customer_payment_profiles", "venue_payment_settings", "stripe_events"] as const) {
        for (const client of [anon(), customer.client, owner.client]) {
          const { data, error } = await client.from(table).select("*");
          expect(error !== null || data?.length === 0, table).toBe(true);
        }
      }
    });
  });

  describe("platform administration", () => {
    it("is limited to super admins", async () => {
      for (const client of [customer.client, owner.client]) {
        expect((await client.rpc("admin_overview")).error).not.toBeNull();
        expect((await client.rpc("admin_venue_stats")).error).not.toBeNull();
        expect((await client.rpc("admin_set_venue_active", { p_venue_id: venueId, p_is_active: false })).error).not.toBeNull();
        expect((await client.from("platform_settings").select("*")).data).toEqual([]);
        await client.from("platform_settings").update({ processing_fee_bps: 9_999 }).neq("processing_fee_bps", -1);
      }
      const { data: settings } = await admin.from("platform_settings").select("processing_fee_bps").single();
      expect(settings?.processing_fee_bps).not.toBe(9_999);

      expect((await superAdmin.client.rpc("admin_overview")).error).toBeNull();
      const stats = await superAdmin.client.rpc("admin_venue_stats");
      expect(stats.data!.some((row) => row.venue_id === venueId)).toBe(true);
    });

    it("deletes a restaurant, its bookings and its login", async () => {
      const merchant = await createUser("merchant", "Former partner");
      const disposable = await createVenue(merchant.id);
      const table = await createTable(disposable.id, "1", 2);
      const seated = await seatBooking(customer, merchant, table.id, 6, "18:00");
      const bill = await admin.rpc("create_payment_request", {
        p_actor_id: merchant.id,
        p_reservation_id: seated.id,
        p_bill_amount: 4_000,
        p_method: "in_app",
      });
      expect(bill.error).toBeNull();
      const invoice = await admin
        .from("commission_invoices")
        .insert({
          venue_id: disposable.id,
          period_start: "2026-11-01",
          period_end: "2026-11-30",
          amount: 200,
          status: "paid",
        })
        .select("id")
        .single();
      expect(invoice.error).toBeNull();
      const ledger = await admin.from("commission_ledger").insert({
        venue_id: disposable.id,
        invoice_id: invoice.data!.id,
        entry_type: "monthly_billing_collected",
        amount: -200,
        balance_after: 0,
      });
      expect(ledger.error).toBeNull();

      expect((await owner.client.rpc("admin_delete_venue", { p_venue_id: disposable.id })).error?.code).toBe("42501");

      const deleted = await superAdmin.client.rpc("admin_delete_venue", { p_venue_id: disposable.id });
      expect(deleted.error).toBeNull();
      expect((await admin.from("venues").select("id").eq("id", disposable.id)).data).toEqual([]);
      expect((await admin.from("reservations").select("id").eq("id", seated.id)).data).toEqual([]);
      expect((await admin.from("transactions").select("id").eq("reservation_id", seated.id)).data).toEqual([]);
      expect((await admin.from("floor_tables").select("id").eq("venue_id", disposable.id)).data).toEqual([]);
      expect((await admin.from("users").select("id").eq("id", merchant.id)).data).toEqual([]);
      expect((await admin.auth.admin.getUserById(merchant.id)).data.user).toBeNull();
      expect((await admin.from("venues").select("id").eq("id", venueId)).data).toHaveLength(1);
    });

    it("can suspend and reactivate a venue", async () => {
      await superAdmin.client.rpc("admin_set_venue_active", { p_venue_id: rivalVenueId, p_is_active: false });
      expect((await anon().from("venues").select("id").eq("id", rivalVenueId)).data).toEqual([]);
      await superAdmin.client.rpc("admin_set_venue_active", { p_venue_id: rivalVenueId, p_is_active: true });
      expect((await anon().from("venues").select("id").eq("id", rivalVenueId)).data).toHaveLength(1);
    });
  });
});
