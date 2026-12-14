import { Suspense } from "react";
import Link from "next/link";
import { CalendarCheck, LayoutDashboard, Search, ShieldCheck } from "lucide-react";
import { getSessionUser } from "@/lib/auth";
import { Logo } from "@/components/logo";
import { buttonClass } from "@/components/ui/button";
import { SignOutButton } from "@/components/sign-out-button";
import { BillWatcher } from "./bill-watcher";

async function UserNav() {
  const user = await getSessionUser();

  if (!user) {
    return (
      <div className="flex items-center gap-2">
        <Link href="/signup?type=venue" className="hidden px-2 text-sm font-medium text-slate-600 hover:text-slate-900 sm:block">
          For venues
        </Link>
        <Link href="/login" className={buttonClass({ variant: "secondary", size: "sm" })}>
          Sign in
        </Link>
      </div>
    );
  }

  return (
    <div className="flex items-center gap-1">
      {user.role === "merchant" && (
        <Link href="/merchant" className={buttonClass({ variant: "secondary", size: "sm" })}>
          <LayoutDashboard className="size-4" /> Venue dashboard
        </Link>
      )}
      {user.role === "super_admin" && (
        <Link href="/admin" className={buttonClass({ variant: "secondary", size: "sm" })}>
          <ShieldCheck className="size-4" /> Platform admin
        </Link>
      )}
      {user.role === "customer" && (
        <Link
          href="/reservations"
          className="hidden items-center gap-2 rounded-xl px-3 py-2 text-sm font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900 sm:inline-flex"
        >
          <CalendarCheck className="size-4" /> My bookings
        </Link>
      )}
      <span className="hidden max-w-32 truncate px-2 text-sm text-slate-500 md:block">{user.name}</span>
      <SignOutButton compact />
      {user.role === "customer" && <BillWatcher userId={user.id} />}
    </div>
  );
}

export function SiteHeader() {
  return (
    <header className="sticky top-0 z-30 border-b border-slate-200/70 bg-white/85 backdrop-blur">
      <div className="mx-auto flex h-14 max-w-6xl items-center justify-between px-4">
        <Logo />
        <Suspense fallback={<div className="h-9 w-24 animate-pulse rounded-xl bg-slate-100" />}>
          <UserNav />
        </Suspense>
      </div>
    </header>
  );
}

/** Thumb-reach navigation for the installed PWA on phones. */
export function MobileTabBar() {
  const tabs = [
    { href: "/", label: "Explore", icon: Search },
    { href: "/reservations", label: "My bookings", icon: CalendarCheck },
  ];
  return (
    <nav
      aria-label="Primary"
      className="safe-bottom fixed inset-x-0 bottom-0 z-30 border-t border-slate-200 bg-white/95 backdrop-blur sm:hidden"
    >
      <ul className="mx-auto grid max-w-md grid-cols-2">
        {tabs.map((tab) => (
          <li key={tab.href}>
            <Link
              href={tab.href}
              className="flex flex-col items-center gap-0.5 pt-2 pb-1 text-[11px] font-medium text-slate-600 hover:text-brand-600"
            >
              <tab.icon className="size-5" />
              {tab.label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
