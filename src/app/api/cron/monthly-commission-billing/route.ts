import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { runMonthlyCommissionBilling } from "@/lib/payments/service";

function authorised(request: Request): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  const given = Buffer.from(request.headers.get("authorization") ?? "");
  const expected = Buffer.from(`Bearer ${secret}`);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/**
 * Month-end fallback: bills each venue's remaining unpaid cash commission to its saved SEPA
 * mandate or card. Scheduled for the 1st of the month (see vercel.json) and covers the
 * previous calendar month. Safe to re-run: a venue has at most one open invoice.
 */
export async function GET(request: Request) {
  if (!authorised(request)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const now = new Date();
  const periodEnd = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 0));
  const periodStart = new Date(Date.UTC(periodEnd.getUTCFullYear(), periodEnd.getUTCMonth(), 1));
  try {
    const results = await runMonthlyCommissionBilling(
      periodStart.toISOString().slice(0, 10),
      periodEnd.toISOString().slice(0, 10),
    );
    return NextResponse.json({ ok: true, results });
  } catch (error) {
    console.error("Monthly commission billing failed", error);
    return NextResponse.json({ error: "Billing run failed" }, { status: 500 });
  }
}

export const POST = GET;
