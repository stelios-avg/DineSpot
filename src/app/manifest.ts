import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "DineSpot",
    short_name: "DineSpot",
    description: "Table reservations on a live floor plan, with in-app bill settlement.",
    start_url: "/",
    display: "standalone",
    background_color: "#f8fafc",
    theme_color: "#f85030",
    orientation: "any",
    categories: ["food", "lifestyle"],
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icons/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
    shortcuts: [
      { name: "My bookings", url: "/reservations" },
      { name: "Venue dashboard", url: "/merchant" },
    ],
  };
}
