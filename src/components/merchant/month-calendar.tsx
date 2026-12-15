import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { calendarMonth, shiftMonth } from "@/lib/time";
import { buttonClass } from "@/components/ui/button";
import { cn } from "@/lib/cn";

const WEEKDAYS = ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"];

export function MonthCalendar({
  selected,
  today,
  counts,
}: {
  selected: string;
  today: string;
  counts: Record<string, number>;
}) {
  const { label, cells } = calendarMonth(selected);

  return (
    <div className="mb-5 rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200/80">
      <div className="mb-3 flex items-center justify-between gap-2">
        <Link
          href={`/merchant/reservations?date=${shiftMonth(selected, -1)}`}
          className={buttonClass({ variant: "secondary", size: "sm" })}
          aria-label="Previous month"
        >
          <ChevronLeft className="size-4" />
        </Link>
        <p className="text-base font-semibold text-slate-900">{label}</p>
        <Link
          href={`/merchant/reservations?date=${shiftMonth(selected, 1)}`}
          className={buttonClass({ variant: "secondary", size: "sm" })}
          aria-label="Next month"
        >
          <ChevronRight className="size-4" />
        </Link>
      </div>
      <div className="grid grid-cols-7 gap-1 text-center text-xs font-medium text-slate-400">
        {WEEKDAYS.map((day) => (
          <div key={day} className="py-1">
            {day}
          </div>
        ))}
      </div>
      <div className="grid grid-cols-7 gap-1">
        {cells.map((day, index) => {
          if (!day) return <div key={`empty-${index}`} />;
          const count = counts[day] ?? 0;
          const isSelected = day === selected;
          const isToday = day === today;
          return (
            <Link
              key={day}
              href={`/merchant/reservations?date=${day}`}
              aria-current={isSelected ? "date" : undefined}
              aria-label={count > 0 ? `${day}, ${count} bookings` : day}
              className={cn(
                "flex h-11 flex-col items-center justify-center rounded-xl text-sm font-semibold tabular-nums",
                isSelected
                  ? "bg-brand-600 text-white"
                  : "text-slate-800 hover:bg-slate-100",
                !isSelected && isToday && "ring-1 ring-brand-600 ring-inset",
              )}
            >
              {Number(day.slice(8))}
              <span
                className={cn(
                  "mt-0.5 h-1.5 w-1.5 rounded-full",
                  count === 0 ? "bg-transparent" : isSelected ? "bg-white" : "bg-brand-600",
                )}
              />
            </Link>
          );
        })}
      </div>
    </div>
  );
}
