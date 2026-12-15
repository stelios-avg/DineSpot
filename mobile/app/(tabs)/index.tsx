import { useEffect, useState } from "react";
import { FlatList, Pressable, Text, TextInput, View } from "react-native";
import { useRouter } from "expo-router";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/lib/auth";
import { addDays, dayLabel, isoDate } from "@/lib/format";
import { cover, theme } from "@/lib/theme";

type Venue = {
  id: string;
  name: string;
  category: string;
  city: string;
  description: string | null;
  available_tables: number;
  total_tables: number;
};

const TIMES = ["13:00", "17:00", "19:00", "20:00", "21:00"];

export default function ExploreScreen() {
  const router = useRouter();
  const { session } = useAuth();
  const today = new Date();
  const days = [0, 1, 2].map((offset) => addDays(today, offset));
  const [query, setQuery] = useState("");
  const [day, setDay] = useState(0);
  const [time, setTime] = useState("19:00");
  const [party, setParty] = useState(2);
  const [venues, setVenues] = useState<Venue[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function search(nextDay = day, nextTime = time, nextParty = party, nextQuery = query) {
    setPending(true);
    setError(null);
    const { data, error: searchError } = await supabase.rpc("search_venues", {
      p_date: isoDate(days[nextDay]),
      p_time: `${nextTime}:00`,
      p_party_size: nextParty,
      p_query: nextQuery.trim() || null,
    });
    setPending(false);
    if (searchError) {
      setError(searchError.message);
      return;
    }
    setVenues((data as Venue[]) ?? []);
  }

  useEffect(() => {
    void search();
    // Load tonight's tables once, when the screen opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <FlatList
      data={venues ?? []}
      keyExtractor={(item) => item.id}
      contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: 120 }}
      ListHeaderComponent={
        <View style={{ gap: 12, marginBottom: 8 }}>
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
            <Text style={{ fontSize: 28, fontWeight: "800", color: theme.ink }}>Book a table</Text>
            {!session ? (
              <Pressable onPress={() => router.push("/login")}>
                <Text style={{ color: theme.brand, fontWeight: "700" }}>Sign in</Text>
              </Pressable>
            ) : null}
          </View>
          <TextInput
            placeholder="Restaurant or cuisine"
            placeholderTextColor={theme.muted}
            value={query}
            onChangeText={setQuery}
            onSubmitEditing={() => void search()}
            style={field}
          />
          <View style={{ flexDirection: "row", gap: 8 }}>
            {days.map((date, index) => (
              <Chip key={isoDate(date)} label={dayLabel(date, today)} on={day === index} onPress={() => setDay(index)} />
            ))}
          </View>
          <View style={{ flexDirection: "row", gap: 8, flexWrap: "wrap" }}>
            {TIMES.map((slot) => (
              <Chip key={slot} label={slot} on={time === slot} onPress={() => setTime(slot)} />
            ))}
          </View>
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
            <Text style={{ fontWeight: "700", color: theme.ink }}>{party} guests</Text>
            <View style={{ flexDirection: "row", gap: 8 }}>
              <Step label="−" onPress={() => setParty((value) => Math.max(1, value - 1))} />
              <Step label="+" onPress={() => setParty((value) => Math.min(12, value + 1))} />
            </View>
          </View>
          <Pressable onPress={() => void search()} style={primary}>
            <Text style={{ color: "white", fontWeight: "700" }}>{pending ? "Searching…" : "Search"}</Text>
          </Pressable>
          {error ? <Text style={{ color: theme.red }}>{error}</Text> : null}
          {venues === null ? (
            <Text style={{ color: theme.muted }}>Search to see which tables are free.</Text>
          ) : (
            <Text style={{ color: theme.muted }}>{venues.length} venues</Text>
          )}
        </View>
      }
      renderItem={({ item }) => {
        const [from, to] = cover[item.category] ?? ["#94a3b8", "#475569"];
        return (
          <Pressable
            onPress={() =>
              router.push({
                pathname: "/venue/[id]",
                params: { id: item.id, date: isoDate(days[day]), time, party: String(party), name: item.name },
              })
            }
            style={{ backgroundColor: "white", borderRadius: 18, overflow: "hidden", borderWidth: 1, borderColor: theme.line }}
          >
            <View style={{ height: 92, backgroundColor: to, justifyContent: "flex-end", padding: 14 }}>
              <View style={{ position: "absolute", left: 0, right: 0, top: 0, bottom: 0, backgroundColor: from, opacity: 0.85 }} />
              <Text style={{ color: "white", fontSize: 42, fontWeight: "900", opacity: 0.25, position: "absolute", right: 12, bottom: -8 }}>
                {item.name.slice(0, 1)}
              </Text>
            </View>
            <View style={{ padding: 14, gap: 4 }}>
              <Text style={{ fontSize: 18, fontWeight: "800", color: theme.ink }}>{item.name}</Text>
              <Text style={{ color: theme.muted }}>
                {item.category} · {item.city}
              </Text>
              <Text style={{ color: theme.green, fontWeight: "700", marginTop: 4 }}>
                {item.available_tables} tables free
              </Text>
            </View>
          </Pressable>
        );
      }}
      ListEmptyComponent={
        venues ? <Text style={{ color: theme.muted, paddingVertical: 12 }}>No venues match that search.</Text> : undefined
      }
    />
  );
}

function Chip({ label, on, onPress }: { label: string; on: boolean; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      style={{
        paddingHorizontal: 12,
        paddingVertical: 8,
        borderRadius: 999,
        backgroundColor: on ? theme.ink : "white",
        borderWidth: 1,
        borderColor: on ? theme.ink : theme.line,
      }}
    >
      <Text style={{ color: on ? "white" : theme.ink, fontWeight: "600" }}>{label}</Text>
    </Pressable>
  );
}

function Step({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      style={{ width: 40, height: 40, borderRadius: 12, backgroundColor: "#e2e8f0", alignItems: "center", justifyContent: "center" }}
    >
      <Text style={{ fontSize: 20, fontWeight: "700", color: theme.ink }}>{label}</Text>
    </Pressable>
  );
}

const field = {
  backgroundColor: "white",
  borderWidth: 1,
  borderColor: theme.line,
  borderRadius: 14,
  paddingHorizontal: 14,
  paddingVertical: 12,
  fontSize: 16,
  color: theme.ink,
};

const primary = {
  backgroundColor: theme.brand,
  borderRadius: 14,
  paddingVertical: 14,
  alignItems: "center" as const,
};
