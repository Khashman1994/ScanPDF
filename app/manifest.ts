import type { MetadataRoute } from "next";

export const dynamic = "force-static";

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "ScanPDF – Scanner & PDF-Reader",
    short_name: "ScanPDF",
    description: "Dokumente scannen, Text erkennen, PDFs lesen, bearbeiten und unterschreiben – alles lokal auf dem Gerät.",
    start_url: "/",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#09090b",
    theme_color: "#1d4ed8",
    lang: "de",
    categories: ["productivity", "utilities"],
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
    shortcuts: [{ name: "Neuer Scan", url: "/scan/", icons: [{ src: "/icons/icon-192.png", sizes: "192x192" }] }],
    file_handlers: [{ action: "/", accept: { "application/pdf": [".pdf"] } }],
    share_target: {
      action: "/share-target/",
      method: "POST",
      enctype: "multipart/form-data",
      params: { title: "title", text: "text", files: [{ name: "files", accept: ["application/pdf", ".pdf"] }] },
    },
  } as MetadataRoute.Manifest;
}
