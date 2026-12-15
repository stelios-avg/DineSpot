import { useCallback, useState } from "react";
import { Text, View } from "react-native";
import Animated, { FadeInDown } from "react-native-reanimated";
import { SmoothPress } from "@/components/SmoothPress";
import { useFocusEffect, useRouter } from "expo-router";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/lib/auth";
import { STATUS_LABEL, whenLabel } from "@/lib/format";
import { theme } from "@/lib/theme";

type Row = {
  id: string;
  status: string;
  reservation_time: string;
  party_size: number;
  customer_verified_visit: boolean | null;
  venue: { name: string; city: string } | null;
  table: { table_number: string } | null;
};

const TONE: Record<string, string> = {
  confirmed: "#2563eb",
  seated: "#059669",
  completed: "#64748b",
  no_show: "#e11d48",
  cancelled: "#64748b",
};

export default function BookingsScreen() {
  const router = useRouter();
  const { session, ready } = useAuth();
  const [rows, setRows] = useState<Row[]>([]);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const { data, error: loadError } = await supabase
      .from("reservations")
      .select("id, status, reservation_time, party_size, customer_verified_visit, venue:venues(name, city), table:floor_tables(table_number)")
      .order("reservation_time", { ascending: false })
      .limit(50);
    if (loadError) setError(loadError.message);
    setRows((data as unknown as Row[]) ?? []);
  }, []);

  useFocusEffect(
    useCallback(() => {
      if (session) void load();
    }, [load, session]),
  );

  if (ready && !session) {
    return (
      <View style={{ flex: 1, padding: 24, justifyContent: "center", gap: 12 }}>
        <Text style={{ fontSize: 28, fontWeight: "800", color: theme.ink }}>Bookings</Text>
        <Text style={{ color: theme.muted, fontSize: 16, lineHeight: 22 }}>
          You can look around without an account. Sign in to see the tables you have booked.
        </Text>
        <SmoothPress
          onPress={() => router.push("/login")}
          style={{ backgroundColor: theme.brand, borderRadius: 14, paddingVertical: 14, alignItems: "center" }}
        >
          <Text style={{ color: "white", fontWeight: "700" }}>Sign in</Text>
        </SmoothPress>
      </View>
    );
  }

  async function signOut() {
    await supabase.auth.signOut();
  }

  return (
    <Animated.FlatList
      data={rows}
      keyExtractor={(item) => item.id}
      scrollEventThrottle={16}
      contentContainerStyle={{ padding: 16, gap: 10, paddingBottom: 120 }}
      ListHeaderComponent={
        <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
          <Text style={{ fontSize: 28, fontWeight: "800", color: theme.ink }}>Bookings</Text>
          <SmoothPress onPress={() => void signOut()}>
            <Text style={{ color: theme.brand, fontWeight: "700" }}>Sign out</Text>
          </SmoothPress>
        </View>
      }
      ListEmptyComponent={<Text style={{ color: theme.muted }}>{error ?? "No bookings yet."}</Text>}
      renderItem={({ item, index }) => {
        const disputed = item.status === "no_show" && item.customer_verified_visit === true;
        return (
          <Animated.View entering={FadeInDown.duration(420).delay(Math.min(index, 8) * 40)}>
          <SmoothPress
            onPress={() => router.push(`/booking/${item.id}`)}
            style={{ backgroundColor: "white", borderRadius: 16, padding: 14, borderWidth: 1, borderColor: theme.line, gap: 4 }}
          >
            <Text style={{ fontSize: 17, fontWeight: "800", color: theme.ink }}>{item.venue?.name ?? "Venue"}</Text>
            <Text style={{ color: theme.muted }}>
              {whenLabel(item.reservation_time)} · Table {item.table?.table_number ?? "—"} · {item.party_size} guests
            </Text>
            <Text style={{ color: disputed ? theme.amber : (TONE[item.status] ?? theme.muted), fontWeight: "700", marginTop: 4 }}>
              {disputed ? "No-show · disputed" : (STATUS_LABEL[item.status] ?? item.status)}
            </Text>
          </SmoothPress>
          </Animated.View>
        );
      }}
    />
  );
}
