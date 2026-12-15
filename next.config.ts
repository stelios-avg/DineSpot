import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The site is opened from this machine and from the public tunnel, not only localhost.
  allowedDevOrigins: ["127.0.0.1", "*.trycloudflare.com"],
  cacheComponents: true,
  partialPrefetching: true,
  // Browsers ask for /favicon.ico regardless of the declared SVG icon.
  async rewrites() {
    return [{ source: "/favicon.ico", destination: "/icons/icon-192.png" }];
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
