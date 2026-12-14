import { formatMoney } from "@/lib/money";
import type { MerchantFinancials } from "@/lib/types";

const dayLabel = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });

/** Bars are focusable so the exact figure is reachable by keyboard and touch, not just hover. */
export function DailyRevenueChart({ days }: { days: MerchantFinancials["daily"] }) {
  if (days.length === 0) {
    return <p className="py-10 text-center text-sm text-slate-500">No paid bills in this period.</p>;
  }
  const max = Math.max(...days.map((day) => day.revenue), 1);

  return (
    <div>
      <ul className="flex h-48 items-end gap-1" aria-label="Revenue per day">
        {days.map((day) => {
          const label = `${dayLabel.format(new Date(`${day.day}T12:00:00Z`))}: ${formatMoney(day.revenue)} from ${day.bills} ${day.bills === 1 ? "bill" : "bills"}`;
          return (
            <li key={day.day} className="group relative flex h-full min-w-0 flex-1 items-end">
              <div
                tabIndex={0}
                role="img"
                aria-label={label}
                className="w-full rounded-t-md bg-brand-500 outline-none transition-colors group-hover:bg-brand-700 focus-visible:bg-brand-700"
                style={{ height: `${Math.max(3, (day.revenue / max) * 100)}%` }}
              />
              <span className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-1 hidden -translate-x-1/2 rounded-lg bg-slate-900 px-2 py-1 text-xs whitespace-nowrap text-white group-focus-within:block group-hover:block">
                {label}
              </span>
            </li>
          );
        })}
      </ul>
      <div className="mt-2 flex justify-between text-xs text-slate-500">
        <span>{dayLabel.format(new Date(`${days[0].day}T12:00:00Z`))}</span>
        <span>Peak day {formatMoney(max)}</span>
        <span>{dayLabel.format(new Date(`${days[days.length - 1].day}T12:00:00Z`))}</span>
      </div>
    </div>
  );
}
