/** Accounts created by `npm run seed` for local development. */
export const DEMO_PASSWORD = "DineSpot-demo-1";

export const DEMO_ACCOUNTS = [
  { label: "Guest", description: "Maria — books tables and pays in-app", email: "maria@demo.dinespot.app" },
  { label: "Venue", description: "Ammos Seaside Kitchen — floor plan, live floor, checkout", email: "owner@demo.dinespot.app" },
  { label: "Platform owner", description: "GMV, commission and anomaly flags", email: "admin@demo.dinespot.app" },
] as const;

export const showDemoAccounts = process.env.NEXT_PUBLIC_SHOW_DEMO_ACCOUNTS === "true";
