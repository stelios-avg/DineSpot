"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { CalendarDays, Clock, MapPin, Minus, Plus, Users } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { useLiveRefresh } from "@/hooks/use-live-refresh";
import { useNow } from "@/hooks/use-now";
import { tableFitsParty } from "@/lib/booking-rules";
import { errorMessage } from "@/lib/errors";
import { fetchFloorFixtures, fetchFloorTables } from "@/lib/queries";
import { addDays, bookingSlots, dateInTz, formatDateLabel, timeInTz, trimSeconds } from "@/lib/time";
import type { FloorFixture, FloorTable, TableAvailability, TableZone, Venue } from "@/lib/types";
import { cn } from "@/lib/cn";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { FormError, FormNotice, Input, Textarea } from "@/components/ui/field";
import { Modal } from "@/components/ui/modal";
import { Segmented } from "@/components/ui/misc";
import { FloorCanvas, StatusLegend } from "@/components/floor/floor-canvas";
import type { TableVisualStatus } from "@/components/floor/table-shape";
import { VenueCover } from "./venue-cover";

type Props = {
  venue: Venue;
  initialTables: FloorTable[];
  initialFixtures: FloorFixture[];
  initialDate: string;
  initialTime: string;
  initialParty: number;
  isSignedIn: boolean;
};

