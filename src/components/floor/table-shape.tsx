import type { FloorTable } from "@/lib/types";

export type TableVisualStatus = "available" | "reserved" | "occupied" | "neutral" | "muted";

export const STATUS_PALETTE: Record<
  TableVisualStatus,
  { fill: string; stroke: string; text: string; chair: string; label: string }
> = {
  available: { fill: "#d1fae5", stroke: "#10b981", text: "#065f46", chair: "#6ee7b7", label: "Available" },
  reserved: { fill: "#fef3c7", stroke: "#f59e0b", text: "#92400e", chair: "#fcd34d", label: "Reserved" },
  occupied: { fill: "#ffe4e6", stroke: "#f43f5e", text: "#9f1239", chair: "#fda4af", label: "Occupied" },
  neutral: { fill: "#ffffff", stroke: "#64748b", text: "#0f172a", chair: "#cbd5e1", label: "" },
  muted: { fill: "#f8fafc", stroke: "#cbd5e1", text: "#94a3b8", chair: "#e2e8f0", label: "Too small" },
};

type Geometry = Pick<FloorTable, "shape" | "width" | "height" | "capacity">;
type Chair = { x: number; y: number; angle: number };

const CHAIR_GAP = 9;

/** Chair positions around a table centred on the origin. */
export function chairPositions({ shape, width, height, capacity }: Geometry): Chair[] {
  const chairs: Chair[] = [];

  if (shape === "round") {
    const radius = width / 2 + CHAIR_GAP;
    for (let i = 0; i < capacity; i += 1) {
      const angle = (i / capacity) * Math.PI * 2 - Math.PI / 2;
      chairs.push({
        x: Math.cos(angle) * radius,
        y: Math.sin(angle) * radius,
        angle: (angle * 180) / Math.PI + 90,
      });
    }
    return chairs;
  }

  // Rectangular tables seat guests along the long sides, plus the two ends when it gets busy.
  const isSquare = width === height;
  let ends = 0;
  if (capacity >= 5) ends = 2;
  else if (isSquare && capacity === 4) ends = 2;
  else if (isSquare && capacity === 3) ends = 1;

  const alongSides = capacity - ends;
  const top = Math.ceil(alongSides / 2);
  const bottom = alongSides - top;

  for (let i = 0; i < top; i += 1) {
    chairs.push({ x: -width / 2 + (width * (i + 1)) / (top + 1), y: -height / 2 - CHAIR_GAP, angle: 0 });
  }
  for (let i = 0; i < bottom; i += 1) {
    chairs.push({ x: -width / 2 + (width * (i + 1)) / (bottom + 1), y: height / 2 + CHAIR_GAP, angle: 0 });
  }
  if (ends >= 1) chairs.push({ x: -width / 2 - CHAIR_GAP, y: 0, angle: 90 });
  if (ends >= 2) chairs.push({ x: width / 2 + CHAIR_GAP, y: 0, angle: 90 });
  return chairs;
}

export function TableShape({
  table,
  status,
  selected = false,
  caption,
}: {
  table: Pick<FloorTable, "shape" | "width" | "height" | "capacity" | "rotation" | "table_number">;
  status: TableVisualStatus;
  selected?: boolean;
  caption?: string | null;
}) {
  const colors = STATUS_PALETTE[status];
  const { width, height, shape } = table;
  const fontSize = Math.max(15, Math.min(24, Math.min(width, height) * 0.26));

  return (
    <g>
      <g transform={`rotate(${table.rotation})`}>
        {chairPositions(table).map((chair, index) => (
          <rect
            key={index}
            x={chair.x - 11}
            y={chair.y - 4.5}
            width={22}
            height={9}
            rx={4.5}
            fill={colors.chair}
            transform={`rotate(${chair.angle} ${chair.x} ${chair.y})`}
          />
        ))}
        {selected &&
          (shape === "round" ? (
            <circle r={width / 2 + 5} fill="none" stroke="#4f46e5" strokeOpacity={0.3} strokeWidth={9} />
          ) : (
            <rect
              x={-width / 2 - 5}
              y={-height / 2 - 5}
              width={width + 10}
              height={height + 10}
              rx={19}
              fill="none"
              stroke="#4f46e5"
              strokeOpacity={0.3}
              strokeWidth={9}
            />
          ))}
        {shape === "round" ? (
          <circle
            r={width / 2}
            fill={colors.fill}
            stroke={selected ? "#4f46e5" : colors.stroke}
            strokeWidth={selected ? 4 : 2.5}
            strokeDasharray={status === "muted" ? "7 6" : undefined}
          />
        ) : (
          <rect
            x={-width / 2}
            y={-height / 2}
            width={width}
            height={height}
            rx={14}
            fill={colors.fill}
            stroke={selected ? "#4f46e5" : colors.stroke}
            strokeWidth={selected ? 4 : 2.5}
            strokeDasharray={status === "muted" ? "7 6" : undefined}
          />
        )}
      </g>
      <text
        textAnchor="middle"
        y={caption ? -3 : fontSize * 0.1}
        fontSize={fontSize}
        fontWeight={700}
        fill={colors.text}
        style={{ pointerEvents: "none" }}
      >
        {table.table_number}
      </text>
      <text
        textAnchor="middle"
        y={caption ? fontSize * 0.75 : fontSize * 0.95}
        fontSize={Math.max(11, fontSize * 0.55)}
        fontWeight={500}
        fill={colors.text}
        opacity={0.75}
        style={{ pointerEvents: "none" }}
      >
        {caption ?? `${table.capacity} seats`}
      </text>
    </g>
  );
}
