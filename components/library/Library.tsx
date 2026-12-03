"use client";

import { t } from "@/lib/i18n";

import { useLiveQuery } from "dexie-react-hooks";
import {
  AlertTriangle,
  Camera,
  CheckSquare,
  Download,
  FileText,
  FileUp,
  Layers,
  Loader2,
  MoreVertical,
  Pencil,
  RefreshCw,
  ScanText,
  Search,
  Share2,
  Tag,
  Trash2,
  X,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { db, deleteDocument, getPdfBlob, type DocRecord } from "@/lib/db";
import { LIBRARY_EVENTS } from "@/lib/handoff";
import { importPdfFile, mergeDocuments } from "@/lib/documents";
import { downloadBlob, formatBytes, formatDate, makeSnippet, normalizeForSearch, safeFileName, shareOrDownload } from "@/lib/util";
import { Button, IconButton, MenuItem, Sheet, cx, toast, useThumbUrl } from "../ui";

type LaunchQueue = { setConsumer: (cb: (p: { files: FileSystemFileHandle[] }) => void) => void };

/** Normalisierte Texte zwischenspeichern (Umlaute/Groß-klein), damit die Suche nicht jedes Mal alles umrechnet. */
const normCache = new Map<number, { len: number; head: string; norm: string }>();
function normalizedText(docId: number, text: string): string {
  const head = text.slice(0, 64);
  const c = normCache.get(docId);
  if (c && c.len === text.length && c.head === head) return c.norm;
  const norm = normalizeForSearch(text);
  normCache.set(docId, { len: text.length, head, norm });
  return norm;
}

export default function Library({ withNav = false }: { withNav?: boolean }) {
  const router = useRouter();
  const docs = useLiveQuery(() => db.documents.orderBy("updatedAt").reverse().toArray(), []);
  const [query, setQuery] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<number[]>([]);
  const [menuDoc, setMenuDoc] = useState<DocRecord | null>(null);
  const [renameDoc, setRenameDoc] = useState<DocRecord | null>(null);
  const [deleteIds, setDeleteIds] = useState<number[] | null>(null);
  const [mergeOpen, setMergeOpen] = useState(false);
  const [importing, setImporting] = useState(0);
  const [activeTag, setActiveTag] = useState<string | null>(null);
  const [tagDoc, setTagDoc] = useState<DocRecord | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  const trimmed = query.trim();
  // Volltextsuche erst nach einer kurzen Tipp-Pause – große Dokumente nicht bei jedem Buchstaben durchsuchen
  const [searchTerm, setSearchTerm] = useState("");
  useEffect(() => {
    const t = setTimeout(() => setSearchTerm(trimmed), trimmed.length < 2 ? 0 : 220);
    return () => clearTimeout(t);
  }, [trimmed]);
  const textHits = useLiveQuery(async () => {
    if (searchTerm.length < 2) return null;
    const q = normalizeForSearch(searchTerm);
    const hits = new Map<number, string>();
    await db.texts.each((t) => {
      if (normalizedText(t.docId, t.text).includes(q)) hits.set(t.docId, makeSnippet(t.text, searchTerm));
    });
    return hits;
  }, [searchTerm]);

  const allTags = useMemo(
    () => [...new Set((docs ?? []).flatMap((d) => d.tags ?? []))].sort((a, b) => a.localeCompare(b, "de")),
    [docs]
  );

  useEffect(() => {
    if (activeTag && !allTags.includes(activeTag)) setActiveTag(null);
  }, [allTags, activeTag]);

  const visible = useMemo(() => {
    if (!docs) return [];
    const tagged = activeTag ? docs.filter((d) => d.tags?.includes(activeTag)) : docs;
    if (trimmed.length < 2) return tagged;
    const q = normalizeForSearch(trimmed);
    return tagged.filter(
      (d) =>
        normalizeForSearch(d.title).includes(q) ||
        d.tags?.some((t) => normalizeForSearch(t).includes(q)) ||
        textHits?.has(d.id!)
    );
  }, [docs, trimmed, textHits, activeTag]);

  const importFiles = async (files: File[], openSingle = false) => {
    const pdfs = files.filter((f) => f.type === "application/pdf" || f.name.toLowerCase().endsWith(".pdf"));
    if (!pdfs.length) {
      toast(t("Bitte eine PDF-Datei auswählen."));
      return;
    }
    setImporting((n) => n + pdfs.length);
    let lastId: number | null = null;
    let ok = 0;
    for (const f of pdfs) {
      try {
        lastId = await importPdfFile(f);
        ok++;
      } catch (e) {
        console.error(e);
        toast(t("„{name}“ konnte nicht geöffnet werden. Ist die Datei beschädigt oder passwortgeschützt?", { name: f.name }));
      } finally {
        setImporting((n) => n - 1);
      }
    }
    if (openSingle && ok === 1 && lastId != null) {
      router.push(`/reader/?id=${lastId}`);
      return;
    }
    if (ok > 0) toast(ok === 1 ? t("PDF importiert") : t("{n} PDFs importiert", { n: ok }));
  };

  // PDF direkt mit der installierten App öffnen („Öffnen mit“ / „Teilen“)
  useEffect(() => {
    const lq = (window as unknown as { launchQueue?: LaunchQueue }).launchQueue;
    lq?.setConsumer(async (params) => {
      if (!params.files?.length) return;
      const files = await Promise.all(params.files.map((h) => h.getFile()));
      importFiles(files, true);
    });

    const url = new URL(window.location.href);
    if (url.searchParams.has("share")) {
      window.history.replaceState(null, "", "/");
      (async () => {
        try {
          const cache = await caches.open("share-inbox");
          const keys = await cache.keys();
          const files: File[] = [];
          for (const k of keys) {
            const res = await cache.match(k);
            if (!res) continue;
            const name = decodeURIComponent(res.headers.get("x-file-name") || "Dokument.pdf");
            files.push(new File([await res.blob()], name, { type: res.headers.get("content-type") || "application/pdf" }));
            await cache.delete(k);
          }
          if (files.length) await importFiles(files, true);
          else if (url.searchParams.get("share") === "error") toast(t("Die geteilte Datei konnte nicht übernommen werden."));
        } catch (e) {
          console.error(e);
          toast(t("Die geteilte Datei konnte nicht übernommen werden."));
        }
      })();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Aufrufe von der Startseite / Werkzeug-Übersicht
  useEffect(() => {
    const onImport = () => fileInput.current?.click();
    const onSearch = () => setSearchOpen(true);
    const onSelect = () => {
      setSelected([]);
      setSelecting(true);
    };
    window.addEventListener(LIBRARY_EVENTS.import, onImport);
    window.addEventListener(LIBRARY_EVENTS.search, onSearch);
    window.addEventListener(LIBRARY_EVENTS.select, onSelect);
    return () => {
      window.removeEventListener(LIBRARY_EVENTS.import, onImport);
      window.removeEventListener(LIBRARY_EVENTS.search, onSearch);
      window.removeEventListener(LIBRARY_EVENTS.select, onSelect);
    };
  }, []);

  const toggleSelect = (id: number) =>
    setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));

  const exitSelect = () => {
    setSelecting(false);
    setSelected([]);
  };

  const selectedDocs = selected.map((id) => docs?.find((d) => d.id === id)).filter(Boolean) as DocRecord[];
  const mergeBlocked = selectedDocs.some((d) => d.ocrStatus === "pending" || d.ocrStatus === "running");

  return (
    <div className="mx-auto flex min-h-dvh max-w-3xl flex-col">
      <header className="safe-top sticky top-0 z-30 border-b border-zinc-200/70 bg-zinc-50/90 backdrop-blur dark:border-zinc-800/70 dark:bg-zinc-950/90">
        {selecting ? (
          <div className="flex h-14 items-center gap-2 px-2">
            <IconButton label={t("Auswahl beenden")} onClick={exitSelect}>
              <X className="size-5" />
            </IconButton>
            <p className="flex-1 text-base font-semibold">{selected.length}{" "}{t("ausgewählt")}</p>
          </div>
        ) : searchOpen ? (
          <div className="flex h-14 items-center gap-2 px-2">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute top-1/2 start-3 size-4 -translate-y-1/2 text-zinc-400" />
              <input
                autoFocus
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t("Titel und Inhalt durchsuchen")}
                aria-label={t("Dokumente durchsuchen")}
                className="h-10 w-full rounded-xl bg-zinc-200/70 pe-3 ps-9 text-[16px] outline-none focus:ring-2 focus:ring-accent-500 dark:bg-zinc-800"
              />
            </div>
            <Button
              variant="ghost"
              onClick={() => {
                setSearchOpen(false);
                setQuery("");
              }}
            >{t("Fertig")}
            </Button>
          </div>
        ) : (
          <div className="flex h-14 items-center gap-1 pe-2 ps-4">
            <h1 className="flex-1 text-lg font-semibold">{t("Dokumente")}</h1>
            <IconButton label={t("Suchen")} onClick={() => setSearchOpen(true)}>
              <Search className="size-5" />
            </IconButton>
            <IconButton label={t("Mehrere auswählen")} onClick={() => setSelecting(true)} disabled={!docs?.length}>
              <CheckSquare className="size-5" />
            </IconButton>
          </div>
        )}
      </header>

      {allTags.length > 0 && !selecting && (
        <div className="flex gap-2 overflow-x-auto px-3 pt-3 [scrollbar-width:none]" role="tablist" aria-label={t("Nach Tag filtern")}>
          {[null, ...allTags].map((tag) => (
            <button
              key={tag ?? "__all"}
              role="tab"
              aria-selected={activeTag === tag}
              onClick={() => setActiveTag(tag)}
              className={cx(
                "h-8 shrink-0 rounded-full px-3 text-xs font-medium ring-1 transition-colors",
                activeTag === tag
                  ? "bg-accent-600 text-white ring-accent-600"
                  : "bg-white text-zinc-700 ring-zinc-200 dark:bg-zinc-900 dark:text-zinc-300 dark:ring-zinc-800"
              )}
            >
              {tag ?? t("Alle")}
            </button>
          ))}
        </div>
      )}

      <main className={cx("flex-1 px-3 pt-3", withNav ? "pb-52" : "pb-36")}>
        {importing > 0 && (
          <div className="mb-3 flex items-center gap-2 rounded-xl bg-accent-50 px-3 py-2.5 text-sm text-accent-700 dark:bg-accent-600/15 dark:text-accent-100">
            <Loader2 className="size-4 animate-spin" />{" "}{t("PDF wird importiert …")}
          </div>
        )}

        {docs === undefined ? null : docs.length === 0 ? (
          <EmptyState onImport={() => fileInput.current?.click()} />
        ) : visible.length === 0 ? (
          <p className="px-2 py-16 text-center text-sm text-zinc-500">{t("Keine Treffer für „{q}“.", { q: trimmed })}</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {visible.map((doc) => (
              <DocRow
                key={doc.id}
                doc={doc}
                snippet={trimmed.length >= 2 ? textHits?.get(doc.id!) : undefined}
                selecting={selecting}
                selectedIndex={selected.indexOf(doc.id!)}
                onOpen={() => (selecting ? toggleSelect(doc.id!) : router.push(`/reader/?id=${doc.id}`))}
                onMenu={() => setMenuDoc(doc)}
              />
            ))}
          </ul>
        )}
      </main>

      {selecting ? (
        <div className={cx("fixed inset-x-0 z-30 border-t border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900", withNav ? "bottom-[calc(4rem+env(safe-area-inset-bottom))]" : "safe-bottom bottom-0")}>
          <div className="mx-auto flex max-w-3xl gap-2 p-3">
            <Button
              variant="primary"
              className="flex-1"
              disabled={selected.length < 2 || mergeBlocked}
              onClick={() => setMergeOpen(true)}
            >
              <Layers className="size-4" />{" "}{t("Zusammenführen")}
            </Button>
            <Button variant="secondary" disabled={!selected.length} onClick={() => setDeleteIds(selected)}>
              <Trash2 className="size-4" />{" "}{t("Löschen")}
            </Button>
          </div>
          {mergeBlocked && (
            <p className="px-4 pb-2 text-xs text-zinc-500">{t("Warte, bis die Texterkennung der ausgewählten Dokumente fertig ist.")}</p>
          )}
        </div>
      ) : (
        <div className={cx("pointer-events-none fixed inset-x-0 z-30", withNav ? "bottom-[calc(4rem+env(safe-area-inset-bottom))]" : "safe-bottom bottom-0")}>
          <div className="pointer-events-auto mx-auto flex max-w-3xl items-center justify-end gap-3 p-4">
            <Button variant="secondary" className="h-14 rounded-2xl shadow-lg" onClick={() => fileInput.current?.click()}>
              <FileUp className="size-5" />{" "}{t("Importieren")}
            </Button>
            <Link
              href="/scan/"
              className="inline-flex h-14 items-center gap-2 rounded-2xl bg-accent-600 px-6 text-base font-semibold text-white shadow-lg hover:bg-accent-700"
            >
              <Camera className="size-5" />{" "}{t("Scannen")}
            </Link>
          </div>
        </div>
      )}

      <input
        ref={fileInput}
        type="file"
        accept="application/pdf,.pdf"
        multiple
        hidden
        onChange={(e) => {
          const files = Array.from(e.target.files ?? []);
          e.target.value = "";
          if (files.length) importFiles(files);
        }}
      />

      <DocMenu
        doc={menuDoc}
        onClose={() => setMenuDoc(null)}
        onRename={(d) => setRenameDoc(d)}
        onTags={(d) => setTagDoc(d)}
        onDelete={(d) => setDeleteIds([d.id!])}
      />
      <RenameSheet doc={renameDoc} onClose={() => setRenameDoc(null)} />
      <TagSheet doc={tagDoc} allTags={allTags} onClose={() => setTagDoc(null)} />
      <DeleteSheet ids={deleteIds} docs={docs ?? []} onClose={() => setDeleteIds(null)} onDone={exitSelect} />
      <MergeSheet
        key={mergeOpen ? "open" : "closed"}
        open={mergeOpen}
        docs={selectedDocs}
        onClose={() => setMergeOpen(false)}
        onDone={(id) => {
          exitSelect();
          setMergeOpen(false);
          router.push(`/reader/?id=${id}`);
        }}
      />
    </div>
  );
}

function EmptyState({ onImport }: { onImport: () => void }) {
  return (
    <div className="flex flex-col items-center px-6 py-20 text-center">
      <div className="mb-4 flex size-16 items-center justify-center rounded-2xl bg-accent-100 text-accent-700 dark:bg-accent-600/20 dark:text-accent-100">
        <ScanText className="size-8" />
      </div>
      <h2 className="text-lg font-semibold">{t("Noch keine Dokumente")}</h2>
      <p className="mt-1 max-w-xs text-sm text-zinc-500">{t("Scanne dein erstes Dokument mit der Kamera oder importiere eine PDF. Alles bleibt auf diesem Gerät.")}
      </p>
      <div className="mt-6 flex gap-2">
        <Link
          href="/scan/"
          className="inline-flex h-11 items-center gap-2 rounded-xl bg-accent-600 px-4 text-sm font-medium text-white hover:bg-accent-700"
        >
          <Camera className="size-4" />{" "}{t("Dokument scannen")}
        </Link>
        <Button onClick={onImport}>
          <FileUp className="size-4" />{" "}{t("PDF importieren")}
        </Button>
      </div>
    </div>
  );
}

function OcrBadge({ doc }: { doc: DocRecord }) {
  if (doc.ocrStatus === "pending" || doc.ocrStatus === "running") {
    const pct = Math.round((doc.ocrProgress ?? 0) * 100);
    return (
      <span className="inline-flex items-center gap-1 text-accent-700 dark:text-accent-100">
        <Loader2 className="size-3 animate-spin" />{t("Texterkennung")}{" "}{doc.ocrStatus === "running" ? `${pct} %` : "wartet"}
      </span>
    );
  }
  if (doc.ocrStatus === "error") {
    return (
      <span className="inline-flex items-center gap-1 text-amber-600">
        <AlertTriangle className="size-3" />{" "}{t("Texterkennung fehlgeschlagen")}
      </span>
    );
  }
  if (doc.ocrStatus === "done") {
    return (
      <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400">
        <ScanText className="size-3" />{" "}{t("Durchsuchbar")}
      </span>
    );
  }
  return null;
}

function DocRow({
  doc,
  snippet,
  selecting,
  selectedIndex,
  onOpen,
  onMenu,
}: {
  doc: DocRecord;
  snippet?: string;
  selecting: boolean;
  selectedIndex: number;
  onOpen: () => void;
  onMenu: () => void;
}) {
  const thumb = useThumbUrl(doc.thumbnail, `${doc.id}:${doc.updatedAt}`);
  const isSelected = selectedIndex >= 0;
  return (
    <li
      className={cx(
        "flex items-stretch gap-3 rounded-2xl bg-white p-2 ring-1 transition-colors dark:bg-zinc-900",
        isSelected ? "ring-2 ring-accent-500" : "ring-zinc-200 dark:ring-zinc-800"
      )}
    >
      <button onClick={onOpen} className="flex min-w-0 flex-1 items-center gap-3 text-start">
        <div className="relative flex h-20 w-16 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-zinc-100 ring-1 ring-zinc-200 dark:bg-zinc-800 dark:ring-zinc-700">
          {thumb ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={thumb} alt="" className="size-full object-cover object-top" />
          ) : (
            <FileText className="size-6 text-zinc-400" />
          )}
          {selecting && (
            <span
              className={cx(
                "absolute top-1 start-1 flex size-6 items-center justify-center rounded-full text-xs font-semibold",
                isSelected ? "bg-accent-600 text-white" : "bg-white/90 ring-1 ring-zinc-300"
              )}
            >
              {isSelected ? selectedIndex + 1 : ""}
            </span>
          )}
        </div>
        <div className="min-w-0 flex-1 py-1">
          <p className="truncate text-[15px] font-medium">{doc.title}</p>
          <p className="tabular mt-0.5 text-xs text-zinc-500">
            {formatDate(doc.updatedAt)} · {doc.pageCount} {doc.pageCount === 1 ? t("Seite") : t("Seiten")} · {formatBytes(doc.size)}
          </p>
          {doc.tags && doc.tags.length > 0 && (
            <p className="mt-1 flex flex-wrap gap-1">
              {doc.tags.map((t) => (
                <span key={t} className="rounded-md bg-zinc-100 px-1.5 py-0.5 text-[11px] font-medium text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400">
                  {t}
                </span>
              ))}
            </p>
          )}
          {snippet ? (
            <p className="mt-1 line-clamp-2 text-xs text-zinc-600 dark:text-zinc-400">{snippet}</p>
          ) : (
            <p className="mt-1 text-xs">
              <OcrBadge doc={doc} />
            </p>
          )}
        </div>
      </button>
      {!selecting && (
        <IconButton label={t("Aktionen für {title}", { title: doc.title })} onClick={onMenu} className="self-center">
          <MoreVertical className="size-5" />
        </IconButton>
      )}
    </li>
  );
}

