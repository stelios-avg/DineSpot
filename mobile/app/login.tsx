import { useEffect, useState } from "react";
import { Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { supabase, supabaseConfigError } from "@/lib/supabase";
import { useAuth } from "@/lib/auth";
import { theme } from "@/lib/theme";

const DEMOS = [
  { label: "Guest", email: "maria@demo.dinespot.app", detail: "Books a table and pays the bill" },
  { label: "Venue", email: "owner@demo.dinespot.app", detail: "Ammos Seaside Kitchen" },
  { label: "Platform", email: "admin@demo.dinespot.app", detail: "Every venue, on the web" },
];

export default function LoginScreen() {
  const { session, ready } = useAuth();
  const router = useRouter();
  const { next } = useLocalSearchParams<{ next?: string }>();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(supabaseConfigError);
  const [pending, setPending] = useState(false);

  useEffect(() => {
    if (!ready || !session) return;
    const destination = typeof next === "string" && next.startsWith("/") ? next : "/(tabs)";
    router.replace(destination as "/(tabs)");
  }, [ready, session, next, router]);

  async function signIn() {
    setPending(true);
    setError(null);
    const { error: signInError } = await supabase.auth.signInWithPassword({
      email: email.trim(),
      password,
    });
    setPending(false);
    if (signInError) setError("That email and password don't match.");
  }

  return (
    <ScrollView contentContainerStyle={{ padding: 24, paddingTop: 72, gap: 16 }} keyboardShouldPersistTaps="handled">
      <View
        style={{
          width: 56,
          height: 56,
          borderRadius: 16,
          backgroundColor: theme.brand,
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <Text style={{ color: "white", fontSize: 26, fontWeight: "800" }}>D</Text>
      </View>
      <Text style={{ fontSize: 32, fontWeight: "800", color: theme.ink }}>DineSpot</Text>
      <Text style={{ color: theme.muted, fontSize: 16, lineHeight: 22 }}>
        Browsing is open. Sign in only when you want to book a table or pay a bill.
      </Text>

      <Text style={{ marginTop: 8, fontWeight: "600", color: theme.ink }}>Email</Text>
      <TextInput
        autoCapitalize="none"
        autoComplete="email"
        keyboardType="email-address"
        value={email}
        onChangeText={setEmail}
        style={inputStyle}
      />
      <Text style={{ fontWeight: "600", color: theme.ink }}>Password</Text>
      <TextInput secureTextEntry value={password} onChangeText={setPassword} style={inputStyle} />
      {error ? <Text style={{ color: theme.red }}>{error}</Text> : null}
      <Pressable
        onPress={() => void signIn()}
        disabled={pending || !email || !password}
        style={{
          backgroundColor: theme.brand,
          borderRadius: 14,
          paddingVertical: 14,
          alignItems: "center",
          opacity: pending || !email || !password ? 0.5 : 1,
        }}
      >
        <Text style={{ color: "white", fontWeight: "700", fontSize: 16 }}>{pending ? "Signing in…" : "Sign in"}</Text>
      </Pressable>
      <Pressable
        onPress={() => (router.canGoBack() ? router.back() : router.replace("/(tabs)"))}
        style={{ alignItems: "center", paddingVertical: 8 }}
      >
        <Text style={{ color: theme.brand, fontWeight: "700" }}>Continue without an account</Text>
      </Pressable>

      <Text style={{ marginTop: 12, fontWeight: "700", color: theme.ink }}>Demo accounts</Text>
      <Text style={{ color: theme.muted, fontSize: 13 }}>Choosing one fills the email. Then enter your demo password.</Text>
      {DEMOS.map((account) => (
        <Pressable
          key={account.email}
          onPress={() => setEmail(account.email)}
          style={{
            borderWidth: 1,
            borderColor: theme.line,
            borderRadius: 14,
            padding: 12,
            backgroundColor: "white",
          }}
        >
          <Text style={{ fontWeight: "700", color: theme.ink }}>{account.label}</Text>
          <Text style={{ color: theme.muted, marginTop: 2 }}>{account.detail}</Text>
        </Pressable>
      ))}
    </ScrollView>
  );
}

const inputStyle = {
  backgroundColor: "white",
  borderWidth: 1,
  borderColor: theme.line,
  borderRadius: 14,
  paddingHorizontal: 14,
  paddingVertical: 12,
  fontSize: 16,
  color: theme.ink,
};
