"use client";

import { t } from "@/lib/i18n";

import { Check, Copy, Download, Eye, EyeOff, FileDown, Loader2, Lock, Share2, Sparkles, Stamp } from "lucide-react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { useEffect, useState } from "react";
import { db, getPdfBlob } from "@/lib/db";
import { replacePdf } from "@/lib/documents";
import { bytesToBlob, extractPageText, makeThumbnail, openPdf, closePdf } from "@/lib/pdf";
import { analyzeDocumentText, formatCents } from "@/lib/smartname";
import { addWatermark, compressPdf, encryptPdf, exportWithSize, EXPORT_SIZES, type CompressLevel, type ExportSize } from "@/lib/tools";
import { saveDerivedCopy } from "@/lib/documents";
import { downloadBlob, formatBytes, safeFileName, shareOrDownload } from "@/lib/util";
import { Button, Sheet, cx, toast } from "../ui";

/* ---------------------------------------------------------------- Text anzeigen */

export function TextSheet({
  open,
  onClose,
  pdf,
  title,
  ocrBusy,
  docId,
}: {
  open: boolean;
  onClose: () => void;
  pdf: PDFDocumentProxy;
  title: string;
  ocrBusy: boolean;
  docId?: number;
}) {
  const [pages, setPages] = useState<string[] | null>(null);
  const [copied, setCopied] = useState<number | null>(null);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setPages(null);
    (async () => {
      const out: string[] = [];
      for (let i = 1; i <= pdf.numPages; i++) out.push(await extractPageText(pdf, i));
      if (!cancelled) setPages(out);
    })();
    return () => {
      cancelled = true;
    };
  }, [open, pdf]);

  const copy = async (text: string, index: number) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(index);
      setTimeout(() => setCopied(null), 1500);
    } catch {
      toast(t("Kopieren nicht möglich – bitte Text markieren und lange drücken."));
    }
  };

  const all = pages?.map((t, i) => (pages.length > 1 ? `--- Seite ${i + 1} ---\n${t}` : t)).join("\n\n") ?? "";
  const hasText = pages?.some((t) => t.trim()) ?? false;
  const facts = hasText ? analyzeDocumentText(pages!.join("\n")) : {};
  const [y, m, d] = facts.date?.split("-") ?? [];

  return (
    <Sheet open={open} onClose={onClose} title={t("Erkannter Text")} wide>
      {ocrBusy && (
        <p className="mb-3 rounded-xl bg-accent-50 px-3 py-2 text-xs text-accent-700 dark:bg-accent-600/15 dark:text-accent-100">{t("Die Texterkennung läuft noch – danach erscheint hier der vollständige Text.")}
        </p>
      )}
      {pages === null ? (
        <p className="py-6 text-center text-sm text-zinc-500">{t("Text wird gelesen …")}</p>
      ) : !hasText ? (
        <p className="py-6 text-center text-sm text-zinc-500">{t("In diesem Dokument wurde kein Text gefunden.")}</p>
      ) : (
        <>
          {(facts.date || facts.type || facts.amountCents !== undefined) && (
            <section className="mb-3 rounded-xl bg-accent-50 p-3 ring-1 ring-accent-100 dark:bg-accent-600/10 dark:ring-accent-600/30">
              <h3 className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-accent-700 dark:text-accent-100">
                <Sparkles className="size-3.5" />{" "}{t("Automatisch erkannt")}
              </h3>
              <dl className="grid grid-cols-3 gap-2 text-sm">
                <div>
                  <dt className="text-[11px] text-zinc-500">{t("Datum")}</dt>
                  <dd className="font-medium">{facts.date ? `${d}.${m}.${y}` : "–"}</dd>
                </div>
                <div>
                  <dt className="text-[11px] text-zinc-500">{t("Dokumenttyp")}</dt>
                  <dd className="font-medium">{facts.type ?? "–"}</dd>
                </div>
                <div>
                  <dt className="text-[11px] text-zinc-500">{t("Betrag")}</dt>
                  <dd className="font-medium">{facts.amountCents !== undefined ? `${formatCents(facts.amountCents)} €` : "–"}</dd>
                </div>
              </dl>
              {facts.suggestion && docId && facts.suggestion !== title && (
                <Button
                  className="mt-3 w-full"
                  onClick={async () => {
                    await db.documents.update(docId, { title: facts.suggestion!, suggestedTitle: undefined, updatedAt: Date.now() });
                    toast(t("Umbenannt in „{name}“", { name: facts.suggestion! }));
                  }}
                >{t("Als Namen übernehmen:")}{" "}{facts.suggestion}
                </Button>
              )}
            </section>
          )}
          <div className="mb-3 flex gap-2">
            <Button variant="primary" className="flex-1" onClick={() => copy(all, -1)}>
              {copied === -1 ? <Check className="size-4" /> : <Copy className="size-4" />}{" "}{t("Text kopieren")}
            </Button>
            <Button
              onClick={async () => {
                const file = new File([all], safeFileName(title).replace(/\.pdf$/i, ".txt"), { type: "text/plain" });
                if (navigator.canShare?.({ files: [file] })) {
                  try {
                    await navigator.share({ files: [file] });
                    return;
                  } catch (e) {
                    if ((e as DOMException).name === "AbortError") return;
                  }
                }
                downloadBlob(file, file.name);
              }}
            >
              <Share2 className="size-4" />{" "}{t("Als .txt")}
            </Button>
          </div>
          <div className="flex flex-col gap-3">
            {pages.map((pt, i) => (
              <section key={i} className="rounded-xl bg-zinc-50 p-3 ring-1 ring-zinc-200 dark:bg-zinc-800/50 dark:ring-zinc-700">
                <div className="mb-1 flex items-center justify-between">
                  <h3 className="text-xs font-semibold text-zinc-500">{t("Seite")}{" "}{i + 1}</h3>
                  <button
                    onClick={() => copy(pt, i)}
                    disabled={!pt.trim()}
                    className="flex h-8 items-center gap-1 rounded-lg px-2 text-xs font-medium text-accent-700 hover:bg-accent-50 disabled:opacity-40 dark:text-accent-100 dark:hover:bg-accent-600/20"
                  >
                    {copied === i ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}{" "}{t("Kopieren")}
                  </button>
                </div>
                <p className="text-sm whitespace-pre-wrap select-text">{pt || t("(kein Text)")}</p>
              </section>
            ))}
          </div>
        </>
      )}
    </Sheet>
  );
}

