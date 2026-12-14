import { describe, expect, it } from "vitest";
import { formatMoney, parseMoneyInput } from "@/lib/money";

describe("parseMoneyInput", () => {
  it.each([
    ["100", 10_000],
    ["100.5", 10_050],
    ["100,50", 10_050],
    ["€ 86.40", 8_640],
    ["1.234,56", 123_456],
    ["1,234.56", 123_456],
    ["0.5", 50],
    ["19.99", 1_999],
  ])("parses %s", (input, cents) => {
    expect(parseMoneyInput(input)).toBe(cents);
  });

  it.each(["", "abc", "-5", "0", "0.00", "12.345", "1e3", "12.", "."])("rejects %j", (input) => {
    expect(parseMoneyInput(input)).toBeNull();
  });
});

describe("formatMoney", () => {
  it("formats cents as euro", () => {
    expect(formatMoney(123_456)).toBe("€1,234.56");
    expect(formatMoney(5)).toBe("€0.05");
    expect(formatMoney(null)).toBe("€0.00");
  });
});