function DocMenu({
  doc,
  onClose,
  onRename,
  onTags,
  onDelete,
}: {
  doc: DocRecord | null;
  onClose: () => void;
  onRename: (d: DocRecord) => void;
  onTags: (d: DocRecord) => void;
  onDelete: (d: DocRecord) => void;
}) {
  const router = useRouter();
  if (!doc) return null;
  const run = (fn: () => void | Promise<void>) => async () => {
    onClose();
    try {
      await fn();
    } catch (e) {
      console.error(e);
      toast(t("Aktion fehlgeschlagen."));
    }
  };
  return (
    <Sheet open onClose={onClose} title={doc.title}>
      <MenuItem icon={<FileText className="size-5" />} onClick={run(() => router.push(`/reader/?id=${doc.id}`))}>{t("Öffnen")}
      </MenuItem>
      <MenuItem icon={<Share2 className="size-5" />} onClick={run(async () => shareOrDownload(await getPdfBlob(doc.id!), doc.title))}>{t("Teilen")}
      </MenuItem>
      <MenuItem
        icon={<Download className="size-5" />}
        onClick={run(async () => downloadBlob(await getPdfBlob(doc.id!), safeFileName(doc.title)))}
      >{t("Herunterladen")}
      </MenuItem>
      <MenuItem icon={<Pencil className="size-5" />} onClick={run(() => onRename(doc))}>{t("Umbenennen")}
      </MenuItem>
      <MenuItem icon={<Tag className="size-5" />} onClick={run(() => onTags(doc))}>{t("Tags bearbeiten")}
      </MenuItem>
      {doc.ocrStatus === "error" && (
        <MenuItem
          icon={<RefreshCw className="size-5" />}
          onClick={run(async () => {
            await db.documents.update(doc.id!, { ocrStatus: "pending", ocrProgress: 0 });
            await db.ocrJobs.add({ docId: doc.id!, createdAt: Date.now() });
            toast(t("Texterkennung gestartet"));
          })}
        >{t("Texterkennung wiederholen")}
        </MenuItem>
      )}
      <MenuItem danger icon={<Trash2 className="size-5" />} onClick={run(() => onDelete(doc))}>{" "}{t("Löschen")}
      </MenuItem>
    </Sheet>
  );
}

