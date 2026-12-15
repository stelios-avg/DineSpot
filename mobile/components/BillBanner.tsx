import { useCallback, useEffect, useState } from "react";
import { Text, View } from "react-native";
import Animated, { FadeInUp } from "react-native-reanimated";
import { SmoothPress } from "@/components/SmoothPress";
import { useRouter } from "expo-router";
import { supabase } from "@/lib/supabase";
import { euros } from "@/lib/format";
import { theme } from "@/lib/theme";
import { useAuth } from "@/lib/auth";

type Bill = { transaction_id: string; reservation_id: string; bill_amount: number; status: string };

export function BillBanner() {
  const { session } = useAuth();
  const router = useRouter();
  const [bill, setBill] = useState<Bill | null>(null);

  const load = useCallback(async () => {
    if (!session) return;
    const { data } = await supabase.rpc("get_my_bills");
    const open = (data as Bill[] | null)?.find((item) => item.status === "requested") ?? null;
    setBill(open);
  }, [session]);

  useEffect(() => {
    void load();
    const timer = setInterval(() => void load(), 4000);
    return () => clearInterval(timer);
  }, [load]);

  if (!bill) return null;

  return (
    <Animated.View
      entering={FadeInUp.duration(420)}
      style={{ position: "absolute", left: 16, right: 16, bottom: 88, zIndex: 20 }}
    >
    <SmoothPress
      onPress={() => router.push(`/booking/${bill.reservation_id}`)}
      style={{
        backgroundColor: theme.ink,
        borderRadius: 18,
        padding: 14,
        flexDirection: "row",
        alignItems: "center",
        gap: 12,
      }}
    >
      <View style={{ flex: 1 }}>
        <Text style={{ color: "white", fontWeight: "700" }}>Your bill is ready</Text>
        <Text style={{ color: "#cbd5e1", marginTop: 2 }}>{euros(bill.bill_amount)} · tap to pay</Text>
      </View>
      <View style={{ backgroundColor: "white", borderRadius: 10, paddingHorizontal: 12, paddingVertical: 8 }}>
        <Text style={{ fontWeight: "700", color: theme.ink }}>Pay</Text>
      </View>
    </SmoothPress>
    </Animated.View>
  );
}
