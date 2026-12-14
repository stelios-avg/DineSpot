import type { FloorTable } from "@/lib/types";

export const CANVAS_WIDTH = 1000;
export const CANVAS_HEIGHT = 700;

export type Footprint = Pick<FloorTable, "pos_x" | "pos_y" | "width" | "height" | "rotation" | "shape">;

/** Room for chairs and for a waiter to pass between two tables. */
export const COMFORT_GAP = 36;

type Point = { x: number; y: number };

const isRound = (table: Footprint) => table.shape === "round";

function corners(table: Footprint, grow: number): Point[] {
  const angle = (table.rotation * Math.PI) / 180;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const halfWidth = table.width / 2 + grow;
  const halfHeight = table.height / 2 + grow;
  return [
    [-halfWidth, -halfHeight],
    [halfWidth, -halfHeight],
    [halfWidth, halfHeight],
    [-halfWidth, halfHeight],
  ].map(([x, y]) => ({ x: table.pos_x + x * cos - y * sin, y: table.pos_y + x * sin + y * cos }));
}

function project(points: Point[], axis: Point): [number, number] {
  const values = points.map((point) => point.x * axis.x + point.y * axis.y);
  return [Math.min(...values), Math.max(...values)];
}

function rectanglesOverlap(a: Footprint, b: Footprint, gap: number): boolean {
  const first = corners(a, gap / 2);
  const second = corners(b, gap / 2);
  // Separating axis theorem: two convex shapes are apart if some edge normal separates them.
  for (const shape of [first, second]) {
    for (let i = 0; i < 2; i += 1) {
      const axis = { x: shape[i + 1].y - shape[i].y, y: shape[i].x - shape[i + 1].x };
      const [minA, maxA] = project(first, axis);
      const [minB, maxB] = project(second, axis);
      if (maxA <= minB || maxB <= minA) return false;
    }
  }
  return true;
}

function circleOverlapsRectangle(circle: Footprint, rectangle: Footprint, gap: number): boolean {
  const angle = (-rectangle.rotation * Math.PI) / 180;
  const dx = circle.pos_x - rectangle.pos_x;
  const dy = circle.pos_y - rectangle.pos_y;
  // The circle's centre in the rectangle's own (unrotated) frame.
  const localX = dx * Math.cos(angle) - dy * Math.sin(angle);
  const localY = dx * Math.sin(angle) + dy * Math.cos(angle);
  const nearestX = Math.max(-rectangle.width / 2, Math.min(rectangle.width / 2, localX));
  const nearestY = Math.max(-rectangle.height / 2, Math.min(rectangle.height / 2, localY));
  return Math.hypot(localX - nearestX, localY - nearestY) < circle.width / 2 + gap;
}

/** Whether two table tops come closer than `gap` canvas units (0 = actually on top of each other). */
export function tablesOverlap(a: Footprint, b: Footprint, gap = 0): boolean {
  if (isRound(a) && isRound(b)) {
    return Math.hypot(a.pos_x - b.pos_x, a.pos_y - b.pos_y) < a.width / 2 + b.width / 2 + gap;
  }
  if (isRound(a)) return circleOverlapsRectangle(a, b, gap);
  if (isRound(b)) return circleOverlapsRectangle(b, a, gap);
  return rectanglesOverlap(a, b, gap);
}

/** IDs of tables whose tops sit on top of another table in the same zone. */
export function overlappingTableIds(tables: (Footprint & Pick<FloorTable, "id" | "zone">)[]): Set<string> {
  const ids = new Set<string>();
  for (let i = 0; i < tables.length; i += 1) {
    for (let j = i + 1; j < tables.length; j += 1) {
      if (tables[i].zone === tables[j].zone && tablesOverlap(tables[i], tables[j])) {
        ids.add(tables[i].id);
        ids.add(tables[j].id);
      }
    }
  }
  return ids;
}

/** Tightest spacing a new table is ever placed with: chairs back to back. */
export const MINIMUM_GAP = 14;

/**
 * A position for a new table: the first free `preferred` position, otherwise the first free
 * cell scanning the room row by row. Tries for a comfortable distance from the other tables
 * first and settles for a tight fit in a crowded room. Returns null when the room is full.
 */
export function findFreeSpot(
  others: Footprint[],
  table: Omit<Footprint, "pos_x" | "pos_y">,
  preferred: Point[] = [],
): Point | null {
  // The centre of a rotated table can sit closer to a wall on one axis than its length.
  const reach = table.shape === "round" ? table.width / 2 : Math.hypot(table.width, table.height) / 2;
  const quarterTurns = table.rotation % 90 === 0 ? Math.abs(table.rotation / 90) % 2 : null;
  const halfWidth = quarterTurns === null ? reach : (quarterTurns === 0 ? table.width : table.height) / 2;
  const halfHeight = quarterTurns === null ? reach : (quarterTurns === 0 ? table.height : table.width) / 2;

  for (const [gap, wall] of [
    [COMFORT_GAP, 30],
    [24, 24],
    [MINIMUM_GAP, 20],
  ]) {
    const marginX = halfWidth + wall;
    const marginY = halfHeight + wall;
    const fits = ({ x, y }: Point) =>
      x >= marginX &&
      x <= CANVAS_WIDTH - marginX &&
      y >= marginY &&
      y <= CANVAS_HEIGHT - marginY &&
      others.every((other) => !tablesOverlap({ ...table, pos_x: x, pos_y: y }, other, gap));

    for (const point of preferred) {
      if (fits(point)) return point;
    }
    const startX = Math.ceil(marginX / 10) * 10;
    const startY = Math.ceil(marginY / 10) * 10;
    for (let y = startY; y <= CANVAS_HEIGHT - marginY; y += 10) {
      for (let x = startX; x <= CANVAS_WIDTH - marginX; x += 10) {
        if (fits({ x, y })) return { x, y };
      }
    }
  }
  return null;
}