function RenameSheet({ doc, onClose }: { doc: DocRecord | null; onClose: () => void }) {
  const [value, setValue] = useState("");
  useEffect(() => setValue(doc?.title ?? ""), [doc]);
  if (!doc) return null;
  const save = async () => {
    const title = value.trim();
    if (!title) return;
    await db.documents.update(doc.id!, { title, updatedAt: Date.now() });
    onClose();
  };
  return (
    <Sheet open onClose={onClose} title={t("Umbenennen")}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
        className="flex flex-col gap-3"
      >
        <label className="text-sm font-medium" htmlFor="rename-input">{t("Name des Dokuments")}
        </label>
        <input
          id="rename-input"
          autoFocus
          value={value}
          onChange={(e) => setValue(e.target.value)}
          className="h-11 rounded-xl bg-zinc-100 px-3 text-[16px] outline-none focus:ring-2 focus:ring-accent-500 dark:bg-zinc-800"
        />
        <Button variant="primary" type="submit" disabled={!value.trim()}>{t("Namen speichern")}
        </Button>
      </form>
    </Sheet>
  );
}

function DeleteSheet({
  ids,
  docs,
  onClose,
  onDone,
}: {
  ids: number[] | null;
  docs: DocRecord[];
  onClose: () => void;
  onDone: () => void;
}) {
  const [busy, setBusy] = useState(false);
  if (!ids) return null;
  const names = ids.map((id) => docs.find((d) => d.id === id)?.title).filter(Boolean) as string[];
  const label = names.length === 1 ? `„${names[0]}“` : t("{n} Dokumente", { n: names.length });
  return (
    <Sheet open onClose={onClose} title={t("{name} löschen?", { name: label })}>
      <p className="text-sm text-zinc-600 dark:text-zinc-400">{t("Die Datei wird von diesem Gerät entfernt. Das kann nicht rückgängig gemacht werden.")}
      </p>
      <div className="mt-4 flex gap-2">
        <Button className="flex-1" onClick={onClose}>{t("Behalten")}
        </Button>
        <Button
          variant="danger"
          className="flex-1"
          loading={busy}
          onClick={async () => {
            setBusy(true);
            for (const id of ids) await deleteDocument(id);
            setBusy(false);
            onClose();
            onDone();
            toast(names.length === 1 ? t("Dokument gelöscht") : t("{n} Dokumente gelöscht", { n: names.length }));
          }}
        >
          {names.length === 1 ? t("Dokument löschen") : t("{n} löschen", { n: names.length })}
        </Button>
      </div>
    </Sheet>
  );
}

