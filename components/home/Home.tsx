"use client";

import { t } from "@/lib/i18n";

import { useLiveQuery } from "dexie-react-hooks";
import { FolderOpen, House, LayoutGrid } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { db, type DocRecord } from "@/lib/db";
import { LIBRARY_EVENTS, setPendingImages, TAB_KEY, type HomeTab, type ReaderTool } from "@/lib/handoff";
import { formatDate } from "@/lib/util";
import Library from "../library/Library";
import { Sheet, cx, toast, useThumbUrl } from "../ui";
import StartTab from "./StartTab";
import ToolsTab from "./ToolsTab";
import type { ToolAction } from "./tools";

const TABS: { id: HomeTab; label: string; icon: typeof House }[] = [
  { id: "start", label: t("Startseite"), icon: House },
  { id: "dateien", label: t("Dateien"), icon: FolderOpen },
  { id: "werkzeuge", label: t("Werkzeuge"), icon: LayoutGrid },
];

const PICKER_TITLES: Partial<Record<ReaderTool, string>> = {
  fill: "Welches Dokument ausfüllen?",
  sign: "Welches Dokument unterschreiben?",
  draw: "Welches Dokument markieren?",
  redact: "Welches Dokument schwärzen?",
  watermark: "Wasserzeichen für welches Dokument?",
  pages: "Seiten welches Dokuments bearbeiten?",
  compress: "Welches Dokument verkleinern?",
  password: "Welches Dokument schützen?",
  text: "Text aus welchem Dokument?",
  word: "Welches Dokument zu Word?",
  images: "Welches Dokument als Bilder?",
  print: "Welches Dokument drucken?",
  share: "Welches Dokument teilen?",
};

function readTab(): HomeTab {
  const q = new URLSearchParams(window.location.search).get("tab");
  if (q === "dateien" || q === "werkzeuge" || q === "start") {
    try {
      sessionStorage.setItem(TAB_KEY, q);
    } catch {
      /* privater Modus */
    }
    return q;
  }
  try {
    const s = sessionStorage.getItem(TAB_KEY);
    if (s === "dateien" || s === "werkzeuge" || s === "start") return s;
  } catch {
    /* privater Modus */
  }
  return "start";
}

