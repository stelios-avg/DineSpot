import { Tabs } from "expo-router";
import { SymbolView } from "expo-symbols";
import { View } from "react-native";
import { theme } from "@/lib/theme";
import { BillBanner } from "@/components/BillBanner";

export default function TabLayout() {
  return (
    <View style={{ flex: 1 }}>
      <Tabs
        screenOptions={{
          headerStyle: { backgroundColor: theme.paper },
          headerShadowVisible: false,
          headerTintColor: theme.ink,
          tabBarActiveTintColor: theme.brand,
          tabBarInactiveTintColor: theme.muted,
          tabBarStyle: { backgroundColor: "white", borderTopColor: theme.line },
        }}
      >
        <Tabs.Screen
          name="index"
          options={{
            title: "Explore",
            tabBarIcon: ({ color }) => (
              <SymbolView name={{ ios: "magnifyingglass", android: "search", web: "search" }} tintColor={color} size={24} />
            ),
          }}
        />
        <Tabs.Screen
          name="bookings"
          options={{
            title: "Bookings",
            tabBarIcon: ({ color }) => (
              <SymbolView name={{ ios: "calendar", android: "calendar_month", web: "calendar_today" }} tintColor={color} size={24} />
            ),
          }}
        />
      </Tabs>
      <BillBanner />
    </View>
  );
}
