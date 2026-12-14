import { MobileTabBar, SiteHeader } from "@/components/customer/site-header";

export default function CustomerLayout({ children }: LayoutProps<"/">) {
  return (
    <>
      <SiteHeader />
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 pt-6 pb-28 sm:pb-12">{children}</main>
      <MobileTabBar />
    </>
  );
}
