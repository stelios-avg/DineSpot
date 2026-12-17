"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { AlertTriangle, CheckCircle2, Clock, Users } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { useLiveRefresh } from "@/hooks/use-live-refresh";
import { useNow } from "@/hooks/use-now";
import { boardWindow, guestLabel, isLate, tableStates, type TableState } from "@/lib/board";
import { cn } from "@/lib/cn";
import { formatMoney } from "@/lib/money";
import {
  fetchBoardReservations,
  fetchFloorFixtures,
  fetchFloorTables,
  fetchTransactionsForReservations,
  type BoardReservation,
} from "@/lib/queries";
import { dateInTz, formatDateLabel, timeInTz } from "@/lib/time";
import type { FloorFixture, FloorTable, TableZone, TerminalReader, Transaction, Venue, VenueAccount } from "@/lib/types";
import { Badge } from "@/components/ui/badge";
import { Card, CardHeader } from "@/components/ui/card";
import { Segmented } from "@/components/ui/misc";
import { FloorCanvas, StatusLegend } from "@/components/floor/floor-canvas";
import { TableSheet } from "./table-sheet";

type Props = {
  venue: Venue;
  initialTables: FloorTable[];
  initialFixtures: FloorFixture[];
  initialReservations: BoardReservation[];
  initialTransactions: Transaction[];
  initialAccount: VenueAccount;
  readers: TerminalReader[];
  paymentsMode: "stripe" | "simulated" | "disabled";
};

