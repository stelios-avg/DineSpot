/** A party of 1 or 2 can only take a table that seats at most 2. Larger parties need a table big enough for them. */
export function tableFitsParty(capacity: number, party: number): boolean {
  if (party < 1 || capacity < party) return false;
  if (party <= 2 && capacity > 2) return false;
  return true;
}
