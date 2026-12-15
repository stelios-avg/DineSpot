import { useCallback, useEffect, useState } from "react";
import { ScrollView, Text, TextInput, View } from "react-native";
import { SmoothPress } from "@/components/SmoothPress";
import { useLocalSearchParams } from "expo-router";
import { supabase, apiUrl } from "@/lib/supabase";
import { euros, STATUS_LABEL, whenLabel } from "@/lib/format";
import { theme } from "@/lib/theme";

type Reservation = {
  id: string;
  status: string;
  reservation_time: string;
  party_size: number;
  notes: string | null;
  customer_responded_at: string | null;
  customer_verified_visit: boolean | null;
  feedback_rating: number | null;
  venue: { name: string; city: string; address: string } | null;
  table: { table_number: string; zone: string } | null;
};

type Bill = {
  transaction_id: string;
  reservation_id: string;
  bill_amount: number;
  status: string;
  failure_reason: string | null;
};

export default function BookingScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [reservation, setReservation] = useState<Reservation | null>(null);
  const [bill, setBill] = useState<Bill | null>(null);
  const [rating, setRating] = useState(5);
  const [comment, setComment] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const load = useCallback(async () => {
    const [row, bills] = await Promise.all([
      supabase
        .from("reservations")
        .select(
          "id, status, reservation_time, party_size, notes, customer_responded_at, customer_verified_visit, feedback_rating, venue:venues(name, city, address), table:floor_tables(table_number, zone)",
        )
        .eq("id", id)
        .maybeSingle(),
      supabase.rpc("get_my_bills"),
    ]);
    setReservation((row.data as unknown as Reservation) ?? null);
    const mine = ((bills.data as Bill[] | null) ?? []).filter((item) => item.reservation_id === id);
    setBill(mine.find((item) => item.status === "requested") ?? mine[0] ?? null);
  }, [id]);

  useEffect(() => {
    void load();
    const timer = setInterval(() => void load(), 4000);
    return () => clearInterval(timer);
  }, [load]);

  async function cancel() {
    setPending(true);
    setError(null);
    const { error: cancelError } = await supabase.rpc("cancel_reservation", { p_reservation_id: id });
    setPending(false);
    if (cancelError) setError(cancelError.message);
    else void load();
  }

  async function feedback(attended: boolean) {
    setPending(true);
    setError(null);
    const { error: feedbackError } = await supabase.rpc("submit_visit_feedback", {
      p_reservation_id: id,
      p_attended: attended,
      p_rating: attended ? rating : null,
      p_comment: attended ? comment : null,
    });
    setPending(false);
    if (feedbackError) {
      setError(feedbackError.message);
      return;
    }
    setMessage(
      reservation?.status === "no_show" && attended
        ? "Thanks. The no-show report is disputed and under review."
        : attended
          ? `Thanks for rating ${reservation?.venue?.name ?? "the visit"} ${rating}/5.`
          : "Thanks for letting us know.",
    );
    void load();
  }

  async function pay() {
    if (!bill) return;
    if (!apiUrl) {
      setError("This build has no payment server address.");
      return;
    }
    setPending(true);
    setError(null);
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    const response = await fetch(`${apiUrl}/api/payments/simulate`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token ?? ""}` },
      body: JSON.stringify({ transactionId: bill.transaction_id, outcome: "success" }),
    });
    const body = (await response.json().catch(() => null)) as { error?: string } | null;
    setPending(false);
    if (!response.ok) {
      setError(body?.error ?? "The payment didn't go through.");
      return;
    }
    setMessage("Paid. The table is being freed.");
    void load();
  }

  if (!reservation) {
    return (
      <View style={{ padding: 24 }}>
        <Text style={{ color: theme.muted }}>{error ?? "Loading…"}</Text>
      </View>
    );
  }

  const canFeedback =
    !reservation.customer_responded_at && (reservation.status === "completed" || reservation.status === "no_show");
  const disputed = reservation.status === "no_show" && reservation.customer_verified_visit === true;

  return (
    <ScrollView contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 40 }}>
      <Text style={{ fontSize: 26, fontWeight: "800", color: theme.ink }}>{reservation.venue?.name}</Text>
      <Text style={{ color: theme.muted }}>
        {reservation.venue?.address}, {reservation.venue?.city}
      </Text>
      <Text style={{ color: theme.ink, fontSize: 16 }}>{whenLabel(reservation.reservation_time)}</Text>
      <Text style={{ color: theme.ink }}>
        Table {reservation.table?.table_number} · {reservation.table?.zone} · {reservation.party_size} guests
      </Text>
      <Text style={{ fontWeight: "800", color: disputed ? theme.amber : theme.brand }}>
        {disputed ? "No-show · disputed" : (STATUS_LABEL[reservation.status] ?? reservation.status)}
      </Text>
      {reservation.notes ? <Text style={{ color: theme.muted }}>Note: {reservation.notes}</Text> : null}

      {bill?.status === "requested" ? (
        <View style={{ backgroundColor: theme.ink, borderRadius: 18, padding: 16, gap: 10 }}>
          <Text style={{ color: "white", fontWeight: "800", fontSize: 18 }}>Bill {euros(bill.bill_amount)}</Text>
          <Text style={{ color: "#cbd5e1" }}>The restaurant sent this to your phone.</Text>
          <SmoothPress onPress={() => void pay()} disabled={pending} style={payButton}>
            <Text style={{ color: theme.ink, fontWeight: "800" }}>{pending ? "Paying…" : `Pay ${euros(bill.bill_amount)}`}</Text>
          </SmoothPress>
        </View>
      ) : null}
      {bill?.status === "paid" ? <Text style={{ color: theme.green, fontWeight: "700" }}>Paid {euros(bill.bill_amount)}</Text> : null}

      {canFeedback ? (
        <View style={{ backgroundColor: "white", borderRadius: 18, padding: 16, gap: 10, borderWidth: 1, borderColor: theme.line }}>
          <Text style={{ fontWeight: "800", color: theme.ink }}>
            {reservation.status === "no_show" ? "The venue said you didn't arrive" : "How was your visit?"}
          </Text>
          {reservation.status !== "no_show" ? (
            <View style={{ flexDirection: "row", gap: 8 }}>
              {[1, 2, 3, 4, 5].map((star) => (
                <SmoothPress key={star} onPress={() => setRating(star)}>
                  <Text style={{ fontSize: 28, color: star <= rating ? "#f59e0b" : "#cbd5e1" }}>★</Text>
                </SmoothPress>
              ))}
            </View>
          ) : null}
          <TextInput
            placeholder="Tell us more (optional)"
            placeholderTextColor={theme.muted}
            value={comment}
            onChangeText={setComment}
            style={{ borderWidth: 1, borderColor: theme.line, borderRadius: 12, padding: 12, color: theme.ink }}
          />
          <SmoothPress onPress={() => void feedback(true)} disabled={pending} style={primary}>
            <Text style={{ color: "white", fontWeight: "700" }}>
              {reservation.status === "no_show" ? "I was there" : "Send feedback"}
            </Text>
          </SmoothPress>
          <SmoothPress onPress={() => void feedback(false)} disabled={pending}>
            <Text style={{ color: theme.muted, textAlign: "center" }}>
              {reservation.status === "no_show" ? "I didn't go" : "I didn't go"}
            </Text>
          </SmoothPress>
        </View>
      ) : null}

      {message ? <Text style={{ color: theme.green, fontWeight: "600" }}>{message}</Text> : null}
      {error ? <Text style={{ color: theme.red }}>{error}</Text> : null}

      {reservation.status === "confirmed" ? (
        <SmoothPress onPress={() => void cancel()} disabled={pending}>
          <Text style={{ color: theme.red, fontWeight: "700", textAlign: "center" }}>Cancel booking</Text>
        </SmoothPress>
      ) : null}
    </ScrollView>
  );
}

const primary = { backgroundColor: theme.brand, borderRadius: 14, paddingVertical: 14, alignItems: "center" as const };
const payButton = { backgroundColor: "white", borderRadius: 14, paddingVertical: 14, alignItems: "center" as const };
