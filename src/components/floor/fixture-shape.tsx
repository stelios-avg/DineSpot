import { FIXTURE_LABEL } from "@/lib/fixtures";
import type { FloorFixture } from "@/lib/types";

/** A landmark on the floor. It is drawn, not booked. */
export function FixtureShape({ fixture, selected = false }: { fixture: FloorFixture; selected?: boolean }) {
  return (
    <g transform={`rotate(${fixture.rotation})`} aria-hidden={false}>
      <rect
        x={-fixture.width / 2}
        y={-fixture.height / 2}
        width={fixture.width}
        height={fixture.height}
        rx={8}
        fill={selected ? "#fff7ed" : "#e2e8f0"}
        stroke={selected ? "#f85030" : "#475569"}
        strokeWidth={selected ? 3 : 1.5}
      />
      <text
        textAnchor="middle"
        dominantBaseline="central"
        fontSize={fixture.height < 30 ? 11 : 13}
        fontWeight={700}
        fill="#334155"
        style={{ userSelect: "none" }}
      >
        {FIXTURE_LABEL[fixture.kind]}
      </text>
    </g>
  );
}
