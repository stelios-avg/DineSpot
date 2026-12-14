/** All amounts in the app are integer euro cents. */

const euro = new Intl.NumberFormat("en-IE", { style: "currency", currency: "EUR" });

export function formatMoney(cents: number | null | undefined): string {
  return euro.format((cents ?? 0) / 100);
}

/**
 * Parses what staff type into the bill field ("100", "100.5", "100,50", "€ 1.234,56").
 * Returns integer cents, or null when the input is not a positive amount.
 */
export function parseMoneyInput(input: string): number | null {
  let value = input.replace(/[€\s]/g, "");
  if (!value) return null;

  const lastComma = value.lastIndexOf(",");
  const lastDot = value.lastIndexOf(".");
  if (lastComma > -1 && lastDot > -1) {
    // Both separators present: the last one is the decimal separator.
    const decimal = lastComma > lastDot ? "," : ".";
    const thousands = decimal === "," ? "." : ",";
    value = value.split(thousands).join("").replace(decimal, ".");
  } else if (lastComma > -1) {
    value = value.replace(",", ".");
  }

  if (!/^\d+(\.\d{1,2})?$/.test(value)) return null;
  const cents = Math.round(Number(value) * 100);
  return cents > 0 ? cents : null;
}
