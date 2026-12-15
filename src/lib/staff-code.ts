/** Restaurant codes are 8 characters from an alphabet without 0, 1, O or I, shown as XXXX-XXXX. */
export function normalizeStaffCode(input: string): string | null {
  const compact = input
    .trim()
    .toUpperCase()
    .replace(/0/g, "O")
    .replace(/1/g, "I")
    .replace(/[^A-Z2-9]/g, "");
  if (!/^[A-Z2-9]{8}$/.test(compact)) return null;
  return `${compact.slice(0, 4)}-${compact.slice(4)}`;
}
