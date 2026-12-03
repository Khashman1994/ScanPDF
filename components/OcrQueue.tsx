"use client";

import { useEffect, useRef, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { db, getPdfBlob } from "@/lib/db";
import { addInvisibleTextLayer, recognizeImage, terminateOcr, type TextLayerPage } from "@/lib/ocr";
import { closePdf, openPdf, renderPageToCanvas } from "@/lib/pdf";
import { replacePdf } from "@/lib/documents";

/**
 * Arbeitet im Hintergrund alle offenen Texterkennungs-Aufträge ab,
 * solange die App geöffnet ist. Unterbrochene Aufträge werden beim nächsten Start fortgesetzt.
 */
/** Wartet, bis der Browser gerade nichts Wichtigeres zu tun hat (Scrollen, Tippen, Zeichnen). */
function whenIdle(timeout = 2500): Promise<void> {
  return new Promise((resolve) => {
    if (typeof window.requestIdleCallback === "function") window.requestIdleCallback(() => resolve(), { timeout });
    else setTimeout(resolve, 60);
  });
}

/** Fortschritt höchstens alle 0,8 s speichern – jedes Speichern lässt Listen neu zeichnen. */
function progressWriter(docId: number) {
  let last = 0;
  return async (value: number) => {
    const now = Date.now();
    if (value < 1 && now - last < 800) return;
    last = now;
    await db.documents.update(docId, { ocrProgress: value });
  };
}

/** Die Erkennungs-Engine belegt viel Speicher – nach getaner Arbeit wieder freigeben. */
const IDLE_SHUTDOWN_MS = 20_000;

export default function OcrQueue() {
  const jobCount = useLiveQuery(() => db.ocrJobs.count(), [], 0);
  const busy = useRef(false);
  const [tick, setTick] = useState(0);
  const shutdownTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!jobCount || busy.current) return;
    busy.current = true;
    if (shutdownTimer.current) clearTimeout(shutdownTimer.current);
    (async () => {
      try {
        for (;;) {
          const job = await db.ocrJobs.orderBy("createdAt").first();
          if (!job) break;
          const doc = await db.documents.get(job.docId);
          if (!doc) {
            await db.ocrJobs.delete(job.id!);
            continue;
          }
          try {
            await db.documents.update(job.docId, { ocrStatus: "running", ocrProgress: 0 });
            const original = new Uint8Array(await (await getPdfBlob(job.docId)).arrayBuffer());
            const layers: TextLayerPage[] = [];
            const setProgress = progressWriter(job.docId);

            if (job.images?.length && job.rects?.length) {
              for (let i = 0; i < job.images.length; i++) {
                await whenIdle();
                const result = await recognizeImage(job.images[i]);
                layers.push({ pageIndex: (job.startPage ?? 0) + i, result, rect: job.rects[i] });
                await setProgress((i + 1) / job.images.length);
              }
            } else {
              const pdf = await openPdf(original);
              try {
                for (let i = 1; i <= pdf.numPages; i++) {
                  // Das Rendern der Seite läuft im Vordergrund – nur in Ruhephasen, damit die App flüssig bleibt
                  await whenIdle();
                  const page = await pdf.getPage(i);
                  const [x0, y0, x1, y1] = page.view;
                  const width = x1 - x0;
                  // Ohne Seitendrehung rendern, damit die Koordinaten zum Seiteninhalt passen
                  const canvas = await renderPageToCanvas(pdf, i, Math.min(2200, Math.round(width * 2.5)), 0);
                  const result = await recognizeImage(canvas);
                  layers.push({ pageIndex: i - 1, result, rect: { x: x0, y: y0, w: width, h: y1 - y0 } });
                  canvas.width = canvas.height = 0;
                  await setProgress(i / pdf.numPages);
                }
              } finally {
                await closePdf(pdf);
              }
            }

            // Dokument könnte während der Erkennung gelöscht worden sein
            if (!(await db.documents.get(job.docId))) {
              await db.ocrJobs.delete(job.id!);
              continue;
            }
            const withText = await addInvisibleTextLayer(original, layers);
            // Weitere Aufträge für dasselbe Dokument (z. B. mehrere geschwärzte Seiten)? Dann noch nicht „fertig“.
            const more = (await db.ocrJobs.where("docId").equals(job.docId).count()) > 1;
            await replacePdf(job.docId, withText, more ? { ocrStatus: "pending", ocrProgress: 0 } : { ocrStatus: "done", ocrProgress: 1 });
            await db.ocrJobs.delete(job.id!);
          } catch (err) {
            console.error("Texterkennung fehlgeschlagen", err);
            await db.documents.update(job.docId, { ocrStatus: "error" });
            await db.ocrJobs.delete(job.id!);
          }
        }
      } finally {
        busy.current = false;
        // Falls während der letzten Runde neue Aufträge kamen, erneut starten
        if (await db.ocrJobs.count()) setTick((t) => t + 1);
        else
          shutdownTimer.current = setTimeout(() => {
            if (!busy.current) terminateOcr();
          }, IDLE_SHUTDOWN_MS);
      }
    })();
  }, [jobCount, tick]);

  return null;
}
