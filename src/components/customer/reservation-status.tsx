import { Badge, type BadgeTone } from "@/components/ui/badge";
import type { ReservationStatus } from "@/lib/types";

export const RESERVATION_STATUS: Record<ReservationStatus, { label: string; tone: BadgeTone }> = {
  confirmed: { label: "Confirmed", tone: "blue" },
  seated: { label: "Seated", tone: "green" },
  completed: { label: "Completed", tone: "slate" },
  no_show: { label: "No-show", tone: "red" },
  cancelled: { label: "Cancelled", tone: "slate" },
};

export function ReservationStatusBadge({ status }: { status: ReservationStatus }) {
  const { label, tone } = RESERVATION_STATUS[status];
  return <Badge tone={tone}>{label}</Badge>;
}