function MergeSheet({
  open,
  docs,
  onClose,
  onDone,
}: {
  open: boolean;
  docs: DocRecord[];
  onClose: () => void;
  onDone: (id: number) => void;
}) {
  // Nur beim Öffnen vorbelegen (Komponente wird dafür neu erzeugt) – Eingaben bleiben erhalten
  const [title, setTitle] = useState(() => (docs[0] ? t("{title} (zusammengeführt)", { title: docs[0].title }) : t("Zusammengeführt")));
  const [busy, setBusy] = useState(false);
  if (!open) return null;
  return (
    <Sheet open onClose={onClose} title={t("PDFs zusammenführen")}>
      <p className="mb-2 text-sm text-zinc-600 dark:text-zinc-400">{t("Reihenfolge entspricht deiner Auswahl:")}</p>
      <ol className="mb-4 flex flex-col gap-1 text-sm">
        {docs.map((d, i) => (
          <li key={d.id} className="flex gap-2">
            <span className="tabular w-5 text-zinc-500">{i + 1}.</span>
            <span className="truncate">{d.title}</span>
          </li>
        ))}
      </ol>
      <label htmlFor="merge-title" className="text-sm font-medium">{t("Name des neuen Dokuments")}
      </label>
      <input
        id="merge-title"
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        className="mt-1 h-11 w-full rounded-xl bg-zinc-100 px-3 text-[16px] outline-none focus:ring-2 focus:ring-accent-500 dark:bg-zinc-800"
      />
      <Button
        variant="primary"
        className="mt-4 w-full"
        loading={busy}
        disabled={!title.trim()}
        onClick={async () => {
          setBusy(true);
          try {
            const id = await mergeDocuments(
              docs.map((d) => d.id!),
              title.trim()
            );
            toast(t("Dokumente zusammengeführt"));
            onDone(id);
          } catch (e) {
            console.error(e);
            toast(t("Zusammenführen fehlgeschlagen."));
          } finally {
            setBusy(false);
          }
        }}
      >
        <Layers className="size-4" /> {docs.length}{" "}{t("PDFs zusammenführen")}
      </Button>
    </Sheet>
  );
}

