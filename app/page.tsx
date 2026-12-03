"use client";

import dynamic from "next/dynamic";
import { FullScreenLoader } from "@/components/ui";
import { loadLocale } from "@/lib/i18n";

const Home = dynamic(() => loadLocale().then(() => import("@/components/home/Home")), {
  ssr: false,
  // Noch ohne Übersetzung – daher nur das Lade-Symbol
  loading: () => <FullScreenLoader label="" />,
});

export default function Page() {
  return <Home />;
}
