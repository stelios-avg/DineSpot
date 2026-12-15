import type { Metadata } from "next";
import { StaffCodeLogin } from "@/components/staff/code-login";

export const metadata: Metadata = { title: "Restaurant dashboard" };

export default function StaffHomePage() {
  return <StaffCodeLogin />;
}