function TagSheet({ doc, allTags, onClose }: { doc: DocRecord | null; allTags: string[]; onClose: () => void }) {
  const [tags, setTags] = useState<string[]>([]);
  const [input, setInput] = useState("");
  useEffect(() => {
    setTags(doc?.tags ?? []);
    setInput("");
  }, [doc]);
  if (!doc) return null;

  const add = (raw: string) => {
    const t = raw.trim().replace(/\s+/g, " ").slice(0, 30);
    if (!t || tags.some((x) => x.toLocaleLowerCase("de") === t.toLocaleLowerCase("de"))) return;
    setTags((s) => [...s, t]);
    setInput("");
  };
  const suggestions = allTags.filter((t) => !tags.includes(t));

  return (
    <Sheet open onClose={onClose} title={t("Tags")}>
      <div className="flex min-h-9 flex-wrap gap-2">
        {tags.length === 0 && <p className="text-sm text-zinc-500">{t("Noch keine Tags, z. B. „Rechnungen“ oder „Uni“.")}</p>}
        {tags.map((tg) => (
          <span key={tg} className="inline-flex h-8 items-center gap-1 rounded-full bg-accent-100 pe-1 ps-3 text-sm font-medium text-accent-700 dark:bg-accent-600/25 dark:text-accent-100">
            {tg}
            <button
              onClick={() => setTags((s) => s.filter((x) => x !== tg))}
              aria-label={t("Tag {tag} entfernen", { tag: tg })}
              className="flex size-6 items-center justify-center rounded-full hover:bg-black/10"
            >
              <X className="size-3.5" />
            </button>
          </span>
        ))}
      </div>
      <form
        className="mt-3 flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          add(input);
        }}
      >
        <label htmlFor="tag-input" className="sr-only">{t("Neuer Tag")}
        </label>
        <input
          id="tag-input"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder={t("Neuer Tag")}
          enterKeyHint="done"
          className="h-11 min-w-0 flex-1 rounded-xl bg-zinc-100 px-3 text-[16px] outline-none focus:ring-2 focus:ring-accent-500 dark:bg-zinc-800"
        />
        <Button type="submit" disabled={!input.trim()}>{t("Hinzufügen")}
        </Button>
      </form>
      {suggestions.length > 0 && (
        <div className="mt-3">
          <p className="mb-1.5 text-xs text-zinc-500">{t("Vorhandene Tags")}</p>
          <div className="flex flex-wrap gap-2">
            {suggestions.map((t) => (
              <button
                key={t}
                onClick={() => add(t)}
                className="h-8 rounded-full px-3 text-sm ring-1 ring-zinc-300 hover:bg-zinc-100 dark:ring-zinc-700 dark:hover:bg-zinc-800"
              >
                + {t}
              </button>
            ))}
          </div>
        </div>
      )}
      <Button
        variant="primary"
        className="mt-4 w-full"
        onClick={async () => {
          const pending = input.trim();
          const final = pending && !tags.includes(pending) ? [...tags, pending] : tags;
          await db.documents.update(doc.id!, { tags: final });
          onClose();
        }}
      >{t("Tags speichern")}
      </Button>
    </Sheet>
  );
}