export function VenueBooking({ venue, initialTables, initialFixtures, initialDate, initialTime, initialParty, isSignedIn }: Props) {
  const router = useRouter();
  const now = useNow(60_000);
  const today = dateInTz(now, venue.timezone);

  const [tables, setTables] = useState(initialTables);
  const [fixtures, setFixtures] = useState(initialFixtures);
  const [date, setDate] = useState(initialDate);
  const [time, setTime] = useState(initialTime);
  const [party, setParty] = useState(initialParty);
  const [zone, setZone] = useState<TableZone>(
    initialTables.some((table) => table.zone === "indoor") ? "indoor" : "outdoor",
  );
  const [loadedAvailability, setAvailability] = useState<Record<string, TableAvailability> | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [selected, setSelected] = useState<FloorTable | null>(null);
  const [notes, setNotes] = useState("");
  const [guestName, setGuestName] = useState("");
  const [guestPhone, setGuestPhone] = useState("");
  const [booked, setBooked] = useState<{ table: string; name: string; phone: string } | null>(null);
  const [booking, setBooking] = useState(false);
  const [bookingError, setBookingError] = useState<string | null>(null);

  // Slots still bookable on the chosen day (today's earlier slots have passed).
  const slots = useMemo(() => {
    const all = bookingSlots(trimSeconds(venue.opens_at), trimSeconds(venue.closes_at));
    if (date !== today) return all;
    const current = timeInTz(now, venue.timezone);
    return all.filter((slot) => slot > current || slot < trimSeconds(venue.opens_at));
  }, [venue.opens_at, venue.closes_at, venue.timezone, date, today, now]);
  const activeTime = slots.includes(time) ? time : (slots[0] ?? null);

  const availability = useMemo(() => (activeTime ? loadedAvailability : {}), [activeTime, loadedAvailability]);

  const requestId = useRef(0);
  const loadAvailability = useCallback(async () => {
    if (!activeTime) return;
    const id = ++requestId.current;
    const { data, error } = await createClient().rpc("get_table_availability", {
      p_venue_id: venue.id,
      p_date: date,
      p_time: activeTime,
    });
    if (id !== requestId.current) return;
    if (error) {
      setLoadError("We couldn't load live availability. Check your connection.");
      return;
    }
    setLoadError(null);
    setAvailability(Object.fromEntries(data.map((row) => [row.table_id, row.status as TableAvailability])));
  }, [venue.id, date, activeTime]);

  useLiveRefresh(
    `venue:${venue.id}`,
    async (event) => {
      if (event === "layout_changed") {
        const supabase = createClient();
        const [nextTables, nextFixtures] = await Promise.all([
          fetchFloorTables(supabase, venue.id),
          fetchFloorFixtures(supabase, venue.id),
        ]);
        setTables(nextTables);
        setFixtures(nextFixtures);
      }
      await loadAvailability();
    },
    { initKey: `${date}|${activeTime}` },
  );

  // Keep the URL shareable and intact across the sign-in round trip.
  const query = new URLSearchParams({ date, time: activeTime ?? time, party: String(party) }).toString();
  useEffect(() => {
    window.history.replaceState(null, "", `?${query}`);
  }, [query]);

  const statusFor = useCallback(
    (table: FloorTable): TableVisualStatus => {
      if (!availability) return "neutral";
      const status = availability[table.id] ?? "available";
      if (status === "available" && !tableFitsParty(table.capacity, party)) return "muted";
      return status;
    },
    [availability, party],
  );

  const zones = useMemo(() => {
    const count = (target: TableZone) => ({
      total: tables.filter((table) => table.zone === target).length,
      free: tables.filter((table) => table.zone === target && statusFor(table) === "available").length,
    });
    return { indoor: count("indoor"), outdoor: count("outdoor") };
  }, [tables, statusFor]);
  const freeTotal = zones.indoor.free + zones.outdoor.free;

  // If the table someone is looking at gets taken, the sheet says so instead of failing late.
  const selectedStatus = selected ? statusFor(selected) : null;

  async function confirmBooking() {
    if (!selected || !activeTime) return;
    const name = guestName.trim();
    const phone = guestPhone.trim();
    if (!isSignedIn && name.length < 2) {
      setBookingError("Enter the name for the booking.");
      return;
    }
    if (!isSignedIn && phone.replace(/\D/g, "").length < 8) {
      setBookingError("Enter a phone number for the booking.");
      return;
    }
    setBooking(true);
    setBookingError(null);
    const { data, error } = await createClient().rpc("book_table", {
      p_table_id: selected.id,
      p_date: date,
      p_time: activeTime,
      p_party_size: party,
      p_notes: notes.trim() || undefined,
      p_guest_name: isSignedIn ? undefined : name,
      p_guest_phone: isSignedIn ? undefined : phone,
    });
    if (error) {
      setBooking(false);
      setBookingError(errorMessage(error));
      void loadAvailability();
      return;
    }
    if (isSignedIn) {
      router.push(`/reservations/${data.id}?booked=1`);
      return;
    }
    setBooking(false);
    setBooked({ table: selected.table_number, name, phone });
    setSelected(null);
    void loadAvailability();
  }

  const dateChoices = [today, addDays(today, 1), addDays(today, 2)];

  return (
    <div className="space-y-5">
      <div className="overflow-hidden rounded-3xl bg-white shadow-sm ring-1 ring-slate-200/70">
        <VenueCover category={venue.category} imageUrl={venue.cover_image_url} name={venue.name} className="h-32 sm:h-44" />
        <div className="p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <h1 className="text-2xl font-semibold tracking-tight text-slate-900">{venue.name}</h1>
              <p className="mt-1 flex items-center gap-1.5 text-sm text-slate-500">
                <MapPin className="size-4 shrink-0" />
                {venue.category} · {venue.address}, {venue.city}
              </p>
            </div>
            <Badge tone="slate">
              Open {trimSeconds(venue.opens_at)}–{trimSeconds(venue.closes_at)}
            </Badge>
          </div>
          {venue.description && <p className="mt-3 text-sm text-slate-600">{venue.description}</p>}
        </div>
      </div>

      <Card className="p-4">
        <div className="grid grid-cols-[minmax(0,1fr)] gap-3 md:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)_minmax(0,1fr)]">
          <div className="min-w-0">
            <p className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold tracking-wide text-slate-500 uppercase">
              <CalendarDays className="size-3.5" /> Date
            </p>
            <div className="-m-0.5 flex gap-1.5 overflow-x-auto p-0.5 sm:gap-2">
              {dateChoices.map((choice) => (
                <button
                  key={choice}
                  type="button"
                  aria-pressed={date === choice}
                  onClick={() => setDate(choice)}
                  className={cn(
                    "h-11 flex-1 shrink-0 rounded-xl px-2.5 text-sm font-medium whitespace-nowrap ring-1 ring-inset transition-colors",
                    date === choice
                      ? "bg-slate-900 text-white ring-slate-900"
                      : "bg-white text-slate-700 ring-slate-200 hover:bg-slate-50",
                  )}
                >
                  {formatDateLabel(choice, today)}
                </button>
              ))}
              <label
                className={cn(
                  "relative flex h-11 shrink-0 items-center gap-1.5 rounded-xl px-3 text-sm font-medium whitespace-nowrap ring-1 ring-inset focus-within:ring-2 focus-within:ring-brand-600",
                  dateChoices.includes(date)
                    ? "bg-white text-slate-700 ring-slate-200 hover:bg-slate-50"
                    : "bg-slate-900 text-white ring-slate-900",
                )}
              >
                <CalendarDays className="size-4" />
                {dateChoices.includes(date) ? (
                  <span className="max-[420px]:sr-only">Other</span>
                ) : (
                  formatDateLabel(date, today)
                )}
                {/* The native picker, stretched invisibly over the whole button. */}
                <input
                  type="date"
                  aria-label="Another date"
                  value={date}
                  min={today}
                  max={addDays(today, 90)}
                  onChange={(event) => event.target.value && setDate(event.target.value)}
                  onClick={(event) => {
                    try {
                      event.currentTarget.showPicker();
                    } catch {
                      // Older browsers open the picker on focus instead.
                    }
                  }}
                  className="absolute inset-0 size-full cursor-pointer opacity-0"
                />
              </label>
            </div>
          </div>

          <div>
            <label
              htmlFor="booking-time"
              className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold tracking-wide text-slate-500 uppercase"
            >
              <Clock className="size-3.5" /> Time
            </label>
            <select
              id="booking-time"
              value={activeTime ?? ""}
              disabled={slots.length === 0}
              onChange={(event) => setTime(event.target.value)}
              className="h-11 w-full rounded-xl bg-white px-3 text-sm font-medium ring-1 ring-slate-200 ring-inset focus:ring-2 focus:ring-brand-600 disabled:bg-slate-50"
            >
              {slots.length === 0 && <option value="">No more slots today</option>}
              {slots.map((slot) => (
                <option key={slot} value={slot}>
                  {slot}
                </option>
              ))}
            </select>
          </div>

          <div>
            <p className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold tracking-wide text-slate-500 uppercase">
              <Users className="size-3.5" /> Guests
            </p>
            <div className="flex h-11 items-center justify-between rounded-xl bg-white px-2 ring-1 ring-slate-200 ring-inset">
              <button
                type="button"
                aria-label="Fewer guests"
                disabled={party <= 1}
                onClick={() => setParty((value) => value - 1)}
                className="flex size-9 items-center justify-center rounded-lg bg-slate-100 hover:bg-slate-200 disabled:opacity-40"
              >
                <Minus className="size-4" />
              </button>
              <span className="text-sm font-semibold tabular-nums" aria-live="polite">
                {party} {party === 1 ? "guest" : "guests"}
              </span>
              <button
                type="button"
                aria-label="More guests"
                disabled={party >= 20}
                onClick={() => setParty((value) => value + 1)}
                className="flex size-9 items-center justify-center rounded-lg bg-slate-100 hover:bg-slate-200 disabled:opacity-40"
              >
                <Plus className="size-4" />
              </button>
            </div>
          </div>
        </div>
      </Card>

      <Card className="p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <Segmented<TableZone>
            label="Area"
            value={zone}
            onChange={setZone}
            options={[
              { value: "indoor", label: `Indoor · ${zones.indoor.free} free` },
              { value: "outdoor", label: `Outdoor · ${zones.outdoor.free} free` },
            ]}
          />
          <span className="flex items-center gap-2 text-xs font-medium text-slate-500">
            <span className="relative flex size-2">
              <span className="absolute inline-flex size-full animate-ping rounded-full bg-emerald-400 opacity-75" />
              <span className="relative inline-flex size-2 rounded-full bg-emerald-500" />
            </span>
            Live availability
          </span>
        </div>

        {booked && (
          <div className="mb-3">
            <FormNotice tone="success">
              Table {booked.table} is booked for {booked.name} · {booked.phone}. The restaurant has the booking.
            </FormNotice>
          </div>
        )}

        {loadError && (
          <div className="mb-3">
            <FormError message={loadError} />
          </div>
        )}

        <FloorCanvas
          tables={tables}
          fixtures={fixtures}
          zone={zone}
          fit
          statusFor={statusFor}
          isDisabled={(table) => statusFor(table) !== "available"}
          describe={(table) => {
            const status = statusFor(table);
            if (status === "muted") {
              return table.capacity < party ? `too small for ${party} guests` : "for larger parties";
            }
            return status === "neutral" ? "loading" : status;
          }}
          selectedId={selected?.id}
          onSelect={(table) => {
            setBookingError(null);
            setSelected(table);
          }}
          className="max-h-[70dvh]"
        />

        <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
          <StatusLegend statuses={["available", "reserved", "occupied", "muted"]} />
          <p className="text-sm text-slate-600" aria-live="polite">
            {!activeTime
              ? "No more bookable times today — pick another date."
              : availability === null
                ? "Checking tables…"
                : freeTotal > 0
                  ? `Tap a green table to book it · ${freeTotal} free for ${party}`
                  : "Nothing free at this time. Try another time."}
          </p>
        </div>
      </Card>

      <Modal
        open={selected !== null}
        onClose={() => !booking && setSelected(null)}
        title={selected ? `Table ${selected.table_number}` : ""}
        description={
          selected ? `${selected.zone === "indoor" ? "Indoor" : "Outdoor"} · seats up to ${selected.capacity}` : undefined
        }
      >
        {selected && activeTime && (
          <div className="space-y-4">
            <dl className="grid grid-cols-3 gap-2 text-center">
              {[
                { label: "Date", value: formatDateLabel(date, today) },
                { label: "Time", value: activeTime },
                { label: "Guests", value: String(party) },
              ].map((item) => (
                <div key={item.label} className="rounded-xl bg-slate-50 px-2 py-3">
                  <dt className="text-xs text-slate-500">{item.label}</dt>
                  <dd className="mt-0.5 text-sm font-semibold text-slate-900">{item.value}</dd>
                </div>
              ))}
            </dl>

            <p className="rounded-xl bg-emerald-50 px-3.5 py-2.5 text-sm text-emerald-800 ring-1 ring-emerald-200 ring-inset">
              Free to book — no deposit. {isSignedIn ? "When you're done, the bill arrives here in the app." : "A name and phone number are enough. An account is optional if you want the bill on your phone later."}
            </p>

            {selectedStatus !== "available" ? (
              <FormError
                message={
                  selectedStatus === "muted"
                    ? party <= 2
                      ? "Parties of 1 or 2 can only book a table for up to 2 guests."
                      : `This table is too small for ${party} guests.`
                    : "This table has just been taken. Close this and pick another one."
                }
              />
            ) : (
              <>
                {!isSignedIn && (
                  <>
                    <Input
                      placeholder="Your name"
                      aria-label="Your name"
                      value={guestName}
                      onChange={(event) => setGuestName(event.target.value)}
                      autoComplete="name"
                    />
                    <Input
                      placeholder="Phone number"
                      aria-label="Phone number"
                      value={guestPhone}
                      onChange={(event) => setGuestPhone(event.target.value)}
                      autoComplete="tel"
                      inputMode="tel"
                    />
                  </>
                )}
                <Textarea
                  rows={2}
                  maxLength={300}
                  placeholder="Allergies, high chair, special occasion… (optional)"
                  value={notes}
                  onChange={(event) => setNotes(event.target.value)}
                  aria-label="Note for the venue"
                />
                <FormError message={bookingError} />
                <Button block size="lg" loading={booking} onClick={confirmBooking}>
                  Confirm booking
                </Button>
              </>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}
