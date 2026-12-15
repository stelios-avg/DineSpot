import { Suspense } from "react";
import type { Metadata } from "next";
import { StaffCodeLogin } from "@/components/staff/code-login";

export const metadata: Metadata = { title: "Restaurant dashboard" };

async function StaffHome({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  return <StaffCodeLogin error={error} />;
}

export default function StaffHomePage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  return (
    <Suspense fallback={<StaffCodeLogin />}>
      <StaffHome searchParams={searchParams} />
    </Suspense>
  );
}