/* ---------------------------------------------------------------- Komprimieren */

const LEVEL_INFO: { id: CompressLevel; label: string; hint: string }[] = [
  { id: "strong", label: t("Stark"), hint: t("Kleinste Datei, gut lesbar am Bildschirm") },
  { id: "medium", label: t("Mittel"), hint: t("Guter Kompromiss für E-Mail und Portale") },
  { id: "light", label: t("Leicht"), hint: t("Beste Qualität, etwas kleiner") },
];

export function CompressSheet({
  open,
  onClose,
  docId,
  title,
}: {
  open: boolean;
  onClose: () => void;
  docId: number;
  title: string;
}) {
  const [level, setLevel] = useState<CompressLevel>("medium");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ before: number; bytes: Uint8Array } | null>(null);

  useEffect(() => {
    if (open) setResult(null);
  }, [open, level]);

  const run = async () => {
    setBusy(true);
    try {
      const original = await getPdfBlob(docId);
      const bytes = await compressPdf(new Uint8Array(await original.arrayBuffer()), level);
      if (bytes.length >= original.size * 0.97) {
        toast(t("Diese PDF lässt sich nicht weiter verkleinern."));
        setResult(null);
      } else {
        setResult({ before: original.size, bytes });
      }
    } catch (e) {
      console.error(e);
      toast(t("Komprimieren fehlgeschlagen."));
    } finally {
      setBusy(false);
    }
  };

  const replace = async () => {
    if (!result) return;
    setBusy(true);
    await replacePdf(docId, result.bytes);
    setBusy(false);
    toast(t("Dokument verkleinert"));
    onClose();
  };

  const saveCopy = async () => {
    if (!result) return;
    setBusy(true);
    const src = await db.documents.get(docId);
    const text = (await db.texts.get(docId))?.text ?? "";
    const pdf = await openPdf(result.bytes);
    const thumbnail = await makeThumbnail(pdf);
    await closePdf(pdf);
    const blob = bytesToBlob(result.bytes);
    const now = Date.now();
    await db.transaction("rw", [db.documents, db.files, db.texts], async () => {
      const id = await db.documents.add({
        title: t("{title} (klein)", { title }),
        createdAt: now,
        updatedAt: now,
        pageCount: src?.pageCount ?? 1,
        size: blob.size,
        source: src?.source ?? "import",
        ocrStatus: src?.ocrStatus === "done" ? "done" : "none",
        thumbnail,
        tags: src?.tags,
      });
      await db.files.put({ docId: id, data: blob });
      await db.texts.put({ docId: id, text });
    });
    setBusy(false);
    toast(t("Kleine Kopie in der Bibliothek gespeichert"));
    onClose();
  };

  return (
    <Sheet open={open} onClose={onClose} title={t("PDF komprimieren")}>
      <div className="flex flex-col gap-2" role="radiogroup" aria-label={t("Stärke")}>
        {LEVEL_INFO.map((l) => (
          <button
            key={l.id}
            role="radio"
            aria-checked={level === l.id}
            onClick={() => setLevel(l.id)}
            className={cx(
              "flex flex-col items-start rounded-xl px-3 py-2.5 text-start ring-1 transition-colors",
              level === l.id ? "bg-accent-50 ring-2 ring-accent-500 dark:bg-accent-600/15" : "ring-zinc-200 dark:ring-zinc-700"
            )}
          >
            <span className="text-sm font-semibold">{l.label}</span>
            <span className="text-xs text-zinc-500">{l.hint}</span>
          </button>
        ))}
      </div>
      <p className="mt-3 text-xs text-zinc-500">{t("Text, Unterschriften und die Durchsuchbarkeit bleiben erhalten.")}</p>
      {result ? (
        <div className="mt-4">
          <p className="tabular mb-3 text-center text-sm">
            {formatBytes(result.before)} → <strong>{formatBytes(result.bytes.length)}</strong>{" "}
            {t("({n} % kleiner)", { n: Math.round((1 - result.bytes.length / result.before) * 100) })}
          </p>
          <div className="flex gap-2">
            <Button className="flex-1" onClick={saveCopy} loading={busy}>{" "}{t("Als Kopie speichern")}
            </Button>
            <Button variant="primary" className="flex-1" onClick={replace} loading={busy}>{t("Original ersetzen")}
            </Button>
          </div>
        </div>
      ) : (
        <Button variant="primary" className="mt-4 w-full" onClick={run} loading={busy}>{t("Verkleinern")}
        </Button>
      )}
    </Sheet>
  );
}

