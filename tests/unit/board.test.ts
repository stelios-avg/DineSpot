import { describe, expect, it } from "vitest";
import { guestLabel, isLate, tableStates } from "@/lib/board";
import type { BoardReservation } from "@/lib/queries";
import type { FloorTable, Transaction } from "@/lib/types";

const now = new Date("2026-12-14T18:00:00Z");
const at = (minutes: number) => new Date(now.getTime() + minutes * 60_000).toISOString();

const table = (id: string): FloorTable => ({
  id,
  venue_id: "venue",
  table_number: id,
  capacity: 4,
  pos_x: 100,
  pos_y: 100,
  width: 90,
  height: 90,
  rotation: 0,
  shape: "square",
  zone: "indoor",
  is_active: true,
  created_at: at(-10_000),
});

function reservation(id: string, tableId: string, startIn: number, overrides: Partial<BoardReservation> = {}): BoardReservation {
  return {
    id,
    venue_id: "venue",
    table_id: tableId,
    customer_id: "customer",
    guest_name: null,
    reservation_time: at(startIn),
    end_time: at(startIn + 120),
    party_size: 2,
    status: "confirmed",
    is_walk_in: false,
    customer_verified_visit: null,
    feedback_rating: null,
    feedback_comment: null,
    customer_responded_at: null,
    notes: null,
    seated_at: null,
    completed_at: null,
    created_at: at(-1_000),
    customer: { name: "Maria Georgiou", phone: null, no_show_count: 0 },
    ...overrides,
    guest_phone: overrides.guest_phone ?? null,
  };
}

function transaction(reservationId: string, status: Transaction["status"], createdIn: number): Transaction {
  return {
    id: `${reservationId}-${status}`,
    reservation_id: reservationId,
    venue_id: "venue",
    bill_amount: 5_000,
    platform_fee_2_percent: 100,
    netted_cash_fee: 0,
    processing_fee_passthrough: 0,
    payment_method: "in_app",
    pay_token: null,
    stripe_payment_intent_id: null,
    status,
    terminal_reader_id: null,
    failure_reason: status === "failed" ? "Card declined" : null,
    created_at: at(createdIn),
    updated_at: at(createdIn),
    paid_at: null,
  };
}

describe("tableStates", () => {
  it("shows a table with no bookings as available", () => {
    expect(tableStates([table("1")], [], [], now).get("1")).toEqual({ status: "available", next: null });
  });

  it("turns a table yellow within an hour of its booking and keeps it free before that", () => {
    const tables = [table("1"), table("2")];
    const states = tableStates(tables, [reservation("soon", "1", 45), reservation("later", "2", 150)], [], now);
    expect(states.get("1")).toMatchObject({ status: "reserved", late: false });
    expect(states.get("2")).toMatchObject({ status: "available", next: { id: "later" } });
  });

  it("flags a confirmed party that is more than 15 minutes overdue", () => {
    const late = reservation("late", "1", -20);
    expect(isLate(late, now)).toBe(true);
    expect(isLate(reservation("on-time", "1", -10), now)).toBe(false);
    expect(tableStates([table("1")], [late], [], now).get("1")).toMatchObject({ status: "reserved", late: true });
  });

  it("shows seated tables as occupied with their open bill and next booking", () => {
    const seated = reservation("seated", "1", -60, { status: "seated" });
    const states = tableStates(
      [table("1")],
      [seated, reservation("next", "1", 90)],
      [transaction("seated", "failed", -10), transaction("seated", "requested", -2)],
      now,
    );
    expect(states.get("1")).toMatchObject({
      status: "occupied",
      reservation: { id: "seated" },
      bill: { status: "requested" },
      lastFailure: null,
      next: { id: "next" },
    });
  });

  it("surfaces the last failed card attempt when no bill is open", () => {
    const seated = reservation("seated", "1", -60, { status: "seated" });
    const state = tableStates([table("1")], [seated], [transaction("seated", "failed", -3)], now).get("1");
    expect(state).toMatchObject({ status: "occupied", bill: null, lastFailure: { failure_reason: "Card declined" } });
  });

  it("ignores finished, cancelled and expired bookings", () => {
    const states = tableStates(
      [table("1")],
      [
        reservation("done", "1", -200, { status: "completed" }),
        reservation("cancelled", "1", 30, { status: "cancelled" }),
        reservation("expired", "1", -180),
      ],
      [],
      now,
    );
    expect(states.get("1")).toEqual({ status: "available", next: null });
  });
});

describe("guestLabel", () => {
  it("names app guests and walk-ins", () => {
    expect(guestLabel(reservation("a", "1", 0))).toBe("Maria Georgiou");
    expect(guestLabel(reservation("b", "1", 0, { is_walk_in: true, customer: null, guest_name: "Nikos" }))).toBe("Nikos");
    expect(guestLabel(reservation("c", "1", 0, { is_walk_in: true, customer: null }))).toBe("Walk-in");
  });
});
