import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Rein statische App: alles läuft im Browser, kein Server nötig.
  output: "export",
  trailingSlash: true,
  images: { unoptimized: true },
  reactStrictMode: true,
};

export default nextConfig;
