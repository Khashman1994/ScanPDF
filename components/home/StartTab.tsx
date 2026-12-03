"use client";

import { t } from "@/lib/i18n";

import { Camera, ChevronRight, Eye, FileText, LayoutGrid, ScanText, Search, Share2 } from "lucide-react";
import Link from "next/link";
import type { DocRecord } from "@/lib/db";
import type { ReaderTool } from "@/lib/handoff";
import { formatDate } from "@/lib/util";
import { useThumbUrl } from "../ui";
import { START_TOOLS, TOOLS, ToolTile, type ToolAction } from "./tools";

export default function StartTab({
  docs,
  onRun,
  onOpenDoc,
  onShowAll,
  onShowTools,
  onSearch,
}: {
  docs: DocRecord[] | undefined;
  onRun: (a: ToolAction) => void;
  onOpenDoc: (id: number, tool?: ReaderTool) => void;
  onShowAll: () => void;
  onShowTools: () => void;
  onSearch: () => void;
}) {
  const [latest, ...rest] = docs ?? [];
  return (
    <div className="mx-auto min-h-dvh max-w-3xl pb-40">
      <header className="safe-top bg-gradient-to-b from-accent-50 to-zinc-50 px-4 pt-3 pb-2 dark:from-accent-600/10 dark:to-zinc-950">
        <div className="flex items-center gap-2">
          <button
            onClick={onSearch}
            className="flex h-12 flex-1 items-center gap-3 rounded-2xl bg-white px-4 text-start text-zinc-400 shadow-sm ring-1 ring-zinc-200 dark:bg-zinc-900 dark:ring-zinc-800"
            aria-label={t("Dokumente durchsuchen")}
          >
            <Search className="size-5" />
            <span className="text-[15px]">{t("Suchen – auch im Text")}</span>
          </button>
        </div>

        <div className="mt-4 grid grid-cols-4 gap-x-1 gap-y-1" role="list" aria-label={t("Schnellzugriff")}>
          {START_TOOLS.map((id) => (
            <div role="listitem" key={id}>
              <ToolTile tool={TOOLS[id]} onClick={() => onRun(TOOLS[id].action)} />
            </div>
          ))}
          <div role="listitem">
            <ToolTile
              tool={{ label: t("Alle"), icon: <LayoutGrid className="size-6" />, tint: "bg-zinc-100 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-200" }}
              label={t("Alle Werkzeuge")}
              onClick={onShowTools}
            />
          </div>
        </div>
      </header>

      <section className="mt-2 rounded-t-3xl bg-white px-4 pt-5 pb-4 dark:bg-zinc-900">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-xl font-bold">{t("Letzte Dokumente")}</h2>
          {!!docs?.length && (
            <button onClick={onShowAll} className="flex items-center gap-0.5 text-sm text-zinc-500">{t("Alle anzeigen")}{" "}<ChevronRight className="rtl:-scale-x-100 size-4" />
            </button>
          )}
        </div>

        {docs === undefined ? null : !latest ? (
          <div className="flex flex-col items-center rounded-2xl bg-zinc-50 px-6 py-10 text-center dark:bg-zinc-800/50">
            <ScanText className="mb-3 size-10 text-accent-600" />
            <p className="font-semibold">{t("Noch keine Dokumente")}</p>
            <p className="mt-1 max-w-xs text-sm text-zinc-500">{t("Scanne dein erstes Dokument oder importiere eine PDF. Alles bleibt auf diesem Gerät.")}</p>
          </div>
        ) : (
          <>
            <LatestCard doc={latest} onOpenDoc={onOpenDoc} />
            <ul className="mt-2 divide-y divide-zinc-100 dark:divide-zinc-800">
              {rest.slice(0, 4).map((d) => (
                <CompactRow key={d.id} doc={d} onOpen={() => onOpenDoc(d.id!)} />
              ))}
            </ul>
          </>
        )}
      </section>

      <Link
        href="/scan/"
        aria-label={t("Neuen Scan starten")}
        className="fixed end-5 bottom-[calc(5.5rem+env(safe-area-inset-bottom))] z-30 grid size-16 place-items-center rounded-full bg-accent-600 text-white shadow-xl shadow-accent-600/30 active:scale-95"
      >
        <Camera className="size-7" />
      </Link>
    </div>
  );
}

function Meta({ doc }: { doc: DocRecord }) {
  return (
    <span className="block text-sm text-zinc-500">
      {formatDate(doc.updatedAt)} · {doc.pageCount} {doc.pageCount === 1 ? t("Seite") : t("Seiten")}
    </span>
  );
}

function LatestCard({ doc, onOpenDoc }: { doc: DocRecord; onOpenDoc: (id: number, tool?: ReaderTool) => void }) {
  const thumb = useThumbUrl(doc.thumbnail, `${doc.id}:${doc.updatedAt}`);
  return (
    <div>
      <button onClick={() => onOpenDoc(doc.id!)} className="flex w-full items-center gap-4 text-start">
        <span className="flex h-28 w-24 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-zinc-100 shadow-sm ring-1 ring-zinc-200 dark:bg-zinc-800 dark:ring-zinc-700">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {thumb && <img src={thumb} alt="" className="size-full object-cover object-top" />}
        </span>
        <span className="min-w-0 flex-1">
          <span className="line-clamp-2 text-lg leading-snug font-semibold">{doc.title}</span>
          <Meta doc={doc} />
          {doc.ocrStatus === "done" && <span className="mt-0.5 block text-xs font-medium text-emerald-600">{t("Durchsuchbar")}</span>}
        </span>
      </button>
      <div className="mt-3 grid grid-cols-3 gap-2">
        {(
          [
            ["share", t("Teilen"), <Share2 key="s" className="size-4" />],
            ["word", t("Zu Word"), <FileText key="w" className="size-4" />],
            [undefined, t("Ansehen"), <Eye key="e" className="size-4" />],
          ] as const
        ).map(([tool, label, icon]) => (
          <button
            key={label}
            onClick={() => onOpenDoc(doc.id!, tool)}
            className="flex h-11 items-center justify-center gap-1.5 rounded-xl bg-zinc-100 text-sm font-semibold active:bg-zinc-200 dark:bg-zinc-800 dark:active:bg-zinc-700"
          >
            {icon}
            {label}
          </button>
        ))}
      </div>
    </div>
  );
}

function CompactRow({ doc, onOpen }: { doc: DocRecord; onOpen: () => void }) {
  const thumb = useThumbUrl(doc.thumbnail, `${doc.id}:${doc.updatedAt}`);
  return (
    <li>
      <button onClick={onOpen} className="flex w-full items-center gap-3 py-3 text-start">
        <span className="flex h-16 w-12 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-zinc-100 ring-1 ring-zinc-200 dark:bg-zinc-800 dark:ring-zinc-700">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {thumb && <img src={thumb} alt="" className="size-full object-cover object-top" />}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-base font-semibold">{doc.title}</span>
          <Meta doc={doc} />
        </span>
        <ChevronRight className="rtl:-scale-x-100 size-5 shrink-0 text-zinc-300" />
      </button>
    </li>
  );
}
