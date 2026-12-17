"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import { Banknote, CreditCard, Minus, Phone, Plus, Smartphone, StickyNote, UserRoundX } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { callApi } from "@/lib/api-client";
import { guestLabel, type TableState } from "@/lib/board";
import { cn } from "@/lib/cn";
import { errorMessage } from "@/lib/errors";
import { cashCommission, splitDigitalPayment } from "@/lib/fees";
import { formatMoney, parseMoneyInput } from "@/lib/money";
import type { BoardReservation } from "@/lib/queries";
import { timeInTz } from "@/lib/time";
import type { FloorTable, TerminalReader, Transaction, Venue, VenueAccount } from "@/lib/types";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { FormError, Input, Label, Select } from "@/components/ui/field";
import { Modal } from "@/components/ui/modal";
import { Spinner } from "@/components/ui/misc";
import { GuestPayCode } from "./guest-pay-code";

type PaymentsMode = "stripe" | "simulated" | "disabled";

type Props = {
  venue: Venue;
  table: FloorTable;
  state: TableState;
  account: VenueAccount;
  readers: TerminalReader[];
  paymentsMode: PaymentsMode;
  now: Date;
  onClose: () => void;
  onChanged: () => Promise<void>;
  onNotice: (message: string) => void;
};

export function TableSheet(props: Props) {
  const { table, state, onClose } = props;
  const zone = table.zone === "indoor" ? "Indoor" : "Outdoor";
  const statusLabel = { available: "Available", reserved: "Reserved", occupied: "Occupied" }[state.status];

  return (
    <Modal
      open
      onClose={onClose}
      size={state.status === "occupied" ? "lg" : "md"}
      title={`Table ${table.table_number}`}
      description={`${zone} · seats ${table.capacity} · ${statusLabel}`}
    >
      {state.status === "available" && <AvailablePanel {...props} next={state.next} />}
      {state.status === "reserved" && <ReservedPanel {...props} reservation={state.reservation} late={state.late} />}
      {state.status === "occupied" && (
        <OccupiedPanel {...props} reservation={state.reservation} bill={state.bill} lastFailure={state.lastFailure} />
      )}
    </Modal>
  );
}

