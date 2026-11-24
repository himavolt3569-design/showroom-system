import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Central Showroom ERP & Offline POS",
    short_name: "ShowroomPOS",
    description:
      "Offline-first Supply Chain, Dispatch & Mobile Barcode POS ERP across all 7 Provinces of Nepal.",
    start_url: "/pos",
    display: "standalone",
    background_color: "#f8fafc",
    theme_color: "#0f172a",
    orientation: "portrait",
    icons: [
      {
        src: "/favicon.ico",
        sizes: "64x64 32x32 24x24 16x16",
        type: "image/x-icon",
      },
    ],
  };
}
