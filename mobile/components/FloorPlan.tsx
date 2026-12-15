import { ScrollView, Text as RNText, View } from "react-native";
import Svg, { G, Rect } from "react-native-svg";
import { tableFitsParty } from "@/lib/booking-rules";

export type FloorTable = {
  id: string;
  table_number: string;
  capacity: number;
  pos_x: number;
  pos_y: number;
  width: number;
  height: number;
  rotation: number;
  shape: string;
  zone: string;
};

export type TableStatus = "available" | "reserved" | "occupied";

const FILL: Record<string, { fill: string; stroke: string; text: string }> = {
  available: { fill: "#d1fae5", stroke: "#059669", text: "#065f46" },
  reserved: { fill: "#fef3c7", stroke: "#d97706", text: "#92400e" },
  occupied: { fill: "#ffe4e6", stroke: "#e11d48", text: "#9f1239" },
  muted: { fill: "#f1f5f9", stroke: "#cbd5e1", text: "#94a3b8" },
};

function fit(tables: FloorTable[]) {
  if (tables.length === 0) return { x: 0, y: 0, width: 1000, height: 700 };
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const table of tables) {
    const pad = Math.max(table.width, table.height) / 2 + 28;
    minX = Math.min(minX, table.pos_x - pad);
    minY = Math.min(minY, table.pos_y - pad);
    maxX = Math.max(maxX, table.pos_x + pad);
    maxY = Math.max(maxY, table.pos_y + pad);
  }
  return { x: minX, y: minY, width: Math.max(120, maxX - minX), height: Math.max(120, maxY - minY) };
}

export function FloorPlan({
  tables,
  statusOf,
  party,
  selectedId,
  onSelect,
}: {
  tables: FloorTable[];
  statusOf: (table: FloorTable) => TableStatus | "muted";
  party: number;
  selectedId: string | null;
  onSelect: (table: FloorTable) => void;
}) {
  const box = fit(tables);
  const scale = 0.7;
  const width = Math.round(box.width * scale);
  const height = Math.round(box.height * scale);

  return (
    <View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ borderRadius: 16 }}>
        <View style={{ width, height }}>
          <Svg width={width} height={height} viewBox={`${box.x} ${box.y} ${box.width} ${box.height}`}>
          <Rect x={box.x} y={box.y} width={box.width} height={box.height} fill="#f8fafc" />
          {tables.map((table) => {
            const tone = statusOf(table);
            const colors = FILL[tone] ?? FILL.muted;
            const selected = table.id === selectedId;
            const tappable = tone === "available" && tableFitsParty(table.capacity, party);
            return (
              <G
                key={table.id}
                transform={`rotate(${table.rotation} ${table.pos_x} ${table.pos_y})`}
                onPress={() => tappable && onSelect(table)}
              >
                <Rect
                  x={table.pos_x - table.width / 2}
                  y={table.pos_y - table.height / 2}
                  width={table.width}
                  height={table.height}
                  rx={table.shape === "round" ? table.width / 2 : 14}
                  fill={colors.fill}
                  stroke={selected ? "#f85030" : colors.stroke}
                  strokeWidth={selected ? 6 : 3}
                />
              </G>
            );
          })}
          </Svg>
          <View pointerEvents="none" style={{ position: "absolute", left: 0, top: 0, width, height }}>
          {tables.map((table) => {
            const tone = statusOf(table);
            const colors = FILL[tone] ?? FILL.muted;
            const labelWidth = Math.max(44, table.width * scale);
            const labelHeight = Math.max(36, table.height * scale);
            return (
              <View
                key={table.id}
                style={{
                  position: "absolute",
                  left: (table.pos_x - box.x) * scale - labelWidth / 2,
                  top: (table.pos_y - box.y) * scale - labelHeight / 2,
                  width: labelWidth,
                  height: labelHeight,
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <RNText style={{ color: colors.text, fontSize: 16, fontWeight: "700" }}>{table.table_number}</RNText>
                <RNText style={{ color: colors.text, fontSize: 11, fontWeight: "600" }}>{table.capacity} seats</RNText>
              </View>
            );
          })}
          </View>
        </View>
      </ScrollView>
      <RNText style={{ marginTop: 8, textAlign: "center", color: "#64748b", fontSize: 12 }}>
        Swipe the map sideways to see every table
      </RNText>
    </View>
  );
}
