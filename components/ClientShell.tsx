"use client";

import dynamic from "next/dynamic";
import { useEffect } from "react";
import { requestPersistentStorage } from "@/lib/db";
import { loadLocale } from "@/lib/i18n";

const OcrQueue = dynamic(() => loadLocale().then(() => import("./OcrQueue")), { ssr: false });
const Toaster = dynamic(() => loadLocale().then(() => import("./ui").then((m) => m.Toaster)), { ssr: false });
const InstallPrompt = dynamic(() => loadLocale().then(() => import("./InstallPrompt")), { ssr: false });

export default function ClientShell() {
  useEffect(() => {
    if ("serviceWorker" in navigator && process.env.NODE_ENV === "production") {
      navigator.serviceWorker.register("/sw.js").catch((e) => console.warn("Service Worker nicht registriert", e));
    }
    requestPersistentStorage();
  }, []);
  return (
    <>
      <OcrQueue />
      <Toaster />
      <InstallPrompt />
    </>
  );
}
