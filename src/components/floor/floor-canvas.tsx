"use client";

import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { MoveHorizontal } from "lucide-react";
import type { FloorFixture, FloorTable, TableZone } from "@/lib/types";
import { cn } from "@/lib/cn";
import { FixtureShape } from "./fixture-shape";
import { STATUS_PALETTE, TableShape, type TableVisualStatus } from "./table-shape";
import { CANVAS_HEIGHT, CANVAS_WIDTH } from "@/lib/floor-geometry";

export { CANVAS_HEIGHT, CANVAS_WIDTH };

/** Shared backdrop: a tiled floor indoors, a planted terrace outdoors. */
export function FloorBackdrop({ zone, patternId, x, y, width, height }: {
  zone: TableZone;
  patternId: string;
  x: number;
  y: number;
  width: number;
  height: number;
}) {
  return (
    <>
      <defs>
        <pattern id={patternId} width="50" height="50" patternUnits="userSpaceOnUse">
          {zone === "indoor" ? (
            <path d="M 50 0 L 0 0 0 50" fill="none" stroke="#e2e8f0" strokeWidth="1" />
          ) : (
            <circle cx="25" cy="25" r="2" fill="#a7f3d0" />
          )}
        </pattern>
      </defs>
      <rect x={x} y={y} width={width} height={height} fill={zone === "indoor" ? "#f8fafc" : "#f0fdf4"} />
      <rect x={x} y={y} width={width} height={height} fill={`url(#${patternId})`} />
    </>
  );
}

function viewBoxFor(items: { pos_x: number; pos_y: number; width: number; height: number }[], fit: boolean) {
  if (!fit || items.length === 0) return { x: 0, y: 0, width: CANVAS_WIDTH, height: CANVAS_HEIGHT };

  const padding = 55;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const table of items) {
    // Use the diagonal so rotated tables and their chairs always fit.
    const reach = Math.hypot(table.width, table.height) / 2 + 12;
    minX = Math.min(minX, table.pos_x - reach);
    maxX = Math.max(maxX, table.pos_x + reach);
    minY = Math.min(minY, table.pos_y - reach);
    maxY = Math.max(maxY, table.pos_y + reach);
  }
  let width = maxX - minX + padding * 2;
  let height = maxY - minY + padding * 2;
  let x = minX - padding;
  let y = minY - padding;

  // Keep a sane shape so a single row of tables does not become a thin strip.
  const minWidth = 460;
  const minHeight = 300;
  if (width < minWidth) {
    x -= (minWidth - width) / 2;
    width = minWidth;
  }
  if (height < minHeight) {
    y -= (minHeight - height) / 2;
    height = minHeight;
  }
  return { x, y, width, height };
}

export type FloorCanvasProps = {
  tables: FloorTable[];
  fixtures?: FloorFixture[];
  zone: TableZone;
  statusFor: (table: FloorTable) => TableVisualStatus;
  captionFor?: (table: FloorTable) => string | null | undefined;
  /** Screen-reader description of a table's state, e.g. "available". */
  describe?: (table: FloorTable) => string;
  isDisabled?: (table: FloorTable) => boolean;
  selectedId?: string | null;
  onSelect?: (table: FloorTable) => void;
  /** Crop the view to the tables instead of showing the whole 1000 x 700 floor. */
  fit?: boolean;
  className?: string;
};

/**
 * Smallest drawing scale, in CSS pixels per floor unit. On screens too narrow for it the map
 * scrolls sideways instead of shrinking tables below a comfortable tap size.
 */
const MIN_SCALE = 0.7;
const NO_FIXTURES: FloorFixture[] = [];