export function LiveBoard({
  venue,
  initialTables,
  initialFixtures,
  initialReservations,
  initialTransactions,
  initialAccount,
  readers,
  paymentsMode,
}: Props) {
  const now = useNow(20_000);
  const [tables, setTables] = useState(initialTables);
  const [fixtures, setFixtures] = useState(initialFixtures);
  const [reservations, setReservations] = useState(initialReservations);
  const [transactions, setTransactions] = useState(initialTransactions);
  const [account, setAccount] = useState(initialAccount);
  const [zone, setZone] = useState<TableZone>(
    initialTables.some((table) => table.zone === "indoor") ? "indoor" : "outdoor",
  );
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  // Bills that were out for payment at the last refresh, to announce the ones that got paid.
  const openBills = useRef(new Map<string, { tableId: string; tableNumber: string }>());

  const refresh = useCallback(async () => {
    const supabase = createClient();
    const { from, to } = boardWindow(new Date());
    const nextReservations = await fetchBoardReservations(supabase, venue.id, from, to);
    const [nextTransactions, nextAccount] = await Promise.all([
      fetchTransactionsForReservations(
        supabase,
        venue.id,
        nextReservations.map((reservation) => reservation.id),
      ),
      supabase.rpc("get_venue_account", { p_venue_id: venue.id }),
    ]);

    for (const transaction of nextTransactions) {
      const settled = transaction.status === "paid" ? openBills.current.get(transaction.id) : undefined;
      if (settled) {
        setToast(`${formatMoney(transaction.bill_amount)} paid · table ${settled.tableNumber} is free`);
        // The checkout is finished; leaving the sheet open would offer to seat a walk-in.
        setSelectedId((current) => (current === settled.tableId ? null : current));
      }
    }
    setReservations(nextReservations);
    setTransactions(nextTransactions);
    if (nextAccount.data?.[0]) setAccount(nextAccount.data[0]);
  }, [venue.id]);

  useLiveRefresh(`venue-staff:${venue.id}`, refresh, { pollMs: 30_000 });
  useLiveRefresh(
    `venue:${venue.id}`,
    async () => {
      const supabase = createClient();
      const [nextTables, nextFixtures] = await Promise.all([
        fetchFloorTables(supabase, venue.id),
        fetchFloorFixtures(supabase, venue.id),
      ]);
      setTables(nextTables);
      setFixtures(nextFixtures);
    },
    { events: ["layout_changed"], pollMs: 0 },
  );

  const tableById = useMemo(() => new Map(tables.map((table) => [table.id, table])), [tables]);
  const states = useMemo(
    () => tableStates(tables, reservations, transactions, now),
    [tables, reservations, transactions, now],
  );

  useEffect(() => {
    const next = new Map<string, { tableId: string; tableNumber: string }>();
    for (const state of states.values()) {
      if (state.status === "occupied" && state.bill) {
        next.set(state.bill.id, {
          tableId: state.reservation.table_id,
          tableNumber: tableById.get(state.reservation.table_id)?.table_number ?? "",
        });
      }
    }
    openBills.current = next;
  }, [states, tableById]);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 7000);
    return () => clearTimeout(timer);
  }, [toast]);

  const arriving = reservations.filter(
    (reservation) =>
      reservation.status === "confirmed" && new Date(reservation.end_time).getTime() > now.getTime(),
  );
  const seated = reservations.filter((reservation) => reservation.status === "seated");
  const counts = { available: 0, reserved: 0, occupied: 0 };
  for (const state of states.values()) counts[state.status] += 1;
  const zoneCount = (target: TableZone) =>
    tables.filter((table) => table.zone === target && states.get(table.id)?.status === "available").length;

  function captionFor(table: FloorTable): string | null {
    const state = states.get(table.id);
    if (!state) return null;
    if (state.status === "occupied") {
      if (state.bill?.status === "requested") return "Bill sent";
      if (state.bill?.status === "processing") return "Paying…";
      const name = guestLabel(state.reservation).split(" ")[0].slice(0, 10);
      return `${name} · ${state.reservation.party_size}`;
    }
    if (state.status === "reserved") {
      const time = timeInTz(state.reservation.reservation_time, venue.timezone);
      return state.late ? `Late ${time}` : `${time} · ${state.reservation.party_size}p`;
    }
    return state.next ? `till ${timeInTz(state.next.reservation_time, venue.timezone)}` : null;
  }

  function openTable(tableId: string) {
    const table = tableById.get(tableId);
    if (!table) return;
    setZone(table.zone);
    setSelectedId(tableId);
  }

  const selectedTable = selectedId ? (tableById.get(selectedId) ?? null) : null;
  const selectedState: TableState | null = selectedId ? (states.get(selectedId) ?? null) : null;
  const cardsReady = paymentsMode !== "disabled" && account.stripe_onboarding_complete;

  return (
    <div>
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Live floor</h1>
          <p className="mt-1 flex items-center gap-2 text-sm text-slate-500">
            <span className="relative flex size-2">
              <span className="absolute inline-flex size-full animate-ping rounded-full bg-emerald-400 opacity-75" />
              <span className="relative inline-flex size-2 rounded-full bg-emerald-500" />
            </span>
            Live · {timeInTz(now, venue.timezone)}
          </p>
        </div>
        <dl className="flex gap-2 text-center">
          {[
            { label: "Free", value: counts.available, className: "bg-emerald-50 text-emerald-800 ring-emerald-200" },
            { label: "Reserved", value: counts.reserved, className: "bg-amber-50 text-amber-800 ring-amber-200" },
            { label: "Seated", value: counts.occupied, className: "bg-rose-50 text-rose-800 ring-rose-200" },
          ].map((item) => (
            <div key={item.label} className={cn("min-w-20 rounded-xl px-3 py-2 ring-1 ring-inset", item.className)}>
              <dd className="text-xl leading-tight font-semibold tabular-nums">{item.value}</dd>
              <dt className="text-xs font-medium">{item.label}</dt>
            </div>
          ))}
        </dl>
      </div>

      {!cardsReady && (
        <Link
          href="/merchant/settings"
          className="mb-4 flex items-center gap-3 rounded-2xl bg-amber-50 px-4 py-3 text-sm text-amber-900 ring-1 ring-amber-200 ring-inset hover:bg-amber-100"
        >
          <AlertTriangle className="size-5 shrink-0" />
          <span>
            <span className="font-semibold">Card payments are off.</span>{" "}
            {paymentsMode === "disabled"
              ? "Stripe isn't configured on this installation, so tables can only be closed as cash."
              : "Connect your bank account with Stripe in Settings to send bills to guests and use card readers."}
          </span>
        </Link>
      )}

      <div className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-[minmax(0,1fr)_300px] xl:grid-cols-[minmax(0,1fr)_340px]">
        <Card className="p-3 sm:p-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
            <Segmented<TableZone>
              label="Zone"
              value={zone}
              onChange={setZone}
              options={[
                { value: "indoor", label: `Indoor · ${zoneCount("indoor")} free` },
                { value: "outdoor", label: `Outdoor · ${zoneCount("outdoor")} free` },
              ]}
            />
            <StatusLegend statuses={["available", "reserved", "occupied"]} />
          </div>
          {tables.length === 0 && fixtures.length === 0 ? (
            <div className="rounded-2xl bg-slate-50 px-6 py-16 text-center">
              <p className="font-semibold text-slate-900">Your floor plan is empty</p>
              <p className="mt-1 text-sm text-slate-500">Add tables so guests can start booking.</p>
              <Link href="/merchant/floor-plan" className="mt-4 inline-block text-sm font-semibold text-brand-600 hover:underline">
                Open the floor plan builder
              </Link>
            </div>
          ) : (
            <FloorCanvas
              tables={tables}
              fixtures={fixtures}
              zone={zone}
              statusFor={(table) => states.get(table.id)?.status ?? "neutral"}
              captionFor={captionFor}
              selectedId={selectedId}
              onSelect={(table) => setSelectedId(table.id)}
            />
          )}
        </Card>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-1 lg:content-start">
          <Card>
            <CardHeader title="Arriving" description={`${arriving.length} upcoming`} />
            {arriving.length === 0 ? (
              <p className="px-5 py-6 text-sm text-slate-500">No more bookings in the next hours.</p>
            ) : (
              <ul className="mt-2 max-h-80 divide-y divide-slate-100 overflow-y-auto">
                {arriving.map((reservation) => {
                  const late = isLate(reservation, now);
                  return (
                    <li key={reservation.id}>
                      <button
                        type="button"
                        onClick={() => openTable(reservation.table_id)}
                        className="flex w-full items-center gap-3 px-5 py-3 text-left hover:bg-slate-50"
                      >
                        <span
                          className={cn(
                            "w-12 shrink-0 text-sm font-semibold tabular-nums",
                            late ? "text-rose-600" : "text-slate-900",
                          )}
                        >
                          {timeInTz(reservation.reservation_time, venue.timezone)}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-medium text-slate-900">
                            {guestLabel(reservation)}
                          </span>
                          <span className="flex items-center gap-1 text-xs text-slate-500">
                            <Users className="size-3" /> {reservation.party_size} · Table{" "}
                            {tableById.get(reservation.table_id)?.table_number ?? "?"}
                          </span>
                        </span>
                        {late && <Badge tone="red">Late</Badge>}
                        {(reservation.customer?.no_show_count ?? 0) > 0 && !late && (
                          <Badge tone="amber">{reservation.customer?.no_show_count} no-show</Badge>
                        )}
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>

          <Card>
            <CardHeader title="Seated" description={`${seated.length} tables`} />
            {seated.length === 0 ? (
              <p className="px-5 py-6 text-sm text-slate-500">Nobody is seated right now.</p>
            ) : (
              <ul className="mt-2 max-h-80 divide-y divide-slate-100 overflow-y-auto">
                {seated.map((reservation) => {
                  const state = states.get(reservation.table_id);
                  const bill = state?.status === "occupied" ? state.bill : null;
                  return (
                    <li key={reservation.id}>
                      <button
                        type="button"
                        onClick={() => openTable(reservation.table_id)}
                        className="flex w-full items-center gap-3 px-5 py-3 text-left hover:bg-slate-50"
                      >
                        <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-rose-50 text-sm font-semibold text-rose-700">
                          {tableById.get(reservation.table_id)?.table_number ?? "?"}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-medium text-slate-900">
                            {guestLabel(reservation)}
                          </span>
                          <span className="flex items-center gap-1 text-xs text-slate-500">
                            <Clock className="size-3" />
                            {formatDateLabel(dateInTz(new Date(reservation.reservation_time), venue.timezone))} ·{" "}
                            {timeInTz(reservation.reservation_time, venue.timezone)}
                          </span>
                        </span>
                        {bill && (
                          <Badge tone="violet">{bill.status === "requested" ? "Bill sent" : "Paying"}</Badge>
                        )}
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>
        </div>
      </div>

      {selectedTable && selectedState && (
        <TableSheet
          key={selectedTable.id}
          venue={venue}
          table={selectedTable}
          state={selectedState}
          account={account}
          readers={readers}
          paymentsMode={paymentsMode}
          now={now}
          onClose={() => setSelectedId(null)}
          onChanged={refresh}
          onNotice={setToast}
        />
      )}

      {toast && (
        <div
          role="status"
          className="animate-sheet-up fixed inset-x-4 bottom-6 z-[60] mx-auto flex max-w-sm items-center gap-3 rounded-2xl bg-slate-900 px-4 py-3 text-sm font-medium text-white shadow-xl"
        >
          <CheckCircle2 className="size-5 shrink-0 text-emerald-400" />
          {toast}
        </div>
      )}
    </div>
  );
}
