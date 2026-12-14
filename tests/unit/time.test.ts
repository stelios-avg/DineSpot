import { describe, expect, it } from "vitest";
import {
  addDays,
  bookingSlots,
  dateInTz,
  defaultSearchSlot,
  isValidIsoDate,
  isValidTime,
  timeInTz,
  zonedDayRange,
  zonedTimeToUtc,
} from "@/lib/time";

const TZ = "Europe/Nicosia";

describe("time zone helpers", () => {
  it("reads the venue's wall clock from an instant", () => {
    const instant = new Date("2026-12-14T22:30:00Z"); // UTC+2 in winter
    expect(dateInTz(instant, TZ)).toBe("2026-12-15");
    expect(timeInTz(instant, TZ)).toBe("00:30");
  });

  it("converts a venue wall-clock time to UTC in winter and summer", () => {
    expect(zonedTimeToUtc("2026-12-14", "19:00", TZ).toISOString()).toBe("2026-12-14T17:00:00.000Z");
    expect(zonedTimeToUtc("2026-07-01", "19:00", TZ).toISOString()).toBe("2026-07-01T16:00:00.000Z");
  });

  it("covers a 25-hour day when clocks go back", () => {
    const { from, to } = zonedDayRange("2026-10-25", TZ);
    expect((Date.parse(to) - Date.parse(from)) / 3_600_000).toBe(25);
  });

  it("adds days across month and year ends", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
  });
});

describe("bookingSlots", () => {
  it("offers half-hour slots up to 30 minutes before closing", () => {
    const slots = bookingSlots("12:00", "23:00");
    expect(slots[0]).toBe("12:00");
    expect(slots.at(-1)).toBe("22:30");
    expect(slots).toHaveLength(22);
  });

  it("handles venues that close after midnight", () => {
    const slots = bookingSlots("18:00", "02:00");
    expect(slots).toContain("23:30");
    expect(slots).toContain("00:30");
    expect(slots.at(-1)).toBe("01:30");
  });
});

describe("defaultSearchSlot", () => {
  it("suggests the next half hour at least 30 minutes away", () => {
    expect(defaultSearchSlot(new Date("2026-12-14T16:10:00Z"), TZ)).toEqual({ date: "2026-12-14", time: "19:00" });
  });

  it("suggests lunch in the morning and tomorrow evening late at night", () => {
    expect(defaultSearchSlot(new Date("2026-12-14T06:00:00Z"), TZ)).toEqual({ date: "2026-12-14", time: "13:00" });
    expect(defaultSearchSlot(new Date("2026-12-14T20:45:00Z"), TZ)).toEqual({ date: "2026-12-15", time: "19:00" });
  });
});

describe("validators", () => {
  it("accepts only well-formed dates and times", () => {
    expect(isValidIsoDate("2026-12-14")).toBe(true);
    expect(isValidIsoDate("14/12/2026")).toBe(false);
    expect(isValidIsoDate("2026-13-40")).toBe(false);
    expect(isValidTime("19:30")).toBe(true);
    expect(isValidTime("24:00")).toBe(false);
    expect(isValidTime("7:30")).toBe(false);
  });
});
