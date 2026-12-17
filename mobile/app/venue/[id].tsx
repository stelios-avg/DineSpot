import { useCallback, useEffect, useState } from "react";
import { ScrollView, Text, TextInput, View } from "react-native";
import Animated, { FadeInDown } from "react-native-reanimated";
import { SmoothPress } from "@/components/SmoothPress";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useAuth } from "@/lib/auth";
import { BookingWhen, bookingTimes } from "@/components/BookingWhen";
import { FloorPlan, type FloorFixture, type FloorTable, type TableStatus } from "@/components/FloorPlan";
import { supabase } from "@/lib/supabase";
import { tableFitsParty } from "@/lib/booking-rules";
import { isoDate } from "@/lib/format";
import { theme } from "@/lib/theme";

type Availability = { table_id: string; status: TableStatus };

export default function VenueScreen() {
  const params = useLocalSearchParams<{ id: string; date: string; time: string; party: string; name?: string }>();
  const router = useRouter();
  const { session } = useAuth();
  const party = Number(params.party ?? 2);
  const [date, setDate] = useState(typeof params.date === "string" ? params.date : isoDate(new Date()));
  const [time, setTime] = useState((typeof params.time === "string" ? params.time : "19:00").slice(0, 5));
  const [hours, setHours] = useState({ opens: "12:00", closes: "23:00" });
  const [tables, setTables] = useState<FloorTable[]>([]);
  const [fixtures, setFixtures] = useState<FloorFixture[]>([]);
  const [availability, setAvailability] = useState<Record<string, TableStatus>>({});
  const [zone, setZone] = useState<"indoor" | "outdoor">("indoor");
  const [selected, setSelected] = useState<FloorTable | null>(null);
  const [notes, setNotes] = useState("");
  const [guestName, setGuestName] = useState("");
  const [guestPhone, setGuestPhone] = useState("");
  const [booked, setBooked] = useState<{ table: string; name: string; phone: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [venueName, setVenueName] = useState(params.name ?? "Venue");

  const load = useCallback(async () => {
    const [venue, floor, landmarks, open] = await Promise.all([
      supabase.from("venues").select("name, opens_at, closes_at").eq("id", params.id).maybeSingle(),
      supabase.from("floor_tables").select("*").eq("venue_id", params.id).eq("is_active", true),
      supabase.from("floor_fixtures").select("*").eq("venue_id", params.id),
      supabase.rpc("get_table_availability", {
        p_venue_id: params.id,
        p_date: date,
        p_time: `${time}:00`,
      }),
    ]);
    if (venue.data?.name) setVenueName(venue.data.name);
    if (venue.data?.opens_at && venue.data.closes_at) {
      const opens = String(venue.data.opens_at).slice(0, 5);
      const closes = String(venue.data.closes_at).slice(0, 5);
      setHours({ opens, closes });
      const slots = bookingTimes(opens, closes);
      if (!slots.includes(time) && slots[0]) setTime(slots[0]);
    }
    if (floor.error) setError(floor.error.message);
    setTables((floor.data as FloorTable[]) ?? []);
    setFixtures((landmarks.data as FloorFixture[]) ?? []);
    const map: Record<string, TableStatus> = {};
    for (const row of (open.data as Availability[] | null) ?? []) map[row.table_id] = row.status;
    setAvailability(map);
  }, [params.id, date, time]);

  useEffect(() => {
    void load();
  }, [load]);

  const shown = tables.filter((table) => table.zone === zone);
  const shownFixtures = fixtures.filter((fixture) => fixture.zone === zone);

  function statusOf(table: FloorTable): TableStatus | "muted" {
    const status = availability[table.id] ?? "available";
    if (status === "available" && !tableFitsParty(table.capacity, party)) return "muted";
    return status;
  }

  async function book() {
    if (!selected) return;
    const name = guestName.trim();
    const phone = guestPhone.trim();
    if (!session && name.length < 2) {
      setError("Enter the name for the booking.");
      return;
    }
    if (!session && phone.replace(/\D/g, "").length < 8) {
      setError("Enter a phone number for the booking.");
      return;
    }
    setPending(true);
    setError(null);
    const { data, error: bookError } = await supabase.rpc("book_table", {
      p_table_id: selected.id,
      p_date: date,
      p_time: `${time}:00`,
      p_party_size: party,
      p_notes: notes.trim() || null,
      p_guest_name: session ? null : name,
      p_guest_phone: session ? null : phone,
    });
    setPending(false);
    if (bookError) {
      setError(bookError.message);
      return;
    }
    const id = (data as { id?: string } | null)?.id;
    if (session && id) {
      router.replace(`/booking/${id}`);
      return;
    }
    setBooked({ table: selected.table_number, name, phone });
    setSelected(null);
    void load();
  }

  return (
    <ScrollView contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 40 }}>
      <Animated.View entering={FadeInDown.duration(420)} style={{ gap: 14 }}>
      <Text style={{ fontSize: 26, fontWeight: "800", color: theme.ink }}>{venueName}</Text>
      <Text style={{ color: theme.muted }}>{party} guests</Text>
      <BookingWhen
        date={date}
        time={time}
        opensAt={hours.opens}
        closesAt={hours.closes}
        onChange={(next) => {
          if (next.date) setDate(next.date);
          if (next.time) setTime(next.time);
          setSelected(null);
        }}
      />
      {party <= 2 ? (
        <Text style={{ color: theme.muted }}>For 1 or 2 guests, only tables for up to 2 people.</Text>
      ) : null}
      <View style={{ flexDirection: "row", gap: 8 }}>
        {(["indoor", "outdoor"] as const).map((item) => (
          <SmoothPress
            key={item}
            onPress={() => {
              setZone(item);
              setSelected(null);
            }}
            style={{
              paddingHorizontal: 14,
              paddingVertical: 8,
              borderRadius: 999,
              backgroundColor: zone === item ? theme.ink : "white",
              borderWidth: 1,
              borderColor: zone === item ? theme.ink : theme.line,
            }}
          >
            <Text style={{ color: zone === item ? "white" : theme.ink, fontWeight: "700", textTransform: "capitalize" }}>
              {item}
            </Text>
          </SmoothPress>
        ))}
      </View>
      <View style={{ flexDirection: "row", gap: 12 }}>
        <Legend color="#059669" label="Free" />
        <Legend color="#d97706" label="Reserved" />
        <Legend color="#e11d48" label="Occupied" />
      </View>
      <FloorPlan
        tables={shown}
        fixtures={shownFixtures}
        statusOf={statusOf}
        party={party}
        selectedId={selected?.id ?? null}
        onSelect={setSelected}
      />
      {selected ? (
        <View style={{ backgroundColor: "white", borderRadius: 18, padding: 16, gap: 10, borderWidth: 1, borderColor: theme.line }}>
          <Text style={{ fontSize: 18, fontWeight: "800", color: theme.ink }}>
            Table {selected.table_number} · seats {selected.capacity}
          </Text>
          {!session ? (
            <>
              <TextInput
                placeholder="Your name"
                placeholderTextColor={theme.muted}
                value={guestName}
                onChangeText={setGuestName}
                style={input}
              />
              <TextInput
                placeholder="Phone number"
                placeholderTextColor={theme.muted}
                value={guestPhone}
                onChangeText={setGuestPhone}
                keyboardType="phone-pad"
                style={input}
              />
            </>
          ) : null}
          <TextInput
            placeholder="Note for the restaurant (optional)"
            placeholderTextColor={theme.muted}
            value={notes}
            onChangeText={setNotes}
            style={input}
          />
          {error ? <Text style={{ color: theme.red }}>{error}</Text> : null}
          <SmoothPress
            onPress={() => void book()}
            disabled={pending}
            style={{ backgroundColor: theme.brand, borderRadius: 14, paddingVertical: 14, alignItems: "center" }}
          >
            <Text style={{ color: "white", fontWeight: "700" }}>
              {pending ? "Booking…" : "Book this table"}
            </Text>
          </SmoothPress>
        </View>
      ) : booked ? (
        <View style={{ backgroundColor: "#ecfdf5", borderRadius: 18, padding: 16, gap: 6 }}>
          <Text style={{ fontSize: 18, fontWeight: "800", color: theme.ink }}>Table {booked.table} is booked</Text>
          <Text style={{ color: theme.ink }}>
            {booked.name} · {booked.phone}
          </Text>
          <Text style={{ color: theme.muted }}>The restaurant has the booking. An account is optional if you want the bill on your phone later.</Text>
        </View>
      ) : (
        <Text style={{ color: theme.muted }}>Tap a green table to book it.</Text>
      )}
      </Animated.View>
    </ScrollView>
  );
}

const input = {
  borderWidth: 1,
  borderColor: theme.line,
  borderRadius: 12,
  padding: 12,
  color: theme.ink,
};

function Legend({ color, label }: { color: string; label: string }) {
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
      <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: color }} />
      <Text style={{ color: theme.muted }}>{label}</Text>
    </View>
  );
}
