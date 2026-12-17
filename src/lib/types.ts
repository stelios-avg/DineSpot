import type { Database } from "@/lib/supabase/database.types";

type Tables = Database["public"]["Tables"];
type Enums = Database["public"]["Enums"];

export type UserRole = Enums["user_role"];
export type ReservationStatus = Enums["reservation_status"];
export type PaymentMethod = Enums["payment_method"];
export type TransactionStatus = Enums["transaction_status"];
export type TableShape = Enums["table_shape"];
export type TableZone = Enums["table_zone"];
export type FloorFixtureKind = Enums["floor_fixture_kind"];

export type UserProfile = Pick<
  Tables["users"]["Row"],
  "id" | "name" | "email" | "phone" | "role" | "no_show_count"
>;
export type FloorTable = Tables["floor_tables"]["Row"];
export type FloorFixture = Tables["floor_fixtures"]["Row"];
export type Reservation = Tables["reservations"]["Row"];
export type Transaction = Tables["transactions"]["Row"];
export type CommissionLedgerEntry = Tables["commission_ledger"]["Row"];
export type CommissionInvoice = Tables["commission_invoices"]["Row"];
export type TerminalReader = Tables["venue_terminal_readers"]["Row"];
export type PlatformSettings = Tables["platform_settings"]["Row"];

/** The columns of `venues` that are readable through the Data API. */
export const VENUE_COLUMNS =
  "id, owner_id, name, description, category, address, city, country, timezone, cover_image_url, opens_at, closes_at, reservation_duration_minutes, is_active, stripe_onboarding_complete, created_at" as const;

export type Venue = Pick<
  Tables["venues"]["Row"],
  | "id"
  | "owner_id"
  | "name"
  | "description"
  | "category"
  | "address"
  | "city"
  | "country"
  | "timezone"
  | "cover_image_url"
  | "opens_at"
  | "closes_at"
  | "reservation_duration_minutes"
  | "is_active"
  | "stripe_onboarding_complete"
  | "created_at"
>;

export type VenueAccount = Database["public"]["Functions"]["get_venue_account"]["Returns"][number];
export type VenueSearchResult = Database["public"]["Functions"]["search_venues"]["Returns"][number];
export type CustomerBill = Database["public"]["Functions"]["get_my_bills"]["Returns"][number];
export type AdminVenueStats = Database["public"]["Functions"]["admin_venue_stats"]["Returns"][number];

export type TableAvailability = "available" | "reserved" | "occupied";

export const VENUE_CATEGORIES = [
  "Mediterranean",
  "Seafood",
  "Italian",
  "Steakhouse",
  "Asian",
  "Meze",
  "Cafe & Brunch",
  "Bar & Cocktails",
] as const;

export const CITIES = ["Nicosia", "Limassol", "Larnaca", "Paphos", "Ayia Napa"] as const;

export type MerchantFinancials = {
  bookings: { app_bookings: number; completed: number; no_shows: number; cancelled: number; walk_ins: number };
  totals: {
    revenue: number;
    digital_revenue: number;
    cash_revenue: number;
    platform_fees: number;
    platform_fees_digital: number;
    platform_fees_cash: number;
    netted_cash_fees: number;
    processing_fees_passed_through: number;
    paid_bills: number;
  };
  daily: { day: string; revenue: number; platform_fees: number; net_digital_transfer: number; bills: number }[];
};

export type AdminOverview = {
  venues: number;
  active_venues: number;
  stripe_connected_venues: number;
  customers: number;
  gmv: number;
  digital_gmv: number;
  cash_gmv: number;
  commission_earned: number;
  commission_collected: number;
  commission_outstanding: number;
  app_bookings: number;
  no_shows: number;
  disputed_no_shows: number;
  monthly: { month: string; gmv: number; commission: number }[];
};
