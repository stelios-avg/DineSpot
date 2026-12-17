import type { FloorFixtureKind } from "@/lib/types";

export const FIXTURE_PRESETS: {
  kind: FloorFixtureKind;
  label: string;
  width: number;
  height: number;
}[] = [
  { kind: "tv", label: "TV", width: 84, height: 22 },
  { kind: "bar", label: "Bar", width: 220, height: 64 },
  { kind: "entrance", label: "Door", width: 72, height: 28 },
  { kind: "restroom", label: "WC", width: 64, height: 48 },
];

export const FIXTURE_LABEL: Record<FloorFixtureKind, string> = {
  tv: "TV",
  bar: "Bar",
  entrance: "Door",
  restroom: "WC",
};
