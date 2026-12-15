import { describe, expect, it } from "vitest";
import { supabaseUrlForBrowser } from "@/lib/supabase/client";

const local = "http://127.0.0.1:54321";

describe("supabaseUrlForBrowser", () => {
  it("keeps the local API when the site is opened on this machine", () => {
    expect(supabaseUrlForBrowser("http://127.0.0.1:3000", local)).toBe(local);
    expect(supabaseUrlForBrowser("http://localhost:3000", local)).toBe(local);
  });

  it("uses the public site itself, which forwards auth, when opened from a phone", () => {
    expect(supabaseUrlForBrowser("https://example.trycloudflare.com", local)).toBe("https://example.trycloudflare.com");
  });
});