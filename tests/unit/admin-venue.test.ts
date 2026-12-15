import { describe, expect, it } from "vitest";
import { createVenueAccountSchema } from "@/lib/admin-venue";

describe("createVenueAccountSchema", () => {
  it("accepts a restaurant and its account", () => {
    const parsed = createVenueAccountSchema.parse({
      name: "Tocayo",
      category: "Mediterranean",
      city: "Limassol",
      address: "Agiou Andreou 12",
      ownerName: "Maria",
      email: "tocayo@example.com",
      password: "long-enough",
    });
    expect(parsed.email).toBe("tocayo@example.com");
  });

  it("rejects a short password and an unknown category", () => {
    expect(createVenueAccountSchema.safeParse({
      name: "Tocayo",
      category: "Pizza",
      city: "Limassol",
      address: "Agiou Andreou 12",
      ownerName: "Maria",
      email: "tocayo@example.com",
      password: "short",
    }).success).toBe(false);
  });
});
