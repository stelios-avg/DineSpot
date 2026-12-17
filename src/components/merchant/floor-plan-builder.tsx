"use client";

import { useId, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { Copy, Minus, Plus, RotateCw, Save, Trash2, TriangleAlert, Undo2 } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { cn } from "@/lib/cn";
import { errorMessage } from "@/lib/errors";
import { FIXTURE_LABEL, FIXTURE_PRESETS } from "@/lib/fixtures";
import { findFreeSpot, overlappingTableIds } from "@/lib/floor-geometry";
import { fetchFloorFixtures, fetchFloorTables } from "@/lib/queries";
import type { FloorFixture, FloorTable, TableShape as Shape, TableZone } from "@/lib/types";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { FormError, FormNotice, Input, Label } from "@/components/ui/field";
import { PageHeader, Segmented } from "@/components/ui/misc";
import { CANVAS_HEIGHT, CANVAS_WIDTH, FloorBackdrop } from "@/components/floor/floor-canvas";
import { FixtureShape } from "@/components/floor/fixture-shape";
import { TableShape } from "@/components/floor/table-shape";

const GRID = 10;
const EDGE = 40;

const PRESETS: { label: string; shape: Shape; capacity: number; width: number; height: number }[] = [
  { label: "Round · 2", shape: "round", capacity: 2, width: 70, height: 70 },
  { label: "Round · 4", shape: "round", capacity: 4, width: 90, height: 90 },
  { label: "Square · 4", shape: "square", capacity: 4, width: 90, height: 90 },
  { label: "Rectangle · 6", shape: "rectangle", capacity: 6, width: 150, height: 90 },
  { label: "Long · 8", shape: "rectangle", capacity: 8, width: 210, height: 90 },
  { label: "Round · 8", shape: "round", capacity: 8, width: 130, height: 130 },
];

const snap = (value: number) => Math.round(value / GRID) * GRID;
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
const placeX = (value: number) => clamp(snap(value), EDGE, CANVAS_WIDTH - EDGE);
const placeY = (value: number) => clamp(snap(value), EDGE, CANVAS_HEIGHT - EDGE);

function placeFixture(fixture: FloorFixture, x: number, y: number) {
  const turned = Math.abs(fixture.rotation / 90) % 2 === 1;
  const halfWidth = (turned ? fixture.height : fixture.width) / 2;
  const halfHeight = (turned ? fixture.width : fixture.height) / 2;
  return {
    pos_x: clamp(snap(x), halfWidth + 8, CANVAS_WIDTH - halfWidth - 8),
    pos_y: clamp(snap(y), halfHeight + 8, CANVAS_HEIGHT - halfHeight - 8),
  };
}

function serialise(tables: FloorTable[]): string {
  return JSON.stringify([...tables].sort((a, b) => a.id.localeCompare(b.id)));
}

function serialiseFixtures(fixtures: FloorFixture[]): string {
  return JSON.stringify([...fixtures].sort((a, b) => a.id.localeCompare(b.id)));
}

function nextTableNumber(tables: FloorTable[]): string {
  const numbers = tables.map((table) => Number.parseInt(table.table_number, 10)).filter(Number.isFinite);
  let candidate = numbers.length > 0 ? Math.max(...numbers) + 1 : tables.length + 1;
  const taken = new Set(tables.map((table) => table.table_number));
  while (taken.has(String(candidate))) candidate += 1;
  return String(candidate);
}

/** Removal refused because guests are seated at, or booked on, some of the removed tables. */
class TablesInUseError extends Error {
  constructor(readonly tables: FloorTable[]) {
    const numbers = tables.map((table) => table.table_number).join(", ");
    super(
      `Table ${numbers} still has guests or upcoming bookings, so it was put back. ` +
        "Finish or cancel them before removing it.",
    );
  }
}

function listNumbers(numbers: string[]): string {
  if (numbers.length <= 2) return numbers.join(" and ");
  return `${numbers.slice(0, -1).join(", ")} and ${numbers.at(-1)}`;
}

export function FloorPlanBuilder({
  venueId,
  initialTables,
  initialFixtures,
}: {
  venueId: string;
  initialTables: FloorTable[];
  initialFixtures: FloorFixture[];
}) {
  const patternId = useId();
  const svgRef = useRef<SVGSVGElement>(null);
  const dragRef = useRef<{ kind: "table" | "fixture"; id: string; dx: number; dy: number } | null>(null);

  const [baseline, setBaseline] = useState(initialTables);
  const [tables, setTables] = useState(initialTables);
  const [fixtureBaseline, setFixtureBaseline] = useState(initialFixtures);
  const [fixtures, setFixtures] = useState(initialFixtures);
  const [zone, setZone] = useState<TableZone>("indoor");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedFixtureId, setSelectedFixtureId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedAt, setSavedAt] = useState<number | null>(null);

  const dirty = useMemo(
    () => serialise(tables) !== serialise(baseline) || serialiseFixtures(fixtures) !== serialiseFixtures(fixtureBaseline),
    [tables, baseline, fixtures, fixtureBaseline],
  );
  const selected = tables.find((table) => table.id === selectedId) ?? null;
  const selectedFixture = fixtures.find((fixture) => fixture.id === selectedFixtureId) ?? null;
  const zoneTables = tables.filter((table) => table.zone === zone);
  const zoneFixtures = fixtures.filter((fixture) => fixture.zone === zone);
  const overlapping = useMemo(() => overlappingTableIds(tables), [tables]);
  const overlappingNumbers = tables
    .filter((table) => overlapping.has(table.id))
    .map((table) => table.table_number || "…");
  const seats = (target: TableZone) =>
    tables.filter((table) => table.zone === target).reduce((sum, table) => sum + table.capacity, 0);

  function patch(id: string, changes: Partial<FloorTable>) {
    setSavedAt(null);
    setTables((current) => current.map((table) => (table.id === id ? { ...table, ...changes } : table)));
  }

  function addTable(preset: (typeof PRESETS)[number]) {
    const shape = { shape: preset.shape, width: preset.width, height: preset.height, rotation: 0 };
    // A long table that doesn't fit lengthwise may still fit turned a quarter.
    const turnable = preset.shape !== "round" && preset.width !== preset.height;
    let rotation = 0;
    let spot = findFreeSpot(zoneTables, shape);
    if (!spot && turnable) {
      rotation = 90;
      spot = findFreeSpot(zoneTables, { ...shape, rotation });
    }
    if (!spot) {
      setError(`There's no free space left in the ${zone} zone. Move or remove a table first.`);
      return;
    }
    setError(null);
    const table: FloorTable = {
      id: crypto.randomUUID(),
      venue_id: venueId,
      table_number: nextTableNumber(tables),
      capacity: preset.capacity,
      pos_x: spot.x,
      pos_y: spot.y,
      width: preset.width,
      height: preset.height,
      rotation,
      shape: preset.shape,
      zone,
      is_active: true,
      created_at: new Date().toISOString(),
    };
    setSavedAt(null);
    setTables((current) => [...current, table]);
    setSelectedId(table.id);
  }

  function duplicate(table: FloorTable) {
    // Next to the original when there's room (right, below, left, above), else anywhere free.
    const stepX = table.width + 60;
    const stepY = table.height + 60;
    const spot = findFreeSpot(
      tables.filter((other) => other.zone === table.zone),
      table,
      [
        { x: table.pos_x + stepX, y: table.pos_y },
        { x: table.pos_x, y: table.pos_y + stepY },
        { x: table.pos_x - stepX, y: table.pos_y },
        { x: table.pos_x, y: table.pos_y - stepY },
      ].map((point) => ({ x: snap(point.x), y: snap(point.y) })),
    );
    if (!spot) {
      setError(`There's no free space left in the ${table.zone} zone. Move or remove a table first.`);
      return;
    }
    setError(null);
    const copy: FloorTable = {
      ...table,
      id: crypto.randomUUID(),
      table_number: nextTableNumber(tables),
      pos_x: spot.x,
      pos_y: spot.y,
      created_at: new Date().toISOString(),
    };
    setSavedAt(null);
    setTables((current) => [...current, copy]);
    setSelectedId(copy.id);
  }

  function remove(id: string) {
    setSavedAt(null);
    setTables((current) => current.filter((table) => table.id !== id));
    setSelectedId(null);
  }

  function patchFixture(id: string, changes: Partial<FloorFixture>) {
    setSavedAt(null);
    setFixtures((current) => current.map((fixture) => (fixture.id === id ? { ...fixture, ...changes } : fixture)));
  }

  function addFixture(preset: (typeof FIXTURE_PRESETS)[number]) {
    const footprint = { shape: "rectangle" as const, width: preset.width, height: preset.height, rotation: 0 };
    const occupied = [
      ...zoneTables,
      ...zoneFixtures.map((fixture) => ({ ...fixture, shape: "rectangle" as const })),
    ];
    const spot = findFreeSpot(occupied, footprint);
    if (!spot) {
      setError(`There's no free space left in the ${zone} zone. Move something first.`);
      return;
    }
    setError(null);
    const fixture: FloorFixture = {
      id: crypto.randomUUID(),
      venue_id: venueId,
      kind: preset.kind,
      pos_x: spot.x,
      pos_y: spot.y,
      width: preset.width,
      height: preset.height,
      rotation: 0,
      zone,
      created_at: new Date().toISOString(),
    };
    setSavedAt(null);
    setFixtures((current) => [...current, fixture]);
    setSelectedId(null);
    setSelectedFixtureId(fixture.id);
  }

  function removeFixture(id: string) {
    setSavedAt(null);
    setFixtures((current) => current.filter((fixture) => fixture.id !== id));
    setSelectedFixtureId(null);
  }

  function setShape(table: FloorTable, shape: Shape) {
    const side = Math.min(table.width, table.height);
    patch(table.id, shape === "rectangle" ? { shape, width: Math.max(table.width, side + 60) } : { shape, width: side, height: side });
  }

  // --- Dragging -------------------------------------------------------------------------------

  function canvasPoint(event: PointerEvent): { x: number; y: number } | null {
    const matrix = svgRef.current?.getScreenCTM();
    if (!matrix) return null;
    const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
    return { x: point.x, y: point.y };
  }

  function onTablePointerDown(event: PointerEvent<SVGGElement>, table: FloorTable) {
    const point = canvasPoint(event);
    if (!point) return;
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    dragRef.current = { kind: "table", id: table.id, dx: point.x - table.pos_x, dy: point.y - table.pos_y };
    setSelectedFixtureId(null);
    setSelectedId(table.id);
  }

  function onFixturePointerDown(event: PointerEvent<SVGGElement>, fixture: FloorFixture) {
    const point = canvasPoint(event);
    if (!point) return;
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    dragRef.current = { kind: "fixture", id: fixture.id, dx: point.x - fixture.pos_x, dy: point.y - fixture.pos_y };
    setSelectedId(null);
    setSelectedFixtureId(fixture.id);
  }

  function onPointerMove(event: PointerEvent<SVGGElement>) {
    const drag = dragRef.current;
    const point = canvasPoint(event);
    if (!drag || !point) return;
    if (drag.kind === "table") {
      patch(drag.id, { pos_x: placeX(point.x - drag.dx), pos_y: placeY(point.y - drag.dy) });
      return;
    }
    const fixture = fixtures.find((item) => item.id === drag.id);
    if (!fixture) return;
    const next = placeFixture(fixture, point.x - drag.dx, point.y - drag.dy);
    patchFixture(drag.id, next);
  }

  function onTableKeyDown(event: KeyboardEvent<SVGGElement>, table: FloorTable) {
    const step = event.shiftKey ? 50 : GRID;
    const moves: Record<string, [number, number]> = {
      ArrowLeft: [-step, 0],
      ArrowRight: [step, 0],
      ArrowUp: [0, -step],
      ArrowDown: [0, step],
    };
    if (moves[event.key]) {
      event.preventDefault();
      const [dx, dy] = moves[event.key];
      patch(table.id, { pos_x: placeX(table.pos_x + dx), pos_y: placeY(table.pos_y + dy) });
    } else if (event.key === "Delete" || event.key === "Backspace") {
      event.preventDefault();
      remove(table.id);
    }
  }

  function onFixtureKeyDown(event: KeyboardEvent<SVGGElement>, fixture: FloorFixture) {
    const step = event.shiftKey ? 50 : GRID;
    const moves: Record<string, [number, number]> = {
      ArrowLeft: [-step, 0],
      ArrowRight: [step, 0],
      ArrowUp: [0, -step],
      ArrowDown: [0, step],
    };
    if (moves[event.key]) {
      event.preventDefault();
      const [dx, dy] = moves[event.key];
      patchFixture(fixture.id, placeFixture(fixture, fixture.pos_x + dx, fixture.pos_y + dy));
    } else if (event.key === "Delete" || event.key === "Backspace") {
      event.preventDefault();
      removeFixture(fixture.id);
    }
  }

  // --- Saving ---------------------------------------------------------------------------------

  async function save() {
    setError(null);
    const cleaned = tables.map((table) => ({ ...table, table_number: table.table_number.trim() }));
    const blank = cleaned.find((table) => !table.table_number);
    if (blank) {
      setSelectedId(blank.id);
      setZone(blank.zone);
      setError("Every table needs a table ID.");
      return;
    }
    const seen = new Set<string>();
    for (const table of cleaned) {
      if (seen.has(table.table_number)) {
        setSelectedId(table.id);
        setZone(table.zone);
        setError(`Two tables are both called "${table.table_number}". Table IDs must be unique.`);
        return;
      }
      seen.add(table.table_number);
    }

    setSaving(true);
    try {
      const supabase = createClient();
      const keptIds = new Set(cleaned.map((table) => table.id));
      const removed = baseline.filter((table) => !keptIds.has(table.id));

      if (removed.length > 0) {
        const { data: live, error: liveError } = await supabase
          .from("reservations")
          .select("table_id")
          .in("table_id", removed.map((table) => table.id))
          .in("status", ["confirmed", "seated"]);
        if (liveError) throw liveError;
        if (live.length > 0) {
          throw new TablesInUseError(removed.filter((table) => live.some((row) => row.table_id === table.id)));
        }
        for (const table of removed) {
          const { error: deleteError } = await supabase.from("floor_tables").delete().eq("id", table.id);
          // Tables with past visits are retired instead, so history and reports stay intact.
          if (deleteError?.code === "23503") {
            const { error: retireError } = await supabase
              .from("floor_tables")
              .update({ is_active: false })
              .eq("id", table.id);
            if (retireError) throw retireError;
          } else if (deleteError) {
            throw deleteError;
          }
        }
      }

      // Renumbering (for example swapping 4 and 5) would trip the unique index mid-way, so
      // renamed tables are parked on a temporary ID first.
      const original = new Map(baseline.map((table) => [table.id, table.table_number]));
      const renamed = cleaned.filter((table) => original.has(table.id) && original.get(table.id) !== table.table_number);
      for (const [index, table] of renamed.entries()) {
        const { error: parkError } = await supabase
          .from("floor_tables")
          .update({ table_number: `~${index}${table.id.slice(0, 4)}` })
          .eq("id", table.id);
        if (parkError) throw parkError;
      }

      if (cleaned.length > 0) {
        const rows = cleaned.map((table) => ({
          id: table.id,
          venue_id: venueId,
          table_number: table.table_number,
          capacity: table.capacity,
          pos_x: table.pos_x,
          pos_y: table.pos_y,
          width: table.width,
          height: table.height,
          rotation: table.rotation,
          shape: table.shape,
          zone: table.zone,
          is_active: true,
        }));
        const { error: upsertError } = await supabase.from("floor_tables").upsert(rows);
        if (upsertError) throw upsertError;
      }

      const keptFixtures = new Set(fixtures.map((fixture) => fixture.id));
      const removedFixtures = fixtureBaseline.filter((fixture) => !keptFixtures.has(fixture.id));
      if (removedFixtures.length > 0) {
        const { error: fixtureDeleteError } = await supabase
          .from("floor_fixtures")
          .delete()
          .in("id", removedFixtures.map((fixture) => fixture.id));
        if (fixtureDeleteError) throw fixtureDeleteError;
      }
      if (fixtures.length > 0) {
        const { error: fixtureError } = await supabase.from("floor_fixtures").upsert(
          fixtures.map((fixture) => ({
            id: fixture.id,
            venue_id: venueId,
            kind: fixture.kind,
            pos_x: fixture.pos_x,
            pos_y: fixture.pos_y,
            width: fixture.width,
            height: fixture.height,
            rotation: fixture.rotation,
            zone: fixture.zone,
          })),
        );
        if (fixtureError) throw fixtureError;
      }

      const [fresh, freshFixtures] = await Promise.all([
        fetchFloorTables(supabase, venueId),
        fetchFloorFixtures(supabase, venueId),
      ]);
      setBaseline(fresh);
      setTables(fresh);
      setFixtureBaseline(freshFixtures);
      setFixtures(freshFixtures);
      setSavedAt(Date.now());
    } catch (cause) {
      if (cause instanceof TablesInUseError) {
        const restored = cause.tables;
        setTables((current) => [...current, ...restored.filter((table) => !current.some((item) => item.id === table.id))]);
        setZone(restored[0].zone);
        setSelectedId(restored[0].id);
      }
      setError(errorMessage(cause, "The floor plan couldn't be saved. Please try again."));
    } finally {
      setSaving(false);
    }
  }

  function discard() {
    setTables(baseline);
    setFixtures(fixtureBaseline);
    setSelectedId(null);
    setSelectedFixtureId(null);
    setError(null);
  }

  return (
    <div>
      <PageHeader
        title="Floor plan"
        description="Drag tables into place, and mark the TV, bar, door and restroom. Guests pick their table from this layout."
        action={
          <div className="flex items-center gap-2">
            {dirty && (
              <Button variant="ghost" onClick={discard} disabled={saving}>
                <Undo2 className="size-4" /> Discard
              </Button>
            )}
            <Button onClick={save} loading={saving} disabled={!dirty}>
              <Save className="size-4" /> {dirty ? "Save changes" : "Saved"}
            </Button>
          </div>
        }
      />

      <div className="mb-3 space-y-2">
        <FormError message={error} />
        {savedAt && !dirty && <FormNotice tone="success">Floor plan saved. Guests see the new layout right away.</FormNotice>}
        {overlappingNumbers.length > 0 && (
          <p
            role="status"
            className="flex items-start gap-2 rounded-xl bg-amber-50 px-3 py-2.5 text-sm text-amber-900 ring-1 ring-amber-200 ring-inset"
          >
            <TriangleAlert className="mt-0.5 size-4 shrink-0 text-amber-600" />
            <span>
              Tables {listNumbers(overlappingNumbers)} are on top of each other. Move them apart so guests can tell
              them apart.
            </span>
          </p>
        )}
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_300px]">
        <Card className="p-3 sm:p-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
            <Segmented<TableZone>
              label="Zone"
              value={zone}
              onChange={(next) => {
                setZone(next);
                setSelectedId(null);
                setSelectedFixtureId(null);
              }}
              options={[
                { value: "indoor", label: `Indoor · ${seats("indoor")} seats` },
                { value: "outdoor", label: `Outdoor · ${seats("outdoor")} seats` },
              ]}
            />
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Add a table">
              {PRESETS.map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => addTable(preset)}
                  className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-white px-3 text-sm font-medium text-slate-700 ring-1 ring-slate-200 ring-inset hover:bg-slate-50 active:bg-slate-100"
                >
                  <Plus className="size-4 text-brand-600" />
                  {preset.label}
                </button>
              ))}
            </div>
            <div className="flex w-full flex-wrap gap-1.5" role="group" aria-label="Add a landmark">
              {FIXTURE_PRESETS.map((preset) => (
                <button
                  key={preset.kind}
                  type="button"
                  onClick={() => addFixture(preset)}
                  className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-slate-900 px-3 text-sm font-medium text-white hover:bg-slate-800"
                >
                  <Plus className="size-4" />
                  {preset.label}
                </button>
              ))}
            </div>
          </div>

          <svg
            ref={svgRef}
            viewBox={`0 0 ${CANVAS_WIDTH} ${CANVAS_HEIGHT}`}
            className="no-select block w-full rounded-2xl ring-1 ring-slate-200"
            style={{ aspectRatio: `${CANVAS_WIDTH} / ${CANVAS_HEIGHT}` }}
            role="application"
            aria-label={`${zone === "indoor" ? "Indoor" : "Outdoor"} floor plan editor`}
            data-testid="floor-editor"
            onPointerDown={() => {
              setSelectedId(null);
              setSelectedFixtureId(null);
            }}
          >
            <FloorBackdrop zone={zone} patternId={patternId} x={0} y={0} width={CANVAS_WIDTH} height={CANVAS_HEIGHT} />
            {zoneFixtures.map((fixture) => (
              <g
                key={fixture.id}
                transform={`translate(${fixture.pos_x} ${fixture.pos_y})`}
                role="button"
                tabIndex={0}
                aria-label={`${FIXTURE_LABEL[fixture.kind]}. Drag or use arrow keys to move.`}
                aria-pressed={fixture.id === selectedFixtureId}
                className="cursor-grab outline-none active:cursor-grabbing"
                onPointerDown={(event) => onFixturePointerDown(event, fixture)}
                onPointerMove={onPointerMove}
                onPointerUp={() => (dragRef.current = null)}
                onPointerCancel={() => (dragRef.current = null)}
                onKeyDown={(event) => onFixtureKeyDown(event, fixture)}
              >
                <FixtureShape fixture={fixture} selected={fixture.id === selectedFixtureId} />
              </g>
            ))}
            {zoneTables.map((table) => (
              <g
                key={table.id}
                transform={`translate(${table.pos_x} ${table.pos_y})`}
                role="button"
                tabIndex={0}
                aria-label={`Table ${table.table_number}, ${table.capacity} seats. Drag or use arrow keys to move.`}
                aria-pressed={table.id === selectedId}
                data-table-number={table.table_number}
                className={cn("cursor-grab outline-none active:cursor-grabbing", table.id === selectedId && "drop-shadow-md")}
                onPointerDown={(event) => onTablePointerDown(event, table)}
                onPointerMove={onPointerMove}
                onPointerUp={() => (dragRef.current = null)}
                onPointerCancel={() => (dragRef.current = null)}
                onFocus={() => setSelectedId(table.id)}
                onKeyDown={(event) => onTableKeyDown(event, table)}
              >
                <TableShape table={table} status="neutral" selected={table.id === selectedId} />
                {overlapping.has(table.id) && <OverlapOutline table={table} />}
              </g>
            ))}
            {zoneTables.length === 0 && zoneFixtures.length === 0 && (
              <text x={CANVAS_WIDTH / 2} y={CANVAS_HEIGHT / 2} textAnchor="middle" fontSize={24} fill="#94a3b8">
                Add your first {zone} table with the buttons above
              </text>
            )}
          </svg>
          <p className="mt-2 text-xs text-slate-500">
            {tables.length} tables · {seats("indoor") + seats("outdoor")} seats in total. Tables snap to a {GRID}-unit
            grid; arrow keys nudge the selected table.
          </p>
        </Card>

        <Card className="h-fit p-5" aria-live="polite">
          {selected ? (
            <TableProperties
              key={selected.id}
              table={selected}
              onChange={(changes) => patch(selected.id, changes)}
              onShape={(shape) => setShape(selected, shape)}
              onZone={(next) => {
                patch(selected.id, { zone: next });
                setZone(next);
              }}
              onDuplicate={() => duplicate(selected)}
              onRemove={() => remove(selected.id)}
            />
          ) : selectedFixture ? (
            <FixtureProperties
              key={selectedFixture.id}
              fixture={selectedFixture}
              onZone={(next) => {
                patchFixture(selectedFixture.id, { zone: next });
                setZone(next);
              }}
              onRotate={() => patchFixture(selectedFixture.id, { rotation: (selectedFixture.rotation + 90) % 360 })}
              onRemove={() => removeFixture(selectedFixture.id)}
            />
          ) : (
            <div className="py-8 text-center">
              <p className="font-semibold text-slate-900">No table selected</p>
              <p className="mt-1 text-sm text-slate-500">
                Tap a table or a landmark to move it, or add one with the buttons above.
              </p>
            </div>
          )}
        </Card>
      </div>

      {/* On portrait tablets and phones the header buttons scroll away while editing. */}
      {dirty && (
        <div className="pointer-events-none fixed inset-x-0 bottom-4 z-30 flex justify-center px-4 lg:hidden">
          <div className="pointer-events-auto flex items-center gap-2 rounded-2xl bg-slate-900 py-2 pr-2 pl-4 text-white shadow-xl">
            <span className="text-sm font-medium">Unsaved changes</span>
            <button
              type="button"
              onClick={discard}
              disabled={saving}
              className="h-9 rounded-lg px-3 text-sm font-semibold text-white ring-1 ring-white/40 ring-inset hover:bg-white/10 disabled:opacity-50"
            >
              Discard
            </button>
            <Button size="sm" onClick={save} loading={saving}>
              <Save className="size-4" /> Save
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

function OverlapOutline({ table }: { table: FloorTable }) {
  const style = { fill: "none", stroke: "#e11d48", strokeWidth: 3, strokeDasharray: "8 6", pointerEvents: "none" } as const;
  return table.shape === "round" ? (
    <circle r={table.width / 2 + 16} {...style} />
  ) : (
    <rect
      x={-table.width / 2 - 16}
      y={-table.height / 2 - 16}
      width={table.width + 32}
      height={table.height + 32}
      rx={22}
      transform={`rotate(${table.rotation})`}
      {...style}
    />
  );
}

function Stepper({
  label,
  value,
  min,
  max,
  step = 1,
  suffix,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  suffix?: string;
  onChange: (value: number) => void;
}) {
  return (
    <div>
      <p className="mb-1.5 text-sm font-medium text-slate-700">{label}</p>
      <div className="flex h-11 items-center justify-between rounded-xl bg-white px-1.5 ring-1 ring-slate-200 ring-inset">
        <button
          type="button"
          aria-label={`Decrease ${label.toLowerCase()}`}
          disabled={value <= min}
          onClick={() => onChange(Math.max(min, value - step))}
          className="flex size-8 items-center justify-center rounded-lg bg-slate-100 hover:bg-slate-200 disabled:opacity-40"
        >
          <Minus className="size-4" />
        </button>
        <span className="text-sm font-semibold tabular-nums">
          {value}
          {suffix}
        </span>
        <button
          type="button"
          aria-label={`Increase ${label.toLowerCase()}`}
          disabled={value >= max}
          onClick={() => onChange(Math.min(max, value + step))}
          className="flex size-8 items-center justify-center rounded-lg bg-slate-100 hover:bg-slate-200 disabled:opacity-40"
        >
          <Plus className="size-4" />
        </button>
      </div>
    </div>
  );
}

function TableProperties({
  table,
  onChange,
  onShape,
  onZone,
  onDuplicate,
  onRemove,
}: {
  table: FloorTable;
  onChange: (changes: Partial<FloorTable>) => void;
  onShape: (shape: Shape) => void;
  onZone: (zone: TableZone) => void;
  onDuplicate: () => void;
  onRemove: () => void;
}) {
  const numberId = useId();
  const isRectangle = table.shape === "rectangle";

  return (
    <div className="space-y-4">
      <h2 className="text-base font-semibold text-slate-900">Table {table.table_number || "…"}</h2>

      <div className="grid grid-cols-2 gap-3">
        <div>
          <Label htmlFor={numberId}>Table ID</Label>
          <Input
            id={numberId}
            value={table.table_number}
            maxLength={8}
            onChange={(event) => onChange({ table_number: event.target.value })}
          />
        </div>
        <Stepper label="Seats" value={table.capacity} min={1} max={30} onChange={(capacity) => onChange({ capacity })} />
      </div>

      <div>
        <p className="mb-1.5 text-sm font-medium text-slate-700">Shape</p>
        <Segmented<Shape>
          label="Shape"
          value={table.shape}
          onChange={onShape}
          options={[
            { value: "round", label: "Round" },
            { value: "square", label: "Square" },
            { value: "rectangle", label: "Rectangle" },
          ]}
        />
      </div>

      <div>
        <p className="mb-1.5 text-sm font-medium text-slate-700">Zone</p>
        <Segmented<TableZone>
          label="Zone"
          value={table.zone}
          onChange={onZone}
          options={[
            { value: "indoor", label: "Indoor" },
            { value: "outdoor", label: "Outdoor" },
          ]}
        />
      </div>

      <div className="grid grid-cols-2 gap-3">
        <Stepper
          label={isRectangle ? "Length" : "Size"}
          value={table.width}
          min={50}
          max={320}
          step={10}
          onChange={(width) => onChange(isRectangle ? { width } : { width, height: width })}
        />
        {isRectangle ? (
          <Stepper
            label="Depth"
            value={table.height}
            min={50}
            max={200}
            step={10}
            onChange={(height) => onChange({ height })}
          />
        ) : (
          <div />
        )}
      </div>

      {table.shape !== "round" && (
        <Stepper
          label="Rotation"
          value={table.rotation}
          min={0}
          max={345}
          step={15}
          suffix="°"
          onChange={(rotation) => onChange({ rotation })}
        />
      )}

      <div className="flex gap-2 border-t border-slate-100 pt-4">
        <Button variant="secondary" block onClick={onDuplicate}>
          <Copy className="size-4" /> Duplicate
        </Button>
        {table.shape !== "round" && (
          <Button
            variant="secondary"
            aria-label="Rotate 90 degrees"
            onClick={() => onChange({ rotation: (table.rotation + 90) % 360 })}
          >
            <RotateCw className="size-4" />
          </Button>
        )}
        <Button variant="secondary" className="text-rose-600" aria-label="Remove table" onClick={onRemove}>
          <Trash2 className="size-4" />
        </Button>
      </div>
    </div>
  );
}

function FixtureProperties({
  fixture,
  onZone,
  onRotate,
  onRemove,
}: {
  fixture: FloorFixture;
  onZone: (zone: TableZone) => void;
  onRotate: () => void;
  onRemove: () => void;
}) {
  return (
    <div className="space-y-4">
      <h2 className="text-base font-semibold text-slate-900">{FIXTURE_LABEL[fixture.kind]}</h2>
      <p className="text-sm text-slate-500">Guests see this on the floor. They cannot book it.</p>
      <div>
        <p className="mb-1.5 text-sm font-medium text-slate-700">Zone</p>
        <Segmented<TableZone>
          label="Zone"
          value={fixture.zone}
          onChange={onZone}
          options={[
            { value: "indoor", label: "Indoor" },
            { value: "outdoor", label: "Outdoor" },
          ]}
        />
      </div>
      <div className="flex gap-2 border-t border-slate-100 pt-4">
        <Button variant="secondary" block onClick={onRotate}>
          <RotateCw className="size-4" /> Rotate
        </Button>
        <Button variant="secondary" className="text-rose-600" aria-label="Remove landmark" onClick={onRemove}>
          <Trash2 className="size-4" />
        </Button>
      </div>
    </div>
  );
}
