"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { BarChart3, CalendarClock, LayoutGrid, PencilRuler, Settings } from "lucide-react";
import { cn } from "@/lib/cn";
import { Logo, LogoMark } from "@/components/logo";
import { SignOutButton } from "@/components/sign-out-button";

const LINKS = [
  { href: "/merchant", label: "Live floor", icon: LayoutGrid },
  { href: "/merchant/reservations", label: "Reservations", icon: CalendarClock },
  { href: "/merchant/floor-plan", label: "Floor plan", icon: PencilRuler },
  { href: "/merchant/financials", label: "Financials", icon: BarChart3 },
  { href: "/merchant/settings", label: "Settings", icon: Settings },
];

/** Sidebar on desktops and landscape tablets, top bar with tabs on portrait tablets and phones. */
export function MerchantNav({ venueName }: { venueName: ReactNode }) {
  const pathname = usePathname();
  const isActive = (href: string) => (href === "/merchant" ? pathname === href : pathname.startsWith(href));

  return (
    <>
      {/* Landscape tablets get an icon rail so the floor keeps the width; desktops get labels. */}
      <aside className="sticky top-0 hidden h-dvh w-[4.5rem] shrink-0 flex-col border-r border-slate-200 bg-white lg:flex xl:w-60">
        <div className="px-4 pt-5 pb-4 xl:px-5">
          <div className="hidden xl:block">
            <Logo href="/merchant" label="Venue" />
            <div className="mt-4 truncate text-sm font-medium text-slate-500">{venueName}</div>
          </div>
          <Link href="/merchant" aria-label="DineSpot for venues" className="flex justify-center xl:hidden">
            <LogoMark className="size-9" />
          </Link>
        </div>
        <nav aria-label="Venue" className="flex-1 space-y-1 px-3">
          {LINKS.map((link) => (
            <Link
              key={link.href}
              href={link.href}
              title={link.label}
              aria-label={link.label}
              aria-current={isActive(link.href) ? "page" : undefined}
              className={cn(
                "flex h-12 items-center justify-center gap-3 rounded-xl text-sm font-medium transition-colors xl:h-11 xl:justify-start xl:px-3",
                isActive(link.href) ? "bg-brand-50 text-brand-700" : "text-slate-600 hover:bg-slate-100 hover:text-slate-900",
              )}
            >
              <link.icon className="size-5 shrink-0" />
              <span className="hidden xl:inline">{link.label}</span>
            </Link>
          ))}
        </nav>
        <div className="border-t border-slate-100 p-3">
          <div className="hidden xl:block">
            <SignOutButton className="w-full" />
          </div>
          <div className="flex justify-center xl:hidden">
            <SignOutButton compact className="p-3" />
          </div>
        </div>
      </aside>

      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur lg:hidden">
        <div className="flex h-14 items-center justify-between gap-3 px-4">
          <Logo href="/merchant" label="Venue" />
          <div className="flex min-w-0 items-center gap-1">
            <span className="hidden truncate text-sm font-medium text-slate-500 sm:block">{venueName}</span>
            <SignOutButton compact />
          </div>
        </div>
        <nav aria-label="Venue" className="flex gap-1 overflow-x-auto px-3 pb-2 [scrollbar-width:none]">
          {LINKS.map((link) => (
            <Link
              key={link.href}
              href={link.href}
              aria-current={isActive(link.href) ? "page" : undefined}
              className={cn(
                "flex h-10 shrink-0 items-center gap-2 rounded-xl px-3 text-sm font-medium",
                isActive(link.href) ? "bg-brand-50 text-brand-700" : "text-slate-600 hover:bg-slate-100",
              )}
            >
              <link.icon className="size-4" />
              {link.label}
            </Link>
          ))}
        </nav>
      </header>
    </>
  );
}