/* ---------------------------------------------------------------- Passwort */

export function PasswordSheet({
  open,
  onClose,
  docId,
  title,
}: {
  open: boolean;
  onClose: () => void;
  docId: number;
  title: string;
}) {
  const [pw, setPw] = useState("");
  const [pw2, setPw2] = useState("");
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (open) {
      setPw("");
      setPw2("");
    }
  }, [open]);

  const tooShort = pw.length > 0 && pw.length < 4;
  const mismatch = pw2.length > 0 && pw !== pw2;
  const valid = pw.length >= 4 && pw === pw2;

  const make = async (mode: "share" | "download") => {
    setBusy(true);
    try {
      const original = new Uint8Array(await (await getPdfBlob(docId)).arrayBuffer());
      const bytes = await encryptPdf(original, pw);
      const name = safeFileName(t("{title} (geschützt)", { title }));
      const file = new File([bytes as BlobPart], name, { type: "application/pdf" });
      if (mode === "share" && navigator.canShare?.({ files: [file] })) {
        try {
          await navigator.share({ files: [file] });
        } catch (e) {
          if ((e as DOMException).name !== "AbortError") downloadBlob(file, name);
        }
      } else {
        downloadBlob(file, name);
      }
      onClose();
    } catch (e) {
      console.error(e);
      toast(t("Verschlüsseln fehlgeschlagen."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet open={open} onClose={onClose} title={t("Mit Passwort schützen")}>
      <p className="mb-3 text-sm text-zinc-600 dark:text-zinc-400">{t("Es entsteht eine verschlüsselte Kopie (AES-256) zum Weitergeben. Dein Dokument in der App bleibt unverändert. Ohne Passwort lässt sich die Kopie nicht öffnen – merke es dir gut.")}
      </p>
      <form
        className="flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (valid) make("share");
        }}
      >
        <div>
          <label htmlFor="pdf-pw" className="text-sm font-medium">{t("Passwort")}
          </label>
          <div className="relative mt-1">
            <input
              id="pdf-pw"
              type={show ? "text" : "password"}
              autoComplete="new-password"
              value={pw}
              onChange={(e) => setPw(e.target.value)}
              className="h-11 w-full rounded-xl bg-zinc-100 pe-11 ps-3 text-[16px] outline-none focus:ring-2 focus:ring-accent-500 dark:bg-zinc-800"
            />
            <button
              type="button"
              onClick={() => setShow((s) => !s)}
              aria-label={show ? t("Passwort verbergen") : t("Passwort anzeigen")}
              className="absolute top-0 end-0 flex size-11 items-center justify-center text-zinc-500"
            >
              {show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
            </button>
          </div>
          {tooShort && <p className="mt-1 text-xs text-red-600">{t("Mindestens 4 Zeichen.")}</p>}
        </div>
        <div>
          <label htmlFor="pdf-pw2" className="text-sm font-medium">{t("Passwort wiederholen")}
          </label>
          <input
            id="pdf-pw2"
            type={show ? "text" : "password"}
            autoComplete="new-password"
            value={pw2}
            onChange={(e) => setPw2(e.target.value)}
            className="mt-1 h-11 w-full rounded-xl bg-zinc-100 px-3 text-[16px] outline-none focus:ring-2 focus:ring-accent-500 dark:bg-zinc-800"
          />
          {mismatch && <p className="mt-1 text-xs text-red-600">{t("Die Passwörter stimmen nicht überein.")}</p>}
        </div>
        <div className="flex gap-2">
          <Button type="button" className="flex-1" disabled={!valid} loading={busy} onClick={() => make("download")}>
            <FileDown className="size-4" />{" "}{t("Herunterladen")}
          </Button>
          <Button type="submit" variant="primary" className="flex-1" disabled={!valid} loading={busy}>
            <Lock className="size-4" />{" "}{t("Teilen")}
          </Button>
        </div>
      </form>
    </Sheet>
  );
}


/* ---------------------------------------------------------------- Teilen mit Größenwahl */

/** Vor dem Teilen: Dateigröße wählen (Klein / Mittel / Original) mit live berechneter Größe. */
export function ShareSheet({ open, onClose, docId, title, version }: { open: boolean; onClose: () => void; docId: number; title: string; version?: number }) {
  const [results, setResults] = useState<Partial<Record<ExportSize, Uint8Array | "error">>>({});
  const [choice, setChoice] = useState<ExportSize>("medium");

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setResults({});
    (async () => {
      const original = new Uint8Array(await (await getPdfBlob(docId)).arrayBuffer());
      if (cancelled) return;
      setResults({ original });
      for (const id of ["medium", "small"] as const) {
        let r: Uint8Array | "error";
        try {
          r = await exportWithSize(original, id);
        } catch (e) {
          console.error(e);
          r = "error";
        }
        if (cancelled) return;
        setResults((old) => ({ ...old, [id]: r }));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [open, docId, version]);

  const chosen = results[choice];
  const ready = chosen instanceof Uint8Array;
  const originalSize = results.original instanceof Uint8Array ? results.original.length : 0;

  const fileTitle = choice === "original" ? title : `${title}${choice === "small" ? " (klein)" : ""}`;

  return (
    <Sheet open={open} onClose={onClose} title={t("Teilen")}>
      <p className="mb-3 text-sm text-zinc-600 dark:text-zinc-400">{t("Dateigröße wählen – z. B. „Klein“ für E-Mail oder Behörden-Portale mit Größenlimit.")}</p>
      <div className="flex flex-col gap-2" role="radiogroup" aria-label={t("Dateigröße")}>
        {EXPORT_SIZES.map((o) => {
          const r = results[o.id];
          const same = r instanceof Uint8Array && o.id !== "original" && r.length >= originalSize;
          return (
            <button
              key={o.id}
              role="radio"
              aria-checked={choice === o.id}
              onClick={() => setChoice(o.id)}
              className={cx(
                "flex items-center gap-3 rounded-xl p-3 text-start ring-1 transition-colors",
                choice === o.id ? "bg-accent-50 ring-2 ring-accent-600 dark:bg-accent-600/15" : "ring-zinc-200 dark:ring-zinc-700"
              )}
            >
              <span className={cx("grid size-5 shrink-0 place-items-center rounded-full ring-2", choice === o.id ? "ring-accent-600" : "ring-zinc-300 dark:ring-zinc-600")}>
                {choice === o.id && <span className="size-2.5 rounded-full bg-accent-600" />}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-semibold">{o.label}</span>
                <span className="block text-xs text-zinc-500">{o.hint}</span>
              </span>
              <span className="tabular shrink-0 text-sm font-semibold" data-size={o.id}>
                {r === undefined ? (
                  <Loader2 className="size-4 animate-spin text-zinc-400" aria-label={t("wird berechnet")} />
                ) : r === "error" ? (
                  "–"
                ) : (
                  <>
                    {formatBytes(r.length)}
                    {same && <span className="block text-[10px] font-normal text-zinc-500">{t("wie Original")}</span>}
                    {!same && o.id !== "original" && originalSize > 0 && (
                      <span className="block text-[10px] font-normal text-emerald-600">−{Math.round((1 - r.length / originalSize) * 100)} %</span>
                    )}
                  </>
                )}
              </span>
            </button>
          );
        })}
      </div>
      <div className="mt-4 flex gap-2">
        <Button
          className="flex-1"
          disabled={!ready}
          onClick={() => {
            if (!(chosen instanceof Uint8Array)) return;
            downloadBlob(new Blob([chosen as BlobPart], { type: "application/pdf" }), safeFileName(fileTitle));
          }}
        >
          <Download className="size-4" />{" "}{t("Speichern")}
        </Button>
        <Button
          variant="primary"
          className="flex-[2]"
          disabled={!ready}
          onClick={async () => {
            if (!(chosen instanceof Uint8Array)) return;
            // Direkt im Klick aufrufen, damit Android das Teilen-Menü öffnet
            await shareOrDownload(new Blob([chosen as BlobPart], { type: "application/pdf" }), fileTitle);
          }}
        >
          <Share2 className="size-4" />{" "}{t("Teilen")}
        </Button>
      </div>
    </Sheet>
  );
}

/* ---------------------------------------------------------------- Wasserzeichen */

export function WatermarkSheet({
  open,
  onClose,
  docId,
  title,
  tags,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  docId: number;
  title: string;
  tags?: string[];
  onSaved: (newId: number) => void;
}) {
  const [text, setText] = useState(() => t("Kopie – nur zur Vorlage bei "));
  const [result, setResult] = useState<{ text: string; bytes: Uint8Array } | null>(null);
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<string | null>(null);

  // Vorschau der ersten Seite
  useEffect(() => {
    if (!open) return;
    let url: string | null = null;
    (async () => {
      const d = await db.documents.get(docId);
      if (d?.thumbnail) {
        url = URL.createObjectURL(d.thumbnail);
        setPreview(url);
      }
    })();
    return () => {
      if (url) URL.revokeObjectURL(url);
      setPreview(null);
    };
  }, [open, docId]);

  // Mit Wasserzeichen versehene Datei im Hintergrund vorbereiten (kurz nach dem Tippen)
  useEffect(() => {
    if (!open || !text.trim()) {
      setResult(null);
      return;
    }
    let cancelled = false;
    const t = setTimeout(async () => {
      try {
        const original = new Uint8Array(await (await getPdfBlob(docId)).arrayBuffer());
        const bytes = await addWatermark(original, text);
        if (!cancelled) setResult({ text, bytes });
      } catch (e) {
        console.error(e);
      }
    }, 400);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [open, text, docId]);

  const ready = result !== null && result.text === text && text.trim().length > 0;

  return (
    <Sheet open={open} onClose={onClose} title={t("Wasserzeichen")}>
      <label htmlFor="wm-text" className="mb-1 block text-sm font-medium">{t("Text")}
      </label>
      <input
        id="wm-text"
        value={text}
        maxLength={80}
        onChange={(e) => setText(e.target.value)}
        className="h-11 w-full rounded-xl bg-white px-3 text-base ring-1 ring-zinc-300 outline-none focus:ring-2 focus:ring-accent-600 dark:bg-zinc-900 dark:ring-zinc-700"
        placeholder={t("z. B. Kopie – nur zur Vorlage beim Vermieter")}
      />
      <p className="mt-1.5 text-xs text-zinc-500">{t("Erscheint schräg und halbtransparent auf jeder Seite. Das Original bleibt unverändert.")}</p>
      {preview && (
        <div className="relative mx-auto mt-3 w-40 overflow-hidden rounded-md bg-white shadow ring-1 ring-zinc-200">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={preview} alt="" className="block w-full" />
          <span
            className="pointer-events-none absolute inset-0 flex items-center justify-center text-center text-[11px] leading-tight font-bold whitespace-nowrap text-zinc-500/60"
            style={{ transform: "rotate(-52deg)" }}
          >
            {text}
          </span>
        </div>
      )}
      <div className="mt-4 flex gap-2">
        <Button
          className="flex-1"
          disabled={!ready || busy}
          loading={busy}
          onClick={async () => {
            if (!result) return;
            setBusy(true);
            try {
              const id = await saveDerivedCopy(result.bytes, t("{title} (Wasserzeichen)", { title }), [], tags);
              toast(t("Kopie mit Wasserzeichen gespeichert"));
              onSaved(id);
            } catch (e) {
              console.error(e);
              toast(t("Speichern fehlgeschlagen."));
            } finally {
              setBusy(false);
            }
          }}
        >
          <Stamp className="size-4" />{" "}{t("Als Kopie speichern")}
        </Button>
        <Button
          variant="primary"
          className="flex-1"
          disabled={!ready}
          onClick={async () => {
            if (!result) return;
            await shareOrDownload(new Blob([result.bytes as BlobPart], { type: "application/pdf" }), t("{title} (Kopie)", { title }));
          }}
        >
          <Share2 className="size-4" />{" "}{t("Teilen")}
        </Button>
      </div>
    </Sheet>
  );
}
