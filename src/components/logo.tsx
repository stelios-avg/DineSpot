import Link from "next/link";
import { cn } from "@/lib/cn";

export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 512 512" className={cn("size-8", className)} aria-hidden="true">
      <rect width="512" height="512" rx="112" fill="#4f46e5" />
      <g fill="#c7d2fe">
        <rect x="212" y="78" width="88" height="36" rx="18" />
        <rect x="212" y="398" width="88" height="36" rx="18" />
        <rect x="78" y="212" width="36" height="88" rx="18" />
        <rect x="398" y="212" width="36" height="88" rx="18" />
      </g>
      <circle cx="256" cy="256" r="118" fill="#fff" />
      <path
        d="M203 258l36 36 72-76"
        fill="none"
        stroke="#4f46e5"
        strokeWidth="30"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function Logo({ href = "/", label }: { href?: string; label?: string }) {
  return (
    <Link href={href} className="flex items-center gap-2.5">
      <LogoMark />
      <span className="text-lg font-semibold tracking-tight text-slate-900">DineSpot</span>
      {label && (
        <span className="rounded-md bg-slate-900 px-1.5 py-0.5 text-[10px] font-semibold tracking-wide text-white uppercase">
          {label}
        </span>
      )}
    </Link>
  );
}
