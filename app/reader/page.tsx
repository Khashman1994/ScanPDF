"use client";

import dynamic from "next/dynamic";
import { FullScreenLoader } from "@/components/ui";
import { loadLocale } from "@/lib/i18n";

const Reader = dynamic(() => loadLocale().then(() => import("@/components/reader/Reader")), {
  ssr: false,
  // Noch ohne Übersetzung – daher nur das Lade-Symbol
  loading: () => <FullScreenLoader label="" />,
});

export default function ReaderPage() {
  return <Reader />;
}