function GuestSummary({ reservation, venue }: { reservation: BoardReservation; venue: Venue }) {
  const noShows = reservation.customer?.no_show_count ?? 0;
  return (
    <div className="rounded-2xl bg-slate-50 p-4">
      <div className="flex flex-wrap items-center gap-2">
        <p className="text-base font-semibold text-slate-900">{guestLabel(reservation)}</p>
        {reservation.is_walk_in ? (
          <Badge tone="slate">Walk-in · 0% commission</Badge>
        ) : reservation.customer_id ? (
          <Badge tone="blue">App booking</Badge>
        ) : (
          <Badge tone="slate">Guest</Badge>
        )}
        {noShows > 0 && (
          <Badge tone="amber">
            <UserRoundX className="size-3" /> {noShows} past no-show{noShows === 1 ? "" : "s"}
          </Badge>
        )}
      </div>
      <p className="mt-1 text-sm text-slate-600">
        {reservation.party_size} {reservation.party_size === 1 ? "guest" : "guests"} ·{" "}
        {timeInTz(reservation.reservation_time, venue.timezone)}–{timeInTz(reservation.end_time, venue.timezone)}
      </p>
      {reservation.customer?.phone && (
        <a
          href={`tel:${reservation.customer.phone}`}
          className="mt-2 inline-flex items-center gap-1.5 text-sm font-medium text-brand-600 hover:underline"
        >
          <Phone className="size-4" /> {reservation.customer.phone}
        </a>
      )}
      {reservation.notes && (
        <p className="mt-2 flex items-start gap-1.5 text-sm text-slate-700">
          <StickyNote className="mt-0.5 size-4 shrink-0 text-amber-500" /> {reservation.notes}
        </p>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Available: seat a walk-in
// ---------------------------------------------------------------------------------------------

function AvailablePanel({
  venue,
  table,
  next,
  onChanged,
  onClose,
  onNotice,
}: Props & { next: BoardReservation | null }) {
  const [party, setParty] = useState(Math.min(2, table.capacity));
  const [name, setName] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function seatWalkIn() {
    setPending(true);
    setError(null);
    const { error: rpcError } = await createClient().rpc("create_walk_in", {
      p_table_id: table.id,
      p_party_size: party,
      p_guest_name: name.trim() || undefined,
    });
    if (rpcError) {
      setPending(false);
      setError(errorMessage(rpcError));
      return;
    }
    await onChanged();
    onNotice(`Walk-in seated at table ${table.table_number}`);
    onClose();
  }

  return (
    <div className="space-y-4">
      {next && (
        <p className="rounded-xl bg-amber-50 px-3.5 py-2.5 text-sm text-amber-900 ring-1 ring-amber-200 ring-inset">
          Booked from {timeInTz(next.reservation_time, venue.timezone)} for {guestLabel(next)} ({next.party_size}). A
          walk-in can use it until then.
        </p>
      )}
      <div>
        <h3 className="text-sm font-semibold text-slate-900">Seat a walk-in</h3>
        <p className="mt-0.5 text-sm text-slate-500">Walk-ins are free of commission.</p>
      </div>
      <div className="grid grid-cols-[auto_1fr] items-end gap-3">
        <div>
          <p className="mb-1.5 text-sm font-medium text-slate-700">Guests</p>
          <div className="flex h-11 items-center gap-3 rounded-xl bg-white px-1.5 ring-1 ring-slate-200 ring-inset">
            <button
              type="button"
              aria-label="Fewer guests"
              disabled={party <= 1}
              onClick={() => setParty((value) => value - 1)}
              className="flex size-8 items-center justify-center rounded-lg bg-slate-100 hover:bg-slate-200 disabled:opacity-40"
            >
              <Minus className="size-4" />
            </button>
            <span className="w-6 text-center text-sm font-semibold tabular-nums" aria-live="polite">
              {party}
            </span>
            <button
              type="button"
              aria-label="More guests"
              disabled={party >= table.capacity}
              onClick={() => setParty((value) => value + 1)}
              className="flex size-8 items-center justify-center rounded-lg bg-slate-100 hover:bg-slate-200 disabled:opacity-40"
            >
              <Plus className="size-4" />
            </button>
          </div>
        </div>
        <div>
          <Label htmlFor="walk-in-name" hint="Optional">
            Name
          </Label>
          <Input
            id="walk-in-name"
            value={name}
            maxLength={60}
            placeholder="e.g. Andreas"
            onChange={(event) => setName(event.target.value)}
          />
        </div>
      </div>
      <FormError message={error} />
      <Button block size="lg" loading={pending} onClick={seatWalkIn}>
        Seat walk-in
      </Button>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Reserved: seat, no-show or cancel
// ---------------------------------------------------------------------------------------------

function ReservedPanel({
  venue,
  table,
  reservation,
  late,
  now,
  onChanged,
  onClose,
  onNotice,
}: Props & { reservation: BoardReservation; late: boolean }) {
  const [pending, setPending] = useState<"seat" | "no_show" | "cancel" | null>(null);
  const [confirming, setConfirming] = useState<"no_show" | "cancel" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const started = new Date(reservation.reservation_time).getTime() <= now.getTime();

  async function run(action: "seat" | "no_show" | "cancel") {
    setPending(action);
    setError(null);
    const supabase = createClient();
    const args = { p_reservation_id: reservation.id };
    const { error: rpcError } =
      action === "seat"
        ? await supabase.rpc("seat_reservation", args)
        : action === "no_show"
          ? await supabase.rpc("mark_no_show", args)
          : await supabase.rpc("cancel_reservation", args);
    if (rpcError) {
      setPending(null);
      setError(errorMessage(rpcError));
      return;
    }
    await onChanged();
    onNotice(
      action === "seat"
        ? `${guestLabel(reservation)} seated at table ${table.table_number}`
        : action === "no_show"
          ? "Marked as no-show. The guest will be asked to confirm."
          : "Booking cancelled",
    );
    onClose();
  }

  return (
    <div className="space-y-4">
      <GuestSummary reservation={reservation} venue={venue} />
      {late && (
        <p className="rounded-xl bg-rose-50 px-3.5 py-2.5 text-sm text-rose-800 ring-1 ring-rose-200 ring-inset">
          This party is running late. Seat them when they arrive, or mark a no-show to free the table.
        </p>
      )}
      <FormError message={error} />
      <Button block size="lg" variant="success" loading={pending === "seat"} disabled={pending !== null} onClick={() => run("seat")}>
        Seat guests
      </Button>
      <div className="grid grid-cols-2 gap-2">
        <Button
          variant={confirming === "no_show" ? "danger" : "secondary"}
          loading={pending === "no_show"}
          disabled={pending !== null || !started}
          title={started ? undefined : "Available once the booking time has passed"}
          onClick={() => (confirming === "no_show" ? run("no_show") : setConfirming("no_show"))}
        >
          {confirming === "no_show" ? "Tap again to confirm" : "No-show"}
        </Button>
        <Button
          variant={confirming === "cancel" ? "danger" : "secondary"}
          loading={pending === "cancel"}
          disabled={pending !== null}
          onClick={() => (confirming === "cancel" ? run("cancel") : setConfirming("cancel"))}
        >
          {confirming === "cancel" ? "Tap again to cancel" : "Cancel booking"}
        </Button>
      </div>
      <p className="text-xs text-slate-500">
        No-shows are verified with the guest the next day. Reports the guest disputes are reviewed by DineSpot.
      </p>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Occupied: checkout and closing flow
// ---------------------------------------------------------------------------------------------

type Option = "in_app" | "tap_to_pay" | "cash";

function OccupiedPanel(
  props: Props & { reservation: BoardReservation; bill: Transaction | null; lastFailure: Transaction | null },
) {
  const { venue, reservation, bill } = props;
  // Kept here so the amount survives a withdrawn payment request.
  const [amountText, setAmountText] = useState("");
  return (
    <div className="space-y-4">
      <GuestSummary reservation={reservation} venue={venue} />
      {bill ? (
        <WaitingForPayment {...props} bill={bill} />
      ) : (
        <Checkout {...props} amountText={amountText} onAmountText={setAmountText} />
      )}
    </div>
  );
}

function OptionCard({
  selected,
  disabledReason,
  icon,
  title,
  subtitle,
  outcome,
  onSelect,
  children,
}: {
  selected: boolean;
  disabledReason: string | null;
  icon: ReactNode;
  title: string;
  subtitle: string;
  outcome: string | null;
  onSelect: () => void;
  children?: ReactNode;
}) {
  const disabled = disabledReason !== null;
  return (
    <div
      className={cn(
        "rounded-2xl ring-1 ring-inset transition-colors",
        selected ? "bg-brand-50 ring-2 ring-brand-600" : "bg-white ring-slate-200",
        disabled && "opacity-60",
      )}
    >
      <button
        type="button"
        role="radio"
        aria-checked={selected}
        disabled={disabled}
        onClick={onSelect}
        className="flex w-full items-start gap-3 p-4 text-left disabled:cursor-not-allowed"
      >
        <span
          className={cn(
            "flex size-10 shrink-0 items-center justify-center rounded-xl",
            selected ? "bg-brand-600 text-white" : "bg-slate-100 text-slate-600",
          )}
        >
          {icon}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-semibold text-slate-900">{title}</span>
          <span className="block text-sm text-slate-500">{disabledReason ?? subtitle}</span>
          {!disabled && outcome && <span className="mt-1 block text-xs font-medium text-slate-700">{outcome}</span>}
        </span>
      </button>
      {selected && children && <div className="px-4 pb-4">{children}</div>}
    </div>
  );
}

function Checkout({
  table,
  reservation,
  lastFailure,
  account,
  readers,
  paymentsMode,
  onChanged,
  onClose,
  onNotice,
  amountText,
  onAmountText: setAmountText,
}: Props & {
  reservation: BoardReservation;
  lastFailure: Transaction | null;
  amountText: string;
  onAmountText: (value: string) => void;
}) {
  const [option, setOption] = useState<Option | null>(null);
  const [readerId, setReaderId] = useState(readers[0]?.id ?? "");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const amount = parseMoneyInput(amountText);
  const isWalkIn = reservation.is_walk_in;
  const split = splitDigitalPayment({
    billAmount: amount ?? 0,
    isWalkIn,
    commissionBps: account.commission_bps,
    availableCashCommission: account.unpaid_cash_commission - account.earmarked_cash_commission,
    processingFeeBps: account.processing_fee_bps,
    processingFeeFixed: account.processing_fee_fixed,
  });
  const cashFee = cashCommission(amount ?? 0, isWalkIn, account.commission_bps);

  const cardBlocker =
    paymentsMode === "disabled"
      ? "Stripe isn't configured on this installation."
      : !account.stripe_onboarding_complete
        ? "Finish Stripe setup in Settings first."
        : amount !== null && amount < 50
          ? "Card payments start at €0.50."
          : null;
  const inAppBlocker = cardBlocker;
  const readerBlocker = cardBlocker ?? (readers.length === 0 ? "Add a card reader in Settings first." : null);

  const digitalOutcome =
    amount === null
      ? null
      : `You receive ${formatMoney(split.venueTransfer)} · DineSpot fee ${formatMoney(split.platformFee)}` +
        (split.nettedCashFee > 0 ? ` + ${formatMoney(split.nettedCashFee)} cash commission settled` : "") +
        (split.processingFeePassthrough > 0 ? ` + ${formatMoney(split.processingFeePassthrough)} card processing` : "");

  async function confirm() {
    if (!amount || !option) return;
    setPending(true);
    setError(null);
    try {
      if (option === "cash") {
        const { error: rpcError } = await createClient().rpc("checkout_cash", {
          p_reservation_id: reservation.id,
          p_bill_amount: amount,
        });
        if (rpcError) throw rpcError;
        await onChanged();
        onNotice(`${formatMoney(amount)} logged as cash · table ${table.table_number} is free`);
        onClose();
        return;
      }
      await callApi("/api/checkout/request", {
        reservationId: reservation.id,
        billAmount: amount,
        method: option,
        readerId: option === "tap_to_pay" ? readerId : undefined,
      });
      await onChanged();
    } catch (cause) {
      setError(errorMessage(cause));
      await onChanged();
    } finally {
      setPending(false);
    }
  }

  const confirmLabel =
    option === "in_app"
      ? `Send ${amount ? formatMoney(amount) : "bill"} to guest`
      : option === "tap_to_pay"
        ? `Charge ${amount ? formatMoney(amount) : ""} on reader`
        : option === "cash"
          ? `Confirm ${amount ? formatMoney(amount) : ""} paid in cash`
          : "Choose how the guest pays";

  return (
    <div className="space-y-4">
      {lastFailure && (
        <FormError message={`The last card attempt failed: ${lastFailure.failure_reason ?? "payment declined"}`} />
      )}

      <div>
        <Label htmlFor="bill-amount">Final bill amount</Label>
        <div className="relative">
          <span className="pointer-events-none absolute inset-y-0 left-4 flex items-center text-2xl font-semibold text-slate-400">
            €
          </span>
          <Input
            id="bill-amount"
            inputMode="decimal"
            autoComplete="off"
            placeholder="0.00"
            value={amountText}
            onChange={(event) => setAmountText(event.target.value)}
            className="h-16 pl-11 text-3xl font-semibold tabular-nums sm:text-3xl"
            aria-invalid={amountText !== "" && amount === null}
          />
        </div>
        {amountText !== "" && amount === null && (
          <p className="mt-1.5 text-sm text-rose-600">Enter an amount like 86.50</p>
        )}
      </div>

      <div role="radiogroup" aria-label="Payment method" className="space-y-2">
        <OptionCard
          selected={option === "in_app"}
          disabledReason={inAppBlocker}
          icon={<Smartphone className="size-5" />}
          title="Bill on their phone"
          subtitle="Show them a code. They pay on their phone, with or without an account."
          outcome={digitalOutcome}
          onSelect={() => setOption("in_app")}
        />
        <OptionCard
          selected={option === "tap_to_pay"}
          disabledReason={readerBlocker}
          icon={<CreditCard className="size-5" />}
          title="Tap to Pay / card reader"
          subtitle="Charge a physical card or phone on your Stripe reader."
          outcome={digitalOutcome}
          onSelect={() => setOption("tap_to_pay")}
        >
          {readers.length > 1 && (
            <Select value={readerId} onChange={(event) => setReaderId(event.target.value)} aria-label="Card reader">
              {readers.map((reader) => (
                <option key={reader.id} value={reader.id}>
                  {reader.label}
                </option>
              ))}
            </Select>
          )}
        </OptionCard>
        <OptionCard
          selected={option === "cash"}
          disabledReason={null}
          icon={<Banknote className="size-5" />}
          title="Cash / external POS"
          subtitle="The guest paid in cash or on your own terminal."
          outcome={
            amount === null
              ? null
              : cashFee > 0
                ? `${formatMoney(cashFee)} commission is added to your balance and settled from your next card payment.`
                : "No commission on walk-ins."
          }
          onSelect={() => setOption("cash")}
        />
      </div>

      {(cardBlocker !== null || readers.length === 0) && paymentsMode !== "disabled" && (
        <Link href="/merchant/settings" className="block text-sm font-medium text-brand-600 hover:underline">
          Open payment settings
        </Link>
      )}

      <FormError message={error} />
      <Button block size="lg" loading={pending} disabled={!amount || !option} onClick={confirm}>
        {confirmLabel}
      </Button>
    </div>
  );
}

function WaitingForPayment({
  table,
  reservation,
  bill,
  readers,
  onChanged,
  onNotice,
}: Props & { reservation: BoardReservation; bill: Transaction }) {
  const [pending, setPending] = useState<"cancel" | "tap" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const reader = readers.find((item) => item.stripe_reader_id === bill.terminal_reader_id);
  const inApp = bill.payment_method === "in_app";

  async function run(action: "cancel" | "tap") {
    setPending(action);
    setError(null);
    try {
      await callApi(action === "cancel" ? "/api/checkout/cancel" : "/api/terminal/simulate-tap", {
        transactionId: bill.id,
      });
      if (action === "cancel") onNotice(`Payment request for table ${table.table_number} withdrawn`);
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      await onChanged();
      setPending(null);
    }
  }

  return (
    <div className="rounded-2xl bg-brand-50 p-5 ring-1 ring-brand-200 ring-inset" data-testid="waiting-for-payment">
      <div className="flex items-center gap-3">
        <Spinner />
        <div className="min-w-0 flex-1">
          <p className="font-semibold text-slate-900">
            {inApp ? `Bill sent to ${guestLabel(reservation)}'s phone` : `Waiting for card on ${reader?.label ?? "the reader"}`}
          </p>
          <p className="text-sm text-slate-600">
            {inApp
              ? "The table frees up automatically as soon as they pay."
              : "Ask the guest to tap, insert or swipe their card."}
          </p>
        </div>
        <p className="text-2xl font-semibold text-slate-900 tabular-nums">{formatMoney(bill.bill_amount)}</p>
      </div>
      {inApp && bill.pay_token ? <GuestPayCode token={bill.pay_token} /> : null}

      {bill.failure_reason && (
        <p className="mt-3 text-sm text-rose-700">Last attempt: {bill.failure_reason}</p>
      )}
      <div className="mt-3">
        <FormError message={error} />
      </div>

      <div className="mt-4 flex flex-wrap gap-2">
        {!inApp && reader?.is_simulated && (
          <Button loading={pending === "tap"} disabled={pending !== null} onClick={() => run("tap")}>
            Simulate card tap
          </Button>
        )}
        <Button variant="secondary" loading={pending === "cancel"} disabled={pending !== null} onClick={() => run("cancel")}>
          Cancel and choose another method
        </Button>
      </div>
    </div>
  );
}
