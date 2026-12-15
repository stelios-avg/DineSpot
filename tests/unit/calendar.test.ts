import { describe, expect, it } from "vitest";
import { calendarMonth, shiftMonth } from "@/lib/time";

describe("calendarMonth", () => {
  it("starts the week on Monday", () => {
    const { cells, label } = calendarMonth("2026-12-15");
    expect(label).toBe("December 2026");
    expect(cells[0]).toBeNull();
    expect(cells[1]).toBe("2026-12-01");
    expect(cells.filter(Boolean)).toHaveLength(31);
  });
});

describe("shiftMonth", () => {
  it("keeps the day when the next month has it", () => {
    expect(shiftMonth("2026-12-15", 1)).toBe("2027-01-15");
    expect(shiftMonth("2026-03-31", -1)).toBe("2026-02-28");
  });
});
