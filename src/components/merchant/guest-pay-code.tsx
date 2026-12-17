"use client";

import { useEffect, useState } from "react";
import QRCode from "qrcode";

/** The code the waiter shows. The guest opens it on their own phone. No account needed. */
export function GuestPayCode({ token }: { token: string }) {
  const [svg, setSvg] = useState<string | null>(null);
  const [url, setUrl] = useState<string | null>(null);

  useEffect(() => {
    const nextUrl = `${window.location.origin}/pay/${token}`;
    setUrl(nextUrl);
    let cancelled = false;
    QRCode.toString(nextUrl, { type: "svg", margin: 1, width: 180, color: { dark: "#0f172a", light: "#ffffff" } })
      .then((markup) => {
        if (!cancelled) setSvg(markup);
      })
      .catch(() => {
        if (!cancelled) setSvg(null);
      });
    return () => {
      cancelled = true;
    };
  }, [token]);

  return (
    <div className="mt-4 flex flex-col items-center gap-3 rounded-2xl bg-white p-4 text-center ring-1 ring-slate-200">
      {svg ? (
        <div className="size-44" dangerouslySetInnerHTML={{ __html: svg }} aria-label="Bill QR code" />
      ) : (
        <div className="size-44 animate-pulse rounded-xl bg-slate-100" />
      )}
      <p className="text-sm text-slate-600">
        Show this to the guest. They pay on their phone. If the DineSpot app is open, the bill is there too.
      </p>
      {url ? (
        <a href={url} className="text-sm font-semibold text-brand-600" target="_blank" rel="noreferrer">
          Open the bill
        </a>
      ) : null}
    </div>
  );
}
