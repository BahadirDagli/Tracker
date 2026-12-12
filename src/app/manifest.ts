import type { MetadataRoute } from "next";

/** Lets the dashboard be installed on the phone's home screen. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "daymark — Habit Tracker",
    short_name: "daymark",
    start_url: "/",
    display: "standalone",
    background_color: "#f4f5f0",
    theme_color: "#2f5d48",
    lang: "de",
    icons: [
      { src: "/icon", sizes: "512x512", type: "image/png" },
      { src: "/apple-icon", sizes: "180x180", type: "image/png" },
    ],
  };
}
