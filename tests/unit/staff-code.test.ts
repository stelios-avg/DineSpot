import { describe, expect, it } from "vitest";
import { normalizeStaffCode } from "@/lib/staff-code";

describe("normalizeStaffCode", () => {
  it("accepts the code with or without a hyphen", () => {
    expect(normalizeStaffCode("k7npqwm9")).toBe("K7NP-QWM9");
    expect(normalizeStaffCode("k7np-qwm9")).toBe("K7NP-QWM9");
  });

  it("rejects a code that is not exactly eight characters", () => {
    expect(normalizeStaffCode("K7NP")).toBeNull();
    expect(normalizeStaffCode("K7NP-QWM9X")).toBeNull();
    expect(normalizeStaffCode("")).toBeNull();
  });
});
