import type { Metadata, Viewport } from "next";
import "./globals.css";
import "./pdf-annotations.css";
import ClientShell from "@/components/ClientShell";

export const metadata: Metadata = {
  title: "ScanPDF",
  description: "Privater Dokumenten-Scanner und PDF-Reader – alles läuft lokal im Browser.",
  applicationName: "ScanPDF",
  appleWebApp: { capable: true, title: "ScanPDF", statusBarStyle: "black-translucent" },
  icons: { apple: "/icons/apple-touch-icon.png" },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#fafafa" },
    { media: "(prefers-color-scheme: dark)", color: "#09090b" },
  ],
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="de">
      <body>
        {children}
        <ClientShell />
      </body>
    </html>
  );
}
