import type { Metadata } from "next";
import { StaffCodeLogin } from "@/components/staff/code-login";

export const metadata: Metadata = { title: "Restaurant dashboard" };

export default async function StaffHomePage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const { error } = await searchParams;
  return <StaffCodeLogin error={error} />;
}
