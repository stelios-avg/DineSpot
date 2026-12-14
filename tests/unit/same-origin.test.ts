import { describe, expect, it } from "vitest";
import { ApiError } from "@/lib/api-error";
import { assertSameOrigin, browserPublicOrigin } from "@/lib/same-origin";

function call(headers: Record<string, string>) {
  return new Request("https://internal.platform/api/checkout/request", { method: "POST", headers });
}

describe("assertSameOrigin", () => {
  it("allows the app's own page even when Origin and Host differ", () => {
    const request = call({
      origin: "https://dinespot.example",
      host: "internal.platform",
      "x-forwarded-host": "internal.platform",
      "sec-fetch-site": "same-origin",
    });
    expect(() => assertSameOrigin(request)).not.toThrow();
    expect(browserPublicOrigin(request)).toBe("https://dinespot.example");
  });

  it("rejects a cross-site browser call", () => {
    expect(() => assertSameOrigin(call({ origin: "https://evil.example", "sec-fetch-site": "cross-site" }))).toThrow(
      ApiError,
    );
  });

  it("rejects a same-site call from another origin", () => {
    expect(() =>
      assertSameOrigin(call({ origin: "https://other.dinespot.example", "sec-fetch-site": "same-site" })),
    ).toThrow(ApiError);
  });

  it("rejects a call that carries neither fetch metadata nor an origin", () => {
    expect(() => assertSameOrigin(call({}))).toThrow(ApiError);
  });

  it("allows the phone app, which sends a bearer token and no browser origin", () => {
    expect(() => assertSameOrigin(call({ authorization: "Bearer access-token" }))).not.toThrow();
  });

  it("allows a non-browser client that sends an origin", () => {
    const request = call({ origin: "https://dinespot.example" });
    expect(() => assertSameOrigin(request)).not.toThrow();
    expect(browserPublicOrigin(request)).toBeNull();
  });

  it("ignores an origin a caller claims on a cross-site request", () => {
    const request = call({ origin: "https://evil.example", "sec-fetch-site": "cross-site" });
    expect(browserPublicOrigin(request)).toBeNull();
  });
});
