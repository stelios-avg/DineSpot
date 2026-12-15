import { useMemo, useState } from "react";
import { ScrollView, Text, View } from "react-native";
import { SmoothPress } from "@/components/SmoothPress";
import { isoDate } from "@/lib/format";
import { theme } from "@/lib/theme";

const WEEKDAYS = ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"];

function monthCells(year: number, month: number): (string | null)[] {
  const first = new Date(year, month, 1);
  const lead = (first.getDay() + 6) % 7;
  const count = new Date(year, month + 1, 0).getDate();
  const cells: (string | null)[] = Array.from({ length: lead }, () => null);
  for (let day = 1; day <= count; day += 1) cells.push(isoDate(new Date(year, month, day)));
  while (cells.length % 7 !== 0) cells.push(null);
  return cells;
}

export function bookingTimes(opensAt: string, closesAt: string): string[] {
  const toMinutes = (value: string) => {
    const [hour, minute] = value.slice(0, 5).split(":").map(Number);
    return hour * 60 + minute;
  };
  let open = toMinutes(opensAt);
  let close = toMinutes(closesAt);
  if (close <= open) close += 24 * 60;
  const slots: string[] = [];
  for (let minute = open; minute <= close - 30; minute += 30) {
    const hour = Math.floor(minute / 60) % 24;
    slots.push(`${String(hour).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`);
  }
  return slots;
}

export function BookingWhen({
  date,
  time,
  opensAt,
  closesAt,
  onChange,
}: {
  date: string;
  time: string;
  opensAt: string;
  closesAt: string;
  onChange: (next: { date?: string; time?: string }) => void;
}) {
  const today = isoDate(new Date());
  const initial = new Date(`${date}T12:00:00`);
  const [cursor, setCursor] = useState({ year: initial.getFullYear(), month: initial.getMonth() });
  const cells = useMemo(() => monthCells(cursor.year, cursor.month), [cursor.year, cursor.month]);
  const title = new Date(cursor.year, cursor.month, 1).toLocaleDateString("en-GB", { month: "long", year: "numeric" });
  const nowMinutes = new Date().getHours() * 60 + new Date().getMinutes();
  const times = bookingTimes(opensAt, closesAt);

  return (
    <View style={{ backgroundColor: "white", borderRadius: 18, padding: 14, gap: 12, borderWidth: 1, borderColor: theme.line }}>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
        <SmoothPress
          onPress={() => setCursor((current) => ({ year: current.month === 0 ? current.year - 1 : current.year, month: current.month === 0 ? 11 : current.month - 1 }))}
          style={arrow}
        >
          <Text style={{ fontSize: 18, fontWeight: "700", color: theme.ink }}>‹</Text>
        </SmoothPress>
        <Text style={{ fontSize: 16, fontWeight: "800", color: theme.ink }}>{title}</Text>
        <SmoothPress
          onPress={() => setCursor((current) => ({ year: current.month === 11 ? current.year + 1 : current.year, month: current.month === 11 ? 0 : current.month + 1 }))}
          style={arrow}
        >
          <Text style={{ fontSize: 18, fontWeight: "700", color: theme.ink }}>›</Text>
        </SmoothPress>
      </View>
      <View style={{ flexDirection: "row" }}>
        {WEEKDAYS.map((day) => (
          <Text key={day} style={{ flex: 1, textAlign: "center", color: theme.muted, fontSize: 12, fontWeight: "700" }}>
            {day}
          </Text>
        ))}
      </View>
      <View style={{ flexDirection: "row", flexWrap: "wrap" }}>
        {cells.map((day, index) => {
          if (!day) return <View key={`empty-${index}`} style={{ width: "14.28%", height: 40 }} />;
          const past = day < today;
          const selected = day === date;
          return (
            <SmoothPress
              key={day}
              disabled={past}
              onPress={() => onChange({ date: day })}
              style={{ width: "14.28%", height: 40, alignItems: "center", justifyContent: "center" }}
            >
              <View
                style={{
                  width: 34,
                  height: 34,
                  borderRadius: 17,
                  alignItems: "center",
                  justifyContent: "center",
                  backgroundColor: selected ? theme.brand : "transparent",
                  borderWidth: day === today && !selected ? 1 : 0,
                  borderColor: theme.brand,
                }}
              >
                <Text style={{ fontWeight: "700", color: past ? "#cbd5e1" : selected ? "white" : theme.ink }}>{Number(day.slice(8))}</Text>
              </View>
            </SmoothPress>
          );
        })}
      </View>
      <Text style={{ fontWeight: "800", color: theme.ink }}>Time</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
        {times.map((slot) => {
          const past = date === today && Number(slot.slice(0, 2)) * 60 + Number(slot.slice(3)) <= nowMinutes;
          const selected = slot === time;
          return (
            <SmoothPress
              key={slot}
              disabled={past}
              onPress={() => onChange({ time: slot })}
              style={{
                paddingHorizontal: 14,
                paddingVertical: 8,
                borderRadius: 999,
                backgroundColor: selected ? theme.ink : "white",
                borderWidth: 1,
                borderColor: selected ? theme.ink : theme.line,
                opacity: past ? 0.35 : 1,
              }}
            >
              <Text style={{ color: selected ? "white" : theme.ink, fontWeight: "700" }}>{slot}</Text>
            </SmoothPress>
          );
        })}
      </ScrollView>
    </View>
  );
}

const arrow = {
  width: 36,
  height: 36,
  borderRadius: 12,
  backgroundColor: "#f1f5f9",
  alignItems: "center" as const,
  justifyContent: "center" as const,
};
