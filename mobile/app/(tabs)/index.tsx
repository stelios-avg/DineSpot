import { useEffect, useState } from "react";
import { Dimensions, Image, ScrollView, Text, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import Animated, {
  Extrapolation,
  FadeInDown,
  FadeInRight,
  interpolate,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useSharedValue,
} from "react-native-reanimated";
import { SmoothPress } from "@/components/SmoothPress";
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
const CATEGORIES: { label: string; emoji: string; value: string | null }[] = [
  { label: "All", emoji: "✨", value: null },
  { label: "Seafood", emoji: "🐟", value: "Seafood" },
  { label: "Mediterranean", emoji: "🥗", value: "Mediterranean" },
  { label: "Italian", emoji: "🍝", value: "Italian" },
  { label: "Steak", emoji: "🥩", value: "Steakhouse" },
  { label: "Asian", emoji: "🍜", value: "Asian" },
  { label: "Meze", emoji: "🫒", value: "Meze" },
  { label: "Cafe", emoji: "☕", value: "Cafe & Brunch" },
  { label: "Bar", emoji: "🍸", value: "Bar & Cocktails" },
];

const screenWidth = Dimensions.get("window").width;
const bannerWidth = screenWidth - 32;

export default function ExploreScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { session } = useAuth();
  const today = new Date();
  const days = [0, 1, 2].map((offset) => addDays(today, offset));
  const [query, setQuery] = useState("");
  const [day, setDay] = useState(0);
  const [time, setTime] = useState("19:00");
  const [party, setParty] = useState(2);
  const [category, setCategory] = useState<string | null>(null);
  const [featured, setFeatured] = useState<Venue[]>([]);
  const [venues, setVenues] = useState<Venue[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const scrollY = useSharedValue(0);
  const onScroll = useAnimatedScrollHandler((event) => {
    scrollY.value = event.contentOffset.y;
  });
  const bannerMotion = useAnimatedStyle(() => ({
    transform: [
      { translateY: scrollY.value * 0.16 },
      { scale: interpolate(scrollY.value, [-30, 0, 200], [1.03, 1, 0.95], Extrapolation.CLAMP) },
    ],
  }));

  async function search(options?: { nextDay?: number; nextTime?: string; nextParty?: number; nextQuery?: string; nextCategory?: string | null }) {
    const nextDay = options?.nextDay ?? day;
    const nextTime = options?.nextTime ?? time;
    const nextParty = options?.nextParty ?? party;
    const nextQuery = options?.nextQuery ?? query;
    const nextCategory = options?.nextCategory === undefined ? category : options.nextCategory;
    setPending(true);
    setError(null);
    const { data, error: searchError } = await supabase.rpc("search_venues", {
      p_date: isoDate(days[nextDay]),
      p_time: `${nextTime}:00`,
      p_party_size: nextParty,
      p_query: nextQuery.trim() || null,
      p_category: nextCategory,
    });
    setPending(false);
    if (searchError) {
      setError(searchError.message);
      return;
    }
    const rows = (data as Venue[]) ?? [];
    setVenues(rows);
    if (!nextCategory && !nextQuery.trim()) setFeatured(rows.slice(0, 4));
  }

  useEffect(() => {
    void search();
    // Load tonight's tables once, when the screen opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function openVenue(item: Venue) {
    router.push({
      pathname: "/venue/[id]",
      params: { id: item.id, date: isoDate(days[day]), time, party: String(party), name: item.name },
    });
  }

  return (
    <Animated.FlatList
      data={venues ?? []}
      keyExtractor={(item) => item.id}
      onScroll={onScroll}
      scrollEventThrottle={16}
      decelerationRate="normal"
      contentContainerStyle={{ paddingBottom: 120, paddingTop: insets.top, gap: 12 }}
      ListHeaderComponent={
        <View style={{ gap: 16, marginBottom: 8 }}>
          <View style={{ paddingHorizontal: 16, paddingTop: 8, flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
            <Image
              source={require("../../assets/images/logo.png")}
              accessibilityLabel="DineSpot"
              style={{ width: 132, height: 122 }}
              resizeMode="contain"
            />
            {!session ? (
              <SmoothPress onPress={() => router.push("/login")}>
                <Text style={{ color: theme.brand, fontWeight: "700" }}>Sign in</Text>
              </SmoothPress>
            ) : null}
          </View>

          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 16, gap: 14 }}>
            {CATEGORIES.map((item, index) => {
              const selected = category === item.value;
              return (
                <Animated.View key={item.label} entering={FadeInRight.duration(380).delay(index * 35)}>
                <SmoothPress
                  onPress={() => {
                    setCategory(item.value);
                    void search({ nextCategory: item.value });
                  }}
                  style={{ width: 72, alignItems: "center", gap: 6 }}
                >
                  <View
                    style={{
                      width: 64,
                      height: 64,
                      borderRadius: 18,
                      alignItems: "center",
                      justifyContent: "center",
                      backgroundColor: selected ? "#ffe0d8" : "#f1f5f9",
                      borderWidth: selected ? 2 : 0,
                      borderColor: theme.brand,
                    }}
                  >
                    <Text style={{ fontSize: 28 }}>{item.emoji}</Text>
                  </View>
                  <Text style={{ fontSize: 12, fontWeight: "600", color: selected ? theme.brand : theme.ink, textAlign: "center" }}>
                    {item.label}
                  </Text>
                </SmoothPress>
                </Animated.View>
              );
            })}
          </ScrollView>

          <Animated.View entering={FadeInDown.duration(520)} style={bannerMotion}>
          <ScrollView
            horizontal
            pagingEnabled
            showsHorizontalScrollIndicator={false}
            decelerationRate="fast"
            snapToInterval={bannerWidth + 12}
            contentContainerStyle={{ paddingHorizontal: 16, gap: 12 }}
          >
            <View style={{ width: bannerWidth, height: 188, borderRadius: 22, overflow: "hidden", backgroundColor: theme.brand }}>
              <View style={{ position: "absolute", right: -20, top: -10, width: 140, height: 220, backgroundColor: "#08b0d0", borderTopLeftRadius: 80 }} />
              <View style={{ flex: 1, padding: 20, justifyContent: "flex-end" }}>
                <Text style={{ color: "white", fontSize: 26, fontWeight: "800", lineHeight: 30 }}>Book the exact{"\n"}table you want</Text>
                <Text style={{ color: "white", marginTop: 8, fontWeight: "600" }}>Free to reserve. Pay from your phone.</Text>
              </View>
            </View>
            {featured.map((item) => {
              const [from, to] = cover[item.category] ?? ["#94a3b8", "#475569"];
              return (
                <SmoothPress
                  key={item.id}
                  onPress={() => openVenue(item)}
                  style={{ width: bannerWidth, height: 188, borderRadius: 22, overflow: "hidden", backgroundColor: to }}
                >
                  <View style={{ position: "absolute", left: 0, right: 0, top: 0, bottom: 0, backgroundColor: from, opacity: 0.88 }} />
                  <Text style={{ position: "absolute", right: 16, bottom: -18, color: "white", fontSize: 92, fontWeight: "900", opacity: 0.18 }}>
                    {item.name.slice(0, 1)}
                  </Text>
                  <View style={{ flex: 1, padding: 20, justifyContent: "flex-end" }}>
                    <Text style={{ color: "white", fontSize: 13, fontWeight: "700" }}>{item.category} · {item.city}</Text>
                    <Text style={{ color: "white", fontSize: 26, fontWeight: "800", marginTop: 4 }}>{item.name}</Text>
                    <Text style={{ color: "white", marginTop: 6, fontWeight: "600" }}>{item.available_tables} tables free tonight</Text>
                  </View>
                </SmoothPress>
              );
            })}
          </ScrollView>
          </Animated.View>

          <View style={{ paddingHorizontal: 16, gap: 10 }}>
            <TextInput
              placeholder="Restaurant or cuisine"
              placeholderTextColor={theme.muted}
              value={query}
              onChangeText={setQuery}
              onSubmitEditing={() => void search()}
              style={field}
            />
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
              {days.map((date, index) => (
                <Chip
                  key={isoDate(date)}
                  label={dayLabel(date, today)}
                  on={day === index}
                  onPress={() => {
                    setDay(index);
                    void search({ nextDay: index });
                  }}
                />
              ))}
              {TIMES.map((slot) => (
                <Chip
                  key={slot}
                  label={slot}
                  on={time === slot}
                  onPress={() => {
                    setTime(slot);
                    void search({ nextTime: slot });
                  }}
                />
              ))}
            </ScrollView>
            <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
              <Text style={{ fontWeight: "700", color: theme.ink }}>{party} guests</Text>
              <View style={{ flexDirection: "row", gap: 8 }}>
                <Step
                  label="−"
                  onPress={() => {
                    const nextParty = Math.max(1, party - 1);
                    setParty(nextParty);
                    void search({ nextParty });
                  }}
                />
                <Step
                  label="+"
                  onPress={() => {
                    const nextParty = Math.min(12, party + 1);
                    setParty(nextParty);
                    void search({ nextParty });
                  }}
                />
              </View>
            </View>
            {error ? <Text style={{ color: theme.red }}>{error}</Text> : null}
            <Text style={{ fontSize: 20, fontWeight: "800", color: theme.ink, marginTop: 4 }}>
              {pending ? "Looking…" : category ? category : "Restaurants"}
            </Text>
          </View>
        </View>
      }
      renderItem={({ item, index }) => {
        const [from, to] = cover[item.category] ?? ["#94a3b8", "#475569"];
        return (
          <Animated.View entering={FadeInDown.duration(420).delay(Math.min(index, 8) * 45)}>
          <SmoothPress
            onPress={() => openVenue(item)}
            style={{ marginHorizontal: 16, backgroundColor: "white", borderRadius: 18, overflow: "hidden", borderWidth: 1, borderColor: theme.line }}
          >
            <View style={{ height: 120, backgroundColor: to }}>
              <View style={{ position: "absolute", left: 0, right: 0, top: 0, bottom: 0, backgroundColor: from, opacity: 0.85 }} />
            </View>
            <View style={{ padding: 14, gap: 4 }}>
              <Text style={{ fontSize: 18, fontWeight: "800", color: theme.ink }}>{item.name}</Text>
              <Text style={{ color: theme.muted }}>
                {item.category} · {item.city}
              </Text>
              <Text style={{ color: theme.green, fontWeight: "700", marginTop: 4 }}>{item.available_tables} tables free</Text>
            </View>
          </SmoothPress>
          </Animated.View>
        );
      }}
      ListEmptyComponent={
        venues ? <Text style={{ color: theme.muted, paddingHorizontal: 16 }}>No venues match that search.</Text> : undefined
      }
    />
  );
}

function Chip({ label, on, onPress }: { label: string; on: boolean; onPress: () => void }) {
  return (
    <SmoothPress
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
    </SmoothPress>
  );
}

function Step({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <SmoothPress
      onPress={onPress}
      style={{ width: 40, height: 40, borderRadius: 12, backgroundColor: "#e2e8f0", alignItems: "center", justifyContent: "center" }}
    >
      <Text style={{ fontSize: 20, fontWeight: "700", color: theme.ink }}>{label}</Text>
    </SmoothPress>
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
