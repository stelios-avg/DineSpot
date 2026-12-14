"use client";

import { useTransition } from "react";
import { usePathname, useRouter } from "next/navigation";
import { CalendarDays, Clock, MapPin, Minus, Plus, Search, Users } from "lucide-react";
import { cn } from "@/lib/cn";
import { CITIES, VENUE_CATEGORIES } from "@/lib/types";
import { addDays, formatDateLabel } from "@/lib/time";

export type SearchState = {
  date: string;
  time: string;
  party: number;
  city: string;
  category: string;
  q: string;
};

const TIMES = Array.from({ length: 32 }, (_, i) => {
  const minutes = 8 * 60 + i * 30;
  return `${String(Math.floor(minutes / 60) % 24).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
});

const fieldClass =
  "flex h-12 items-center gap-2 rounded-xl bg-white px-3 text-sm text-slate-900 shadow-sm ring-1 ring-inset ring-slate-200 focus-within:ring-2 focus-within:ring-brand-600";

export function SearchFilters({ state, today }: { state: SearchState; today: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const [pending, startTransition] = useTransition();

  function update(patch: Partial<SearchState>) {
    const next = { ...state, ...patch };
    const params = new URLSearchParams();
    params.set("date", next.date);
    params.set("time", next.time);
    params.set("party", String(next.party));
    if (next.city) params.set("city", next.city);
    if (next.category) params.set("category", next.category);
    if (next.q) params.set("q", next.q);
    startTransition(() => router.replace(`${pathname}?${params.toString()}`, { scroll: false }));
  }

  return (
    <div className={cn("space-y-3 transition-opacity", pending && "opacity-70")} aria-busy={pending}>
      <div className="grid grid-cols-2 gap-2 lg:grid-cols-[1.4fr_1fr_1fr_1fr_1fr]">
        <form
          role="search"
          className={cn(fieldClass, "col-span-2 pr-1.5 lg:col-span-1")}
          onSubmit={(event) => {
            event.preventDefault();
            update({ q: String(new FormData(event.currentTarget).get("q") ?? "").trim() });
          }}
        >
          <Search className="size-4 shrink-0 text-slate-400" />
          <input
            type="search"
            name="q"
            key={state.q}
            defaultValue={state.q}
            aria-label="Search venues"
            enterKeyHint="search"
            placeholder="Restaurant or cuisine"
            className="w-full min-w-0 bg-transparent outline-none placeholder:text-slate-400"
            onBlur={(event) => {
              if (event.currentTarget.value.trim() !== state.q) update({ q: event.currentTarget.value.trim() });
            }}
          />
          <button
            type="submit"
            className="h-9 shrink-0 rounded-lg bg-slate-900 px-3 text-sm font-semibold text-white hover:bg-slate-700"
          >
            Search
          </button>
        </form>

        <label className={fieldClass}>
          <MapPin className="size-4 shrink-0 text-slate-400" />
          <span className="sr-only">Location</span>
          <select
            value={state.city}
            onChange={(event) => update({ city: event.target.value })}
            className="w-full bg-transparent outline-none"
          >
            <option value="">All Cyprus</option>
            {CITIES.map((city) => (
              <option key={city} value={city}>
                {city}
              </option>
            ))}
          </select>
        </label>

        <label className={fieldClass}>
          <CalendarDays className="size-4 shrink-0 text-slate-400" />
          <span className="sr-only">Date</span>
          <input
            type="date"
            value={state.date}
            min={today}
            max={addDays(today, 90)}
            onChange={(event) => event.target.value && update({ date: event.target.value })}
            className="w-full bg-transparent outline-none"
            aria-label={`Date, ${formatDateLabel(state.date, today)}`}
          />
        </label>

        <label className={fieldClass}>
          <Clock className="size-4 shrink-0 text-slate-400" />
          <span className="sr-only">Time</span>
          <select
            value={state.time}
            onChange={(event) => update({ time: event.target.value })}
            className="w-full bg-transparent outline-none"
          >
            {(TIMES.includes(state.time) ? TIMES : [state.time, ...TIMES]).map((time) => (
              <option key={time} value={time}>
                {time}
              </option>
            ))}
          </select>
        </label>

        <div className={cn(fieldClass, "justify-between")}>
          <span className="flex items-center gap-2">
            <Users className="size-4 shrink-0 text-slate-400" />
            <span aria-live="polite" className="whitespace-nowrap">
              {state.party}
              <span className="max-sm:sr-only"> {state.party === 1 ? "guest" : "guests"}</span>
            </span>
          </span>
          <span className="flex items-center gap-1">
            <button
              type="button"
              aria-label="Fewer guests"
              disabled={state.party <= 1}
              onClick={() => update({ party: state.party - 1 })}
              className="flex size-9 items-center justify-center rounded-lg bg-slate-100 text-slate-700 hover:bg-slate-200 disabled:opacity-40"
            >
              <Minus className="size-4" />
            </button>
            <button
              type="button"
              aria-label="More guests"
              disabled={state.party >= 20}
              onClick={() => update({ party: state.party + 1 })}
              className="flex size-9 items-center justify-center rounded-lg bg-slate-100 text-slate-700 hover:bg-slate-200 disabled:opacity-40"
            >
              <Plus className="size-4" />
            </button>
          </span>
        </div>
      </div>

      <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none]" role="group" aria-label="Category">
        {["", ...VENUE_CATEGORIES].map((category) => (
          <button
            key={category || "all"}
            type="button"
            aria-pressed={state.category === category}
            onClick={() => update({ category })}
            className={cn(
              "shrink-0 rounded-full px-3.5 py-1.5 text-sm font-medium ring-1 ring-inset transition-colors",
              state.category === category
                ? "bg-slate-900 text-white ring-slate-900"
                : "bg-white text-slate-600 ring-slate-200 hover:bg-slate-50",
            )}
          >
            {category || "All"}
          </button>
        ))}
      </div>
    </div>
  );
}