export default function Home() {
  const router = useRouter();
  const [tab, setTabState] = useState<HomeTab | null>(null);
  const [picker, setPicker] = useState<ReaderTool | null>(null);
  const imageInput = useRef<HTMLInputElement>(null);
  const docs = useLiveQuery(() => db.documents.orderBy("updatedAt").reverse().toArray(), []);

  useEffect(() => {
    setTabState(readTab());
  }, []);

  const setTab = (t: HomeTab) => {
    setTabState(t);
    try {
      sessionStorage.setItem(TAB_KEY, t);
    } catch {
      /* egal */
    }
    const url = new URL(window.location.href);
    url.searchParams.set("tab", t);
    window.history.replaceState(null, "", url.pathname + url.search);
    window.scrollTo({ top: 0 });
  };

  const run = (action: ToolAction) => {
    switch (action.kind) {
      case "scan":
        router.push(action.mode ? `/scan/?mode=${action.mode}` : "/scan/");
        break;
      case "importImages":
        imageInput.current?.click();
        break;
      case "importPdf":
        setTab("dateien");
        // Synchron im Klick auslösen, damit der Dateidialog geöffnet werden darf
        window.dispatchEvent(new Event(LIBRARY_EVENTS.import));
        break;
      case "merge":
        if ((docs?.length ?? 0) < 2) {
          toast(t("Zum Zusammenfügen werden mindestens zwei Dokumente benötigt."));
          return;
        }
        setTab("dateien");
        window.dispatchEvent(new Event(LIBRARY_EVENTS.select));
        toast(t("Dokumente in der gewünschten Reihenfolge antippen"));
        break;
      case "doc":
        if (!docs?.length) {
          toast(t("Noch keine Dokumente – scanne oder importiere zuerst eines."));
          return;
        }
        setPicker(action.tool);
        break;
    }
  };

  const openDoc = (id: number, tool?: ReaderTool) => router.push(`/reader/?id=${id}${tool ? `&tool=${tool}` : ""}`);

  if (!tab) return null;

  return (
    <div className="min-h-dvh">
      {/* Alle Ansichten bleiben eingehängt, damit Import, Teilen-Ziel und Suche jederzeit funktionieren */}
      <div hidden={tab !== "start"}>
        <StartTab
          docs={docs}
          onRun={run}
          onOpenDoc={openDoc}
          onShowAll={() => setTab("dateien")}
          onShowTools={() => setTab("werkzeuge")}
          onSearch={() => {
            setTab("dateien");
            window.dispatchEvent(new Event(LIBRARY_EVENTS.search));
          }}
        />
      </div>
      <div hidden={tab !== "dateien"}>
        <Library withNav />
      </div>
      <div hidden={tab !== "werkzeuge"}>
        <ToolsTab onRun={run} />
      </div>

      <nav
        className="safe-bottom fixed inset-x-0 bottom-0 z-40 border-t border-zinc-200 bg-white/95 backdrop-blur dark:border-zinc-800 dark:bg-zinc-900/95"
        aria-label={t("Hauptnavigation")}
      >
        <div className="mx-auto grid h-16 max-w-3xl grid-cols-3">
          {TABS.map((t) => {
            const Icon = t.icon;
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                onClick={() => setTab(t.id)}
                aria-current={active ? "page" : undefined}
                className={cx(
                  "flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium",
                  active ? "text-accent-600 dark:text-accent-100" : "text-zinc-500"
                )}
              >
                <Icon className={cx("size-6", active && "fill-accent-600/15")} strokeWidth={active ? 2.2 : 1.8} />
                {t.label}
              </button>
            );
          })}
        </div>
      </nav>

      <input
        ref={imageInput}
        type="file"
        accept="image/*"
        multiple
        hidden
        aria-label={t("Bilder für neues Dokument auswählen")}
        onChange={(e) => {
          const files = Array.from(e.target.files ?? []);
          e.target.value = "";
          if (!files.length) return;
          setPendingImages(files);
          router.push("/scan/?import=1");
        }}
      />

      <Sheet open={picker !== null} onClose={() => setPicker(null)} title={picker && PICKER_TITLES[picker] ? t(PICKER_TITLES[picker]!) : t("Dokument wählen")}>
        <ul className="-mx-1 flex max-h-[60vh] flex-col gap-1 overflow-y-auto">
          {docs?.map((d) => (
            <PickerRow
              key={d.id}
              doc={d}
              onPick={() => {
                const tool = picker!;
                setPicker(null);
                openDoc(d.id!, tool);
              }}
            />
          ))}
        </ul>
      </Sheet>
    </div>
  );
}

function PickerRow({ doc, onPick }: { doc: DocRecord; onPick: () => void }) {
  const thumb = useThumbUrl(doc.thumbnail, `${doc.id}:${doc.updatedAt}`);
  return (
    <li>
      <button onClick={onPick} className="flex w-full items-center gap-3 rounded-xl p-2 text-start hover:bg-zinc-100 dark:hover:bg-zinc-800">
        <span className="flex h-14 w-11 shrink-0 items-center justify-center overflow-hidden rounded-md bg-zinc-100 ring-1 ring-zinc-200 dark:bg-zinc-800 dark:ring-zinc-700">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {thumb && <img src={thumb} alt="" className="size-full object-cover object-top" />}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-semibold">{doc.title}</span>
          <span className="block text-xs text-zinc-500">
            {formatDate(doc.updatedAt)} · {doc.pageCount} {doc.pageCount === 1 ? t("Seite") : t("Seiten")}
          </span>
        </span>
      </button>
    </li>
  );
}
