import { z } from "zod";

export const VENUE_CATEGORIES = [
  "Seafood",
  "Mediterranean",
  "Italian",
  "Steakhouse",
  "Asian",
  "Meze",
  "Cafe & Brunch",
  "Bar & Cocktails",
] as const;

export const createVenueAccountSchema = z.object({
  name: z.string().trim().min(2).max(120),
  category: z.enum(VENUE_CATEGORIES),
  city: z.string().trim().min(2).max(80),
  address: z.string().trim().min(4).max(160),
  ownerName: z.string().trim().min(2).max(80),
  email: z.string().trim().email().max(160),
  password: z.string().min(8).max(72),
});

export type CreateVenueAccount = z.infer<typeof createVenueAccountSchema>;
