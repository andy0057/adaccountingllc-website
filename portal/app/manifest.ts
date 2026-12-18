import type { MetadataRoute } from "next";

// Lets clients add the portal to their phone's home screen like an app.
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "AD Accounting Client Portal",
    short_name: "AD Books",
    description: "Your books, receipts and questions for AD Accounting LLC.",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#f4f4f4",
    theme_color: "#004aad",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
