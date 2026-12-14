"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Star } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { errorMessage } from "@/lib/errors";
import { cn } from "@/lib/cn";
import { DEFAULT_TIMEZONE, formatDateTime } from "@/lib/time";
import type { CustomerReservation } from "@/lib/queries";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { FormError, Textarea } from "@/components/ui/field";

/**
 * Post-visit verification. For a completed visit it asks for a rating; for a booking the venue
 * reported as a no-show it asks the guest to confirm or dispute that.
 */
export function FeedbackCard({
  reservation,
  onAnswered,
}: {
  reservation: CustomerReservation;
  onAnswered?: () => void;
}) {
  const router = useRouter();
  const reportedNoShow = reservation.status === "no_show";
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState("");
  const [pending, setPending] = useState<"attended" | "absent" | null>(null);
  const [error, setError] = useState<string | null>(null);

  const venueName = reservation.venue?.name ?? "the venue";
  const when = formatDateTime(reservation.reservation_time, reservation.venue?.timezone ?? DEFAULT_TIMEZONE);

  async function submit(attended: boolean) {
    if (attended && !reportedNoShow && rating === 0) {
      setError("Tap a star to rate your visit.");
      return;
    }
    setPending(attended ? "attended" : "absent");
    setError(null);
    const { error: rpcError } = await createClient().rpc("submit_visit_feedback", {
      p_reservation_id: reservation.id,
      p_attended: attended,
      p_rating: attended && rating > 0 ? rating : undefined,
      p_comment: comment.trim() || undefined,
    });
    setPending(null);
    if (rpcError) {
      setError(errorMessage(rpcError));
      return;
    }
    onAnswered?.();
    router.refresh();
  }

  return (
    <Card className={cn("p-5", reportedNoShow && "ring-amber-300")} data-testid="feedback-card">
      <p className="text-xs font-semibold tracking-wide text-brand-600 uppercase">
        {reportedNoShow ? "Please confirm" : "How was your visit?"}
      </p>
      <h3 className="mt-1 text-base font-semibold text-slate-900">
        {reportedNoShow ? `${venueName} told us you didn't arrive` : venueName}
      </h3>
      <p className="mt-0.5 text-sm text-slate-500">
        {when}
        {reportedNoShow && " · If you were there, let us know and we'll look into it."}
      </p>

      {!reportedNoShow && (
        <div className="mt-4 flex gap-1.5" role="radiogroup" aria-label="Rating">
          {[1, 2, 3, 4, 5].map((value) => (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={rating === value}
              aria-label={`${value} ${value === 1 ? "star" : "stars"}`}
              onClick={() => setRating(value)}
              className="rounded-lg p-1 hover:bg-amber-50"
            >
              <Star className={cn("size-8", value <= rating ? "fill-amber-400 text-amber-400" : "text-slate-300")} />
            </button>
          ))}
        </div>
      )}

      <Textarea
        className="mt-3"
        rows={2}
        maxLength={500}
        placeholder={reportedNoShow ? "Anything we should know? (optional)" : "Tell us more (optional)"}
        value={comment}
        onChange={(event) => setComment(event.target.value)}
        aria-label="Comment"
      />

      <div className="mt-3">
        <FormError message={error} />
      </div>

      <div className="mt-3 flex flex-wrap gap-2">
        <Button onClick={() => submit(true)} loading={pending === "attended"} disabled={pending !== null}>
          {reportedNoShow ? "I was there" : "Send feedback"}
        </Button>
        <Button variant="ghost" onClick={() => submit(false)} loading={pending === "absent"} disabled={pending !== null}>
          {reportedNoShow ? "That's right, I couldn't make it" : "I didn't go"}
        </Button>
      </div>
    </Card>
  );
}

export function FeedbackPrompts({ reservations }: { reservations: CustomerReservation[] }) {
  return (
    <div className="grid gap-3 md:grid-cols-2">
      {reservations.map((reservation) => (
        <FeedbackCard key={reservation.id} reservation={reservation} />
      ))}
    </div>
  );
}
