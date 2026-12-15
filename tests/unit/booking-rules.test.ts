import { describe, expect, it } from "vitest";
import { tableFitsParty } from "@/lib/booking-rules";

describe("tableFitsParty", () => {
  it("keeps a party of 1 or 2 on tables that seat at most 2", () => {
    expect(tableFitsParty(1, 1)).toBe(true);
    expect(tableFitsParty(2, 1)).toBe(true);
    expect(tableFitsParty(2, 2)).toBe(true);
    expect(tableFitsParty(4, 1)).toBe(false);
    expect(tableFitsParty(4, 2)).toBe(false);
    expect(tableFitsParty(8, 2)).toBe(false);
  });

  it("lets a larger party take a table that fits", () => {
    expect(tableFitsParty(4, 3)).toBe(true);
    expect(tableFitsParty(4, 4)).toBe(true);
    expect(tableFitsParty(2, 3)).toBe(false);
    expect(tableFitsParty(6, 8)).toBe(false);
  });
});
