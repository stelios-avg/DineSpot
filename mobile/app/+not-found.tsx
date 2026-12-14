import { Link, Stack } from "expo-router";
import { Text, View } from "react-native";
import { theme } from "@/lib/theme";

export default function NotFoundScreen() {
  return (
    <>
      <Stack.Screen options={{ title: "Not found" }} />
      <View style={{ flex: 1, alignItems: "center", justifyContent: "center", gap: 12 }}>
        <Text style={{ fontSize: 18, fontWeight: "700", color: theme.ink }}>This screen doesn't exist.</Text>
        <Link href="/(tabs)">
          <Text style={{ color: theme.brand, fontWeight: "700" }}>Go home</Text>
        </Link>
      </View>
    </>
  );
}
