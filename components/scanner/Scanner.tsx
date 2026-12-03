"use client";

import { t } from "@/lib/i18n";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { saveScan } from "@/lib/documents";
import { takePendingImages } from "@/lib/handoff";
import { db } from "@/lib/db";
import { appendScan, composeIdCard, type CardImage } from "@/lib/tools";
import { canvasToBlob } from "@/lib/pdf";
import { defaultQuad, detectDocument, loadImageToCanvas, loadOpenCv, type Quad, type ScanFilter } from "@/lib/scanner";
import { defaultScanTitle } from "@/lib/util";
import { Button, FullScreenLoader, Sheet, toast } from "../ui";
import CameraView from "./CameraView";
import CropEditor from "./CropEditor";
import FilterStep from "./FilterStep";
import ReviewStep from "./ReviewStep";
import { renderFinalPage } from "./process";
import type { Draft, ScanPage } from "./types";

type View = "camera" | "crop" | "filter" | "review";

let pageCounter = 0;
const newId = () => `p${Date.now()}-${pageCounter++}`;

export default function Scanner() {
  const router = useRouter();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [cv, setCv] = useState<any>(null);
  const [view, setView] = useState<View>("camera");
  const [pages, setPages] = useState<ScanPage[]>([]);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [retakeIndex, setRetakeIndex] = useState<number | null>(null);
  const [lastFilter, setLastFilter] = useState<ScanFilter>("document");
  const [title, setTitle] = useState(defaultScanTitle);
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [confirmClose, setConfirmClose] = useState(false);
  const [importing, setImporting] = useState(false);
  const [mode, setMode] = useState<"document" | "idcard">("document");
  const [idFront, setIdFront] = useState<CardImage | null>(null);
  const [appendTo, setAppendTo] = useState<{ id: number; title: string } | null>(null);
  const pagesRef = useRef(pages);
  pagesRef.current = pages;

  useEffect(() => {
    loadOpenCv()
      .then(setCv)
      .catch((e) => {
        console.error(e);
        toast(t("Die Scanner-Engine konnte nicht geladen werden. Bitte Seite neu laden."));
      });
  }, []);

  // Seiten an ein bestehendes Dokument anhängen (?append=ID)
  useEffect(() => {
    const id = Number(new URLSearchParams(window.location.search).get("append"));
    if (!id) return;
    db.documents.get(id).then((d) => {
      if (d?.id) setAppendTo({ id: d.id, title: d.title });
    });
  }, []);

  // Vorschaubilder beim Verlassen freigeben
  useEffect(() => () => pagesRef.current.forEach((p) => URL.revokeObjectURL(p.previewUrl)), []);

  const startDraft = (image: HTMLCanvasElement, quad: Quad | null, original: Blob | null, replaceIndex: number | null) => {
    setDraft({
      image,
      original: original ?? new Blob(),
      quad: quad ?? defaultQuad(image.width, image.height),
      filter: replaceIndex !== null && pages[replaceIndex] ? pages[replaceIndex].filter : lastFilter,
      rotation: 0,
      replaceIndex,
    });
    setView("crop");
  };

  const onCapture = (canvas: HTMLCanvasElement, quad: Quad | null) => {
    startDraft(canvas, quad, null, retakeIndex);
    setRetakeIndex(null);
  };

  const onFiles = async (files: File[]) => {
    const images = files.filter((f) => f.type.startsWith("image/"));
    if (!images.length) {
      toast(t("Bitte Bilddateien (JPG oder PNG) auswählen."));
      return;
    }
    let engine = cv;
    if (!engine) {
      setImporting(true);
      try {
        engine = await loadOpenCv();
      } catch {
        setImporting(false);
        toast(t("Die Scanner-Engine ist nicht verfügbar."));
        return;
      }
    }
    if (images.length === 1) {
      const canvas = await loadImageToCanvas(images[0]);
      setImporting(false);
      startDraft(canvas, detectDocument(engine, canvas, 700), images[0], retakeIndex);
      setRetakeIndex(null);
      return;
    }
    // Mehrere Bilder: automatisch zuschneiden und filtern, danach in der Übersicht anpassbar
    setImporting(true);
    try {
      const added: ScanPage[] = [];
      for (const file of images) {
        const canvas = await loadImageToCanvas(file);
        const quad = detectDocument(engine, canvas, 700) ?? defaultQuad(canvas.width, canvas.height, 0);
        const final = await renderFinalPage(engine, canvas, quad, lastFilter, 0);
        added.push({
          id: newId(),
          original: file,
          originalWidth: canvas.width,
          originalHeight: canvas.height,
          quad,
          filter: lastFilter,
          rotation: 0,
          result: final.blob,
          width: final.width,
          height: final.height,
          previewUrl: URL.createObjectURL(final.blob),
        });
        canvas.width = canvas.height = 0;
      }
      setPages((p) => [...p, ...added]);
      toast(t("{n} Bilder hinzugefügt", { n: added.length }));
      setView("review");
    } catch (e) {
      console.error(e);
      toast(t("Ein Bild konnte nicht verarbeitet werden."));
    } finally {
      setImporting(false);
      setRetakeIndex(null);
    }
  };

  const pageFromImage = (img: { blob: Blob; width: number; height: number }): ScanPage => ({
    id: newId(),
    original: img.blob,
    originalWidth: img.width,
    originalHeight: img.height,
    quad: [
      { x: 0, y: 0 },
      { x: img.width, y: 0 },
      { x: img.width, y: img.height },
      { x: 0, y: img.height },
    ],
    filter: "original",
    rotation: 0,
    result: img.blob,
    width: img.width,
    height: img.height,
    previewUrl: URL.createObjectURL(img.blob),
  });

  /** Ausweis: Vorderseite merken, nach der Rückseite beide auf eine A4-Seite setzen */
  const finishIdCard = async (back: CardImage | null, front = idFront) => {
    if (!front) return;
    const sheet = await composeIdCard(front, back);
    setPages((prev) => [...prev, pageFromImage(sheet)]);
    setIdFront(null);
  };

  const confirmFilter = async (filter: ScanFilter, rotation: 0 | 90 | 180 | 270) => {
    if (!draft || !cv) return;
    setBusy(true);
    try {
      const final = await renderFinalPage(cv, draft.image, draft.quad, filter, rotation);
      const original = draft.original.size > 0 ? draft.original : await canvasToBlob(draft.image, "image/jpeg", 0.92);
      const page: ScanPage = {
        id: newId(),
        original,
        originalWidth: draft.image.width,
        originalHeight: draft.image.height,
        quad: draft.quad,
        filter,
        rotation,
        result: final.blob,
        width: final.width,
        height: final.height,
        previewUrl: URL.createObjectURL(final.blob),
      };
      setLastFilter(filter);
      const replace = draft.replaceIndex;
      if (mode === "idcard" && replace === null) {
        const card = { blob: final.blob, width: final.width, height: final.height };
        if (!idFront) {
          setIdFront(card);
          toast(t("Vorderseite gespeichert – jetzt die Rückseite aufnehmen."));
        } else {
          await finishIdCard(card);
          toast(t("Ausweis als eine Seite hinzugefügt"));
        }
        draft.image.width = draft.image.height = 0;
        setDraft(null);
        setView("camera");
        return;
      }
      setPages((prev) => {
        if (replace !== null && prev[replace]) {
          URL.revokeObjectURL(prev[replace].previewUrl);
          const next = [...prev];
          next[replace] = page;
          return next;
        }
        return [...prev, page];
      });
      draft.image.width = draft.image.height = 0;
      setDraft(null);
      setView(replace !== null ? "review" : "camera");
    } catch (e) {
      console.error(e);
      toast(t("Die Seite konnte nicht verarbeitet werden."));
    } finally {
      setBusy(false);
    }
  };

  const editPage = async (index: number) => {
    const p = pages[index];
    const canvas = await loadImageToCanvas(p.original);
    // Falls das Original verkleinert wurde, Ecken umrechnen
    const sx = canvas.width / p.originalWidth;
    const sy = canvas.height / p.originalHeight;
    setDraft({
      image: canvas,
      original: p.original,
      quad: p.quad.map((pt) => ({ x: pt.x * sx, y: pt.y * sy })) as Quad,
      filter: p.filter,
      rotation: p.rotation,
      replaceIndex: index,
    });
    setView("crop");
  };

  const deletePage = (index: number) => {
    setPages((prev) => {
      URL.revokeObjectURL(prev[index].previewUrl);
      const next = prev.filter((_, i) => i !== index);
      if (!next.length) setView("camera");
      return next;
    });
  };

  const save = async () => {
    setSaving(true);
    if (appendTo) {
      try {
        await appendScan(
          appendTo.id,
          pages.map((p) => ({ blob: p.result, width: p.width, height: p.height }))
        );
        toast(t("Seiten hinzugefügt – die Texterkennung läuft im Hintergrund."));
        router.replace(`/reader/?id=${appendTo.id}`);
      } catch (e) {
        console.error(e);
        toast(t("Hinzufügen fehlgeschlagen."));
        setSaving(false);
      }
      return;
    }
    try {
      await saveScan(
        pages.map((p) => ({ blob: p.result, width: p.width, height: p.height })),
        title.trim() || defaultScanTitle()
      );
      toast(t("Gespeichert – die Texterkennung läuft im Hintergrund."));
      router.replace("/");
    } catch (e) {
      console.error(e);
      toast(t("Speichern fehlgeschlagen. Ist der Gerätespeicher voll?"));
      setSaving(false);
    }
  };

  const exitTo = appendTo ? `/reader/?id=${appendTo.id}` : "/";
  const close = useCallback(() => {
    if (pagesRef.current.length) setConfirmClose(true);
    else router.replace(exitTo);
  }, [router, exitTo]);

  const openReview = async () => {
    if (idFront) {
      await finishIdCard(null);
      toast(t("Ausweis nur mit Vorderseite hinzugefügt"));
    }
    setView("review");
  };

  // Von der Startseite: Ausweis-Modus (?mode=idcard) oder schon ausgewählte Galerie-Bilder (?import=1)
  const startupDone = useRef(false);
  useEffect(() => {
    if (startupDone.current) return;
    startupDone.current = true;
    const params = new URLSearchParams(window.location.search);
    if (params.get("mode") === "idcard") setMode("idcard");
    if (params.get("import")) {
      const files = takePendingImages();
      if (files?.length) onFiles(files);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (importing) return <FullScreenLoader label={t("Bilder werden verarbeitet …")} />;


  return (
    <>
      {view === "camera" && (
        <CameraView
          cv={cv}
          pageCount={pages.length}
          lastPreview={pages[pages.length - 1]?.previewUrl}
          onCapture={onCapture}
          onFiles={onFiles}
          onClose={close}
          onReview={openReview}
          mode={mode}
          onModeChange={(m) => {
            setMode(m);
            if (m === "document" && idFront) finishIdCard(null);
          }}
          hint={mode === "idcard" ? (idFront ? t("Rückseite des Ausweises") : t("Vorderseite des Ausweises")) : undefined}
        />
      )}
      {view === "crop" && draft && (
        <CropEditor
          image={draft.image}
          initialQuad={draft.quad}
          cv={cv}
          onBack={() => {
            const back = draft.replaceIndex !== null && retakeIndex === null && pages[draft.replaceIndex] ? "review" : "camera";
            setDraft(null);
            setView(back);
          }}
          onConfirm={(quad) => {
            if (!cv) {
              toast(t("Scanner-Engine lädt noch …"));
              return;
            }
            setDraft({ ...draft, quad });
            setView("filter");
          }}
        />
      )}
      {view === "filter" && draft && cv && (
        <FilterStep
          image={draft.image}
          quad={draft.quad}
          cv={cv}
          initialFilter={draft.filter}
          initialRotation={draft.rotation}
          busy={busy}
          onBack={() => setView("crop")}
          onConfirm={confirmFilter}
        />
      )}
      {view === "review" && (
        <ReviewStep
          pages={pages}
          appendTitle={appendTo?.title}
          title={title}
          saving={saving}
          onTitle={setTitle}
          onReorder={setPages}
          onDelete={deletePage}
          onRetake={(i) => {
            setRetakeIndex(i);
            setView("camera");
          }}
          onEdit={editPage}
          onAddMore={() => setView("camera")}
          onSave={save}
        />
      )}

      <Sheet open={confirmClose} onClose={() => setConfirmClose(false)} title={t("Scan verwerfen?")}>
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          {pages.length === 1 ? t("1 aufgenommene Seite geht verloren.") : t("{n} aufgenommene Seiten gehen verloren.", { n: pages.length })}
        </p>
        <div className="mt-4 flex gap-2">
          <Button className="flex-1" onClick={() => setConfirmClose(false)}>{t("Weiter scannen")}
          </Button>
          <Button variant="danger" className="flex-1" onClick={() => router.replace(exitTo)}>{t("Scan verwerfen")}
          </Button>
        </div>
      </Sheet>
    </>
  );
}