export function FloorCanvas({
  tables,
  fixtures = NO_FIXTURES,
  zone,
  statusFor,
  captionFor,
  describe,
  isDisabled,
  selectedId,
  onSelect,
  fit = false,
  className,
}: FloorCanvasProps) {
  const patternId = useId();
  const zoneTables = useMemo(() => tables.filter((table) => table.zone === zone), [tables, zone]);
  const zoneFixtures = useMemo(() => fixtures.filter((fixture) => fixture.zone === zone), [fixtures, zone]);
  const box = useMemo(() => viewBoxFor([...zoneTables, ...zoneFixtures], fit), [zoneTables, zoneFixtures, fit]);
  const minWidth = Math.round(box.width * MIN_SCALE);

  const scrollerRef = useRef<HTMLDivElement>(null);
  const [scrolls, setScrolls] = useState(false);
  useEffect(() => {
    const scroller = scrollerRef.current;
    if (!scroller) return;
    const observer = new ResizeObserver(() => setScrolls(scroller.scrollWidth > scroller.clientWidth + 1));
    observer.observe(scroller);
    return () => observer.disconnect();
  }, [minWidth]);

  return (
    <div className="min-w-0">
      <div ref={scrollerRef} className="overflow-x-auto overscroll-x-contain rounded-2xl ring-1 ring-slate-200">
        <svg
          viewBox={`${box.x} ${box.y} ${box.width} ${box.height}`}
          className={cn("block w-full", className)}
          style={{ aspectRatio: `${box.width} / ${box.height}`, minWidth }}
          role="group"
          aria-label={`${zone === "indoor" ? "Indoor" : "Outdoor"} floor plan`}
        >
          <FloorBackdrop zone={zone} patternId={patternId} x={box.x} y={box.y} width={box.width} height={box.height} />
          {zoneFixtures.map((fixture) => (
            <g key={fixture.id} transform={`translate(${fixture.pos_x} ${fixture.pos_y})`}>
              <FixtureShape fixture={fixture} />
            </g>
          ))}
          {zoneTables.map((table) => {
            const status = statusFor(table);
            const disabled = isDisabled?.(table) ?? false;
            const interactive = Boolean(onSelect) && !disabled;
            const label = `Table ${table.table_number}, ${table.capacity} seats, ${
              describe?.(table) ?? STATUS_PALETTE[status].label.toLowerCase()
            }`;
            return (
              <g
                key={table.id}
                transform={`translate(${table.pos_x} ${table.pos_y})`}
                role={onSelect ? "button" : "img"}
                aria-label={label}
                aria-disabled={onSelect ? disabled : undefined}
                aria-pressed={onSelect ? selectedId === table.id : undefined}
                tabIndex={interactive ? 0 : undefined}
                onClick={interactive ? () => onSelect?.(table) : undefined}
                onKeyDown={
                  interactive
                    ? (event: KeyboardEvent<SVGGElement>) => {
                        if (event.key === "Enter" || event.key === " ") {
                          event.preventDefault();
                          onSelect?.(table);
                        }
                      }
                    : undefined
                }
                className={cn(
                  "outline-none transition-opacity",
                  interactive && "cursor-pointer hover:opacity-85 focus-visible:opacity-85",
                  disabled && onSelect && "cursor-not-allowed",
                )}
                data-table-number={table.table_number}
                data-status={status}
              >
                <TableShape
                  table={table}
                  status={status}
                  selected={selectedId === table.id}
                  caption={captionFor?.(table)}
                />
              </g>
            );
          })}
          {zoneTables.length === 0 && zoneFixtures.length === 0 && (
            <text
              x={box.x + box.width / 2}
              y={box.y + box.height / 2}
              textAnchor="middle"
              fontSize={22}
              fill="#94a3b8"
            >
              No tables in this area
            </text>
          )}
        </svg>
      </div>
      {scrolls && (
        <p className="mt-2 flex items-center justify-center gap-1.5 text-xs text-slate-500">
          <MoveHorizontal className="size-3.5" /> Swipe the map sideways to see every table
        </p>
      )}
    </div>
  );
}

export function StatusLegend({ statuses }: { statuses: TableVisualStatus[] }) {
  return (
    <ul className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs font-medium text-slate-600">
      {statuses.map((status) => (
        <li key={status} className="flex items-center gap-1.5">
          <span
            className="size-3 rounded-full ring-2 ring-inset"
            style={{
              backgroundColor: STATUS_PALETTE[status].fill,
              // @ts-expect-error Tailwind ring colour custom property
              "--tw-ring-color": STATUS_PALETTE[status].stroke,
            }}
          />
          {STATUS_PALETTE[status].label}
        </li>
      ))}
    </ul>
  );
}
