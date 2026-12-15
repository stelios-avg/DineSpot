import Link from "next/link";
import { cn } from "@/lib/cn";

export function LogoMark({ className }: { className?: string }) {
  return <img src="/brand/mark.png" alt="" className={cn("size-8 object-contain", className)} />;
}

export function Logo({ href = "/", label }: { href?: string; label?: string }) {
  return (
    <Link href={href} className="flex items-center gap-2">
      <LogoMark className="size-9" />
      <img src="/brand/wordmark.png" alt="DineSpot" className="h-5 w-auto" />
      {label && (
        <span className="rounded-md bg-slate-900 px-1.5 py-0.5 text-[10px] font-semibold tracking-wide text-white uppercase">
          {label}
        </span>
      )}
    </Link>
  );
}
