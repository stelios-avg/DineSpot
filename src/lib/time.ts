export const DEFAULT_TIMEZONE = "Europe/Nicosia";

function parts(date: Date, timeZone: string) {
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  const map: Record<string, string> = {};
  for (const part of formatter.formatToParts(date)) map[part.type] = part.value;
  return map;
}

/** YYYY-MM-DD in the given time zone. */
export function dateInTz(date: Date, timeZone: string): string {
  const p = parts(date, timeZone);
  return `${p.year}-${p.month}-${p.day}`;
}

/** HH:MM (24h) in the given time zone. */
export function timeInTz(date: Date | string, timeZone: string): string {
  const p = parts(typeof date === "string" ? new Date(date) : date, timeZone);
  return `${p.hour}:${p.minute}`;
}

export function addDays(isoDate: string, days: number): string {
  const date = new Date(`${isoDate}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

/** Monday-first month grid. Empty cells pad the first and last week. */
export function calendarMonth(isoDate: string): { label: string; cells: (string | null)[] } {
  const [year, month] = isoDate.split("-").map(Number);
  const first = new Date(Date.UTC(year, month - 1, 1));
  const lead = (first.getUTCDay() + 6) % 7;
  const count = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const cells: (string | null)[] = Array.from({ length: lead }, () => null);
  for (let day = 1; day <= count; day += 1) {
    cells.push(`${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`);
  }
  while (cells.length % 7 !== 0) cells.push(null);
  const label = new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric", timeZone: "UTC" }).format(first);
  return { label, cells };
}

/** The same day in another month, clamped when that month is shorter. */
export function shiftMonth(isoDate: string, delta: number): string {
  const [year, month, day] = isoDate.split("-").map(Number);
  const target = new Date(Date.UTC(year, month - 1 + delta, 1));
  const days = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  const y = target.getUTCFullYear();
  const m = String(target.getUTCMonth() + 1).padStart(2, "0");
  const d = String(Math.min(day, days)).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function formatDateLabel(isoDate: string, todayIso?: string): string {
  if (todayIso) {
    if (isoDate === todayIso) return "Today";
    if (isoDate === addDays(todayIso, 1)) return "Tomorrow";
  }
  return new Intl.DateTimeFormat("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  }).format(new Date(`${isoDate}T12:00:00Z`));
}

export function formatDateTime(iso: string, timeZone: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    timeZone,
  }).format(new Date(iso));
}

export function formatShortDate(iso: string, timeZone: string): string {
  return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone }).format(
    new Date(iso),
  );
}

/** "12:00:00" -> "12:00" */
export function trimSeconds(time: string): string {
  return time.slice(0, 5);
}

function toMinutes(time: string): number {
  const [h, m] = time.split(":").map(Number);
  return h * 60 + m;
}

function fromMinutes(total: number): string {
  const minutes = ((total % 1440) + 1440) % 1440;
  return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
}

/** Bookable half-hour slots: opening time up to 30 minutes before closing. */
export function bookingSlots(opensAt: string, closesAt: string): string[] {
  const open = toMinutes(opensAt);
  let close = toMinutes(closesAt);
  if (close <= open) close += 1440;
  const slots: string[] = [];
  for (let t = open; t <= close - 30; t += 30) slots.push(fromMinutes(t));
  return slots;
}

/**
 * A sensible first search: the next half-hour slot at least 30 minutes away, or tomorrow
 * evening when today's service is nearly over.
 */
export function defaultSearchSlot(now: Date, timeZone: string = DEFAULT_TIMEZONE): { date: string; time: string } {
  const today = dateInTz(now, timeZone);
  const minutes = toMinutes(timeInTz(now, timeZone)) + 30;
  const next = Math.ceil(minutes / 30) * 30;
  if (next > toMinutes("22:00")) return { date: addDays(today, 1), time: "19:00" };
  if (next < toMinutes("12:00")) return { date: today, time: "13:00" };
  return { date: today, time: fromMinutes(next) };
}

export function isValidIsoDate(value: unknown): value is string {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value));
}

export function isValidTime(value: unknown): value is string {
  return typeof value === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
}

/** The UTC instant of a wall-clock date and time in the given time zone. */
export function zonedTimeToUtc(isoDate: string, time: string, timeZone: string): Date {
  const wallClock = Date.parse(`${isoDate}T${time}:00Z`);
  let guess = wallClock;
  // Two passes settle the offset even across a daylight-saving change.
  for (let i = 0; i < 2; i += 1) {
    const shown = Date.parse(`${dateInTz(new Date(guess), timeZone)}T${timeInTz(new Date(guess), timeZone)}:00Z`);
    guess += wallClock - shown;
  }
  return new Date(guess);
}

/** [start, end) of a calendar day in the given time zone, as ISO strings. */
export function zonedDayRange(isoDate: string, timeZone: string): { from: string; to: string } {
  return {
    from: zonedTimeToUtc(isoDate, "00:00", timeZone).toISOString(),
    to: zonedTimeToUtc(addDays(isoDate, 1), "00:00", timeZone).toISOString(),
  };
}
