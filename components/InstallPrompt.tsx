"use client";

import { t } from "@/lib/i18n";

import { Download, MoreVertical, X } from "lucide-react";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

const DISMISS_KEY = "scanpdf-install-dismissed";

/** Zeigt auf der Startseite einen Hinweis bzw. Knopf, um die App zu installieren. */
export default function InstallPrompt() {
  const pathname = usePathname();
  const [event, setEvent] = useState<BeforeInstallPromptEvent | null>(null);
  const [showHint, setShowHint] = useState(false);
  const [hidden, setHidden] = useState(true);

  useEffect(() => {
    const standalone =
      window.matchMedia("(display-mode: standalone)").matches ||
      (navigator as unknown as { standalone?: boolean }).standalone === true;
    let dismissed = false;
    try {
      dismissed = localStorage.getItem(DISMISS_KEY) === "1";
    } catch {
      dismissed = false;
    }
    if (standalone || dismissed) return;
    setHidden(false);

    const onPrompt = (e: Event) => {
      e.preventDefault();
      setEvent(e as BeforeInstallPromptEvent);
    };
    const onInstalled = () => setHidden(true);
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    // Kommt kein Installations-Ereignis, Anleitung über das Chrome-Menü zeigen
    const t = setTimeout(() => setShowHint(true), 4000);
    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
      clearTimeout(t);
    };
  }, []);

  const dismiss = () => {
    setHidden(true);
    try {
      localStorage.setItem(DISMISS_KEY, "1");
    } catch {
      // ohne Speicher erscheint der Hinweis beim nächsten Mal erneut
    }
  };

  if (hidden || pathname !== "/" || (!event && !showHint)) return null;

  return (
    <div className="fixed inset-x-3 bottom-24 z-40 mx-auto max-w-md rounded-2xl bg-white p-3 shadow-xl ring-1 ring-zinc-200 dark:bg-zinc-900 dark:ring-zinc-800">
      <div className="flex items-start gap-3">
        <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-accent-600 text-white">
          <Download className="size-5" />
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold">{t("ScanPDF als App installieren")}</p>
          {event ? (
            <p className="mt-0.5 text-xs text-zinc-500">{t("Startet vom Startbildschirm und funktioniert offline.")}</p>
          ) : (
            <p className="mt-0.5 text-xs text-zinc-500">{(() => {
                const [a, b] = t("In Chrome oben rechts auf ⋮ tippen, dann „App installieren“ oder „Zum Startbildschirm hinzufügen“.").split("⋮");
                return (<>{a}<MoreVertical className="inline size-3.5 align-text-bottom" />{b}</>);
              })()}
            </p>
          )}
        </div>
        <button onClick={dismiss} aria-label={t("Hinweis schließen")} className="-m-1 flex size-9 items-center justify-center rounded-lg text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800">
          <X className="size-4" />
        </button>
      </div>
      {event && (
        <button
          onClick={async () => {
            await event.prompt();
            const { outcome } = await event.userChoice;
            setEvent(null);
            if (outcome === "accepted") setHidden(true);
          }}
          className="mt-3 h-11 w-full rounded-xl bg-accent-600 text-sm font-semibold text-white hover:bg-accent-700"
        >{t("Jetzt installieren")}
        </button>
      )}
    </div>
  );
}
