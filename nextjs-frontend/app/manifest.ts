import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Daymark — Personal workspace",
    short_name: "Daymark",
    description: "Tasks, projects, planning, habits, goals and focus.",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#f7f8fc",
    theme_color: "#3155ff",
    icons: [
      { src: "/icons/daymark-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/daymark-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
    ],
  };
}
