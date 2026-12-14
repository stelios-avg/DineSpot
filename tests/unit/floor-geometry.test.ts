import { describe, expect, it } from "vitest";
import {
  CANVAS_HEIGHT,
  CANVAS_WIDTH,
  COMFORT_GAP,
  MINIMUM_GAP,
  findFreeSpot,
  overlappingTableIds,
  tablesOverlap,
  type Footprint,
} from "@/lib/floor-geometry";

const round = (x: number, y: number, size = 90): Footprint => ({
  pos_x: x,
  pos_y: y,
  width: size,
  height: size,
  rotation: 0,
  shape: "round",
});
const rectangle = (x: number, y: number, width = 150, height = 90, rotation = 0): Footprint => ({
  pos_x: x,
  pos_y: y,
  width,
  height,
  rotation,
  shape: "rectangle",
});

describe("tablesOverlap", () => {
  it("compares round tables by their radius", () => {
    expect(tablesOverlap(round(100, 100), round(180, 100))).toBe(true);
    expect(tablesOverlap(round(100, 100), round(190, 100))).toBe(false);
    expect(tablesOverlap(round(100, 100), round(190, 100), 20)).toBe(true);
  });

  it("does not count a round table tucked into a rectangle's corner area as overlapping", () => {
    // Bounding boxes intersect here, the shapes do not.
    expect(tablesOverlap(round(100, 100), rectangle(215, 172))).toBe(false);
    expect(tablesOverlap(round(100, 100), rectangle(200, 100))).toBe(true);
  });

  it("takes rotation into account", () => {
    const long = rectangle(300, 300, 210, 90);
    const neighbour = rectangle(300, 420, 150, 90);
    expect(tablesOverlap(long, neighbour)).toBe(false);
    // Turned 90 degrees, the long table now reaches into its neighbour.
    expect(tablesOverlap({ ...long, rotation: 90 }, neighbour)).toBe(true);
    // Two diamonds whose bounding boxes overlap but whose edges do not.
    expect(tablesOverlap(rectangle(100, 100, 90, 90, 45), rectangle(200, 200, 90, 90, 45))).toBe(false);
  });

  it("treats touching edges as apart", () => {
    expect(tablesOverlap(rectangle(100, 100), rectangle(250, 100))).toBe(false);
  });
});

describe("overlappingTableIds", () => {
  it("flags pairs in the same zone only", () => {
    const tables = [
      { id: "a", zone: "indoor" as const, ...round(100, 100) },
      { id: "b", zone: "indoor" as const, ...round(130, 110) },
      { id: "c", zone: "outdoor" as const, ...round(120, 100) },
      { id: "d", zone: "indoor" as const, ...round(500, 500) },
    ];
    expect([...overlappingTableIds(tables)].sort()).toEqual(["a", "b"]);
  });
});

describe("findFreeSpot", () => {
  const preset = { width: 90, height: 90, rotation: 0, shape: "round" as const };

  it("uses the top-left corner of an empty room", () => {
    expect(findFreeSpot([], preset)).toEqual({ x: 80, y: 80 });
  });

  it("never drops a new table on or right next to an existing one", () => {
    const others = [round(80, 80), round(240, 80), rectangle(450, 90, 210, 90)];
    const spot = findFreeSpot(others, preset)!;
    for (const other of others) {
      expect(tablesOverlap({ ...preset, pos_x: spot.x, pos_y: spot.y }, other, COMFORT_GAP)).toBe(false);
    }
    expect(spot.x).toBeGreaterThanOrEqual(75);
    expect(spot.x).toBeLessThanOrEqual(CANVAS_WIDTH - 75);
    expect(spot.y).toBeLessThanOrEqual(CANVAS_HEIGHT - 75);
  });

  it("prefers the suggested position when it is free", () => {
    const original = round(300, 300);
    expect(findFreeSpot([original], preset, [{ x: 450, y: 300 }])).toEqual({ x: 450, y: 300 });
    // The suggestion is taken, so it falls back to the next one.
    expect(
      findFreeSpot([original, round(450, 300)], preset, [
        { x: 450, y: 300 },
        { x: 300, y: 450 },
      ]),
    ).toEqual({ x: 300, y: 450 });
  });

  it("settles for a tight fit in a crowded room before giving up", () => {
    // A grid of tables 130 units apart leaves 40-unit aisles: too narrow for comfort, wide
    // enough for nothing else, so the only room left is the strip along the right wall.
    const crowded: Footprint[] = [];
    for (let y = 80; y <= 620; y += 130) {
      for (let x = 80; x <= 800; x += 130) crowded.push(round(x, y));
    }
    const small = { width: 70, height: 70, rotation: 0, shape: "round" as const };
    const spot = findFreeSpot(crowded, small)!;
    expect(spot).not.toBeNull();
    for (const other of crowded) {
      expect(tablesOverlap({ ...small, pos_x: spot.x, pos_y: spot.y }, other, MINIMUM_GAP)).toBe(false);
    }
  });

  it("lets a long table stand against a side wall when turned a quarter", () => {
    const long = { width: 210, height: 90, shape: "rectangle" as const };
    // One wide block leaves only a 150-unit strip down the left wall.
    const block: Footprint[] = [{ ...long, width: 820, height: 640, rotation: 0, pos_x: 580, pos_y: 350 }];
    expect(findFreeSpot(block, { ...long, rotation: 0 })).toBeNull();
    const spot = findFreeSpot(block, { ...long, rotation: 90 })!;
    expect(spot).not.toBeNull();
    expect(spot.x).toBeLessThan(170);
    expect(tablesOverlap({ ...long, rotation: 90, pos_x: spot.x, pos_y: spot.y }, block[0], MINIMUM_GAP)).toBe(false);
  });

  it("reports a full room instead of stacking tables", () => {
    const wall = [rectangle(500, 350, 1000, 700)];
    expect(findFreeSpot(wall, preset)).toBeNull();
  });
});
