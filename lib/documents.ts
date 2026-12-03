"use client";
import { t } from "@/lib/i18n";

import { db, getPdfBlob, type DocRecord, type DocSource, type OcrStatus, type PlacementRect } from "./db";
import { analyzeDocumentText } from "./smartname";
import { bytesToBlob, closePdf, createPdfFromImages, extractText, makeThumbnail, mergePdfs, openPdf, type PageImage } from "./pdf";

/** Speichert ein PDF neu (nach Bearbeitung) und aktualisiert Vorschau, Seitenzahl und Suchtext. */
export async function replacePdf(docId: number, bytes: Uint8Array, extra: Partial<DocRecord> = {}) {
  const pdf = await openPdf(bytes);
  try {
    const [thumbnail, text] = await Promise.all([makeThumbnail(pdf), extractText(pdf)]);
    const blob = bytesToBlob(bytes);
    // Nach abgeschlossener Texterkennung einen Dateinamen vorschlagen
    const suggestion = extra.ocrStatus === "done" ? analyzeDocumentText(text).suggestion : undefined;
    await db.transaction("rw", [db.documents, db.files, db.texts], async () => {
      await db.files.put({ docId, data: blob });
      await db.texts.put({ docId, text });
      const current = suggestion ? await db.documents.get(docId) : undefined;
      await db.documents.update(docId, {
        ...(suggestion && current && current.source !== "copy" && current.title !== suggestion ? { suggestedTitle: suggestion } : {}),
        pageCount: pdf.numPages,
        size: blob.size,
        thumbnail,
        updatedAt: Date.now(),
        ...extra,
      });
    });
  } finally {
    await closePdf(pdf);
  }
}

async function insertDocument(
  bytes: Uint8Array,
  title: string,
  source: DocSource,
  ocr: { status: OcrStatus; images?: Blob[]; rects?: PlacementRect[] },
  /** Jobs legt der Aufrufer selbst an; Text trotzdem sofort lesen */
  manualJobs = false
): Promise<number> {
  const pdf = await openPdf(bytes);
  try {
    const thumbnail = await makeThumbnail(pdf);
    const text = ocr.status === "pending" && !manualJobs ? "" : await extractText(pdf);
    const blob = bytesToBlob(bytes);
    const now = Date.now();
    const suggestion = text && !manualJobs ? analyzeDocumentText(text).suggestion : undefined;
    return await db.transaction("rw", [db.documents, db.files, db.texts, db.ocrJobs], async () => {
      const docId = await db.documents.add({
        title,
        createdAt: now,
        updatedAt: now,
        pageCount: pdf.numPages,
        size: blob.size,
        source,
        ocrStatus: ocr.status,
        thumbnail,
        ...(suggestion && suggestion !== title ? { suggestedTitle: suggestion } : {}),
      });
      await db.files.put({ docId, data: blob });
      await db.texts.put({ docId, text });
      if (ocr.status === "pending" && !manualJobs) {
        await db.ocrJobs.add({ docId, createdAt: now, images: ocr.images, rects: ocr.rects });
      }
      return docId;
    });
  } finally {
    await closePdf(pdf);
  }
}

/** Speichert einen Mehrseiten-Scan als PDF und stellt die Texterkennung in die Warteschlange. */
export async function saveScan(pages: PageImage[], title: string): Promise<number> {
  const { bytes, rects } = await createPdfFromImages(pages, title);
  return insertDocument(bytes, title, "scan", {
    status: "pending",
    images: pages.map((p) => p.blob),
    rects,
  });
}

/** Importiert eine externe PDF. Hat sie keinen Text (z. B. gescanntes Papier), läuft die OCR. */
export async function importPdfFile(file: File): Promise<number> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const pdf = await openPdf(bytes);
  let hasText: boolean;
  try {
    const text = await extractText(pdf);
    hasText = text.replace(/\s/g, "").length >= Math.min(30, 10 * pdf.numPages);
  } finally {
    await closePdf(pdf);
  }
  const title = file.name.replace(/\.pdf$/i, "") || t("Importiertes Dokument");
  return insertDocument(bytes, title, "import", { status: hasText ? "none" : "pending" });
}

/** Führt mehrere Dokumente der Bibliothek zu einem neuen zusammen. */
export async function mergeDocuments(docIds: number[], title: string): Promise<number> {
  const files: Uint8Array[] = [];
  for (const id of docIds) {
    files.push(new Uint8Array(await (await getPdfBlob(id)).arrayBuffer()));
  }
  const bytes = await mergePdfs(files, title);
  return insertDocument(bytes, title, "merge", { status: "none" });
}

/**
 * Speichert eine bearbeitete Kopie (z. B. geschwärzt oder mit Wasserzeichen) als neues Dokument.
 * Seiten, die als Bild ersetzt wurden, werden zur Texterkennung eingereiht, damit sie durchsuchbar bleiben.
 */
export async function saveDerivedCopy(
  bytes: Uint8Array,
  title: string,
  ocrPages: { pageIndex: number; image: Blob; rect: PlacementRect }[] = [],
  tags?: string[]
): Promise<number> {
  const docId = await insertDocument(bytes, title, "copy", { status: ocrPages.length ? "pending" : "none" }, true);
  if (tags?.length) await db.documents.update(docId, { tags });
  if (ocrPages.length) {
    const now = Date.now();
    await db.ocrJobs.bulkAdd(
      ocrPages.map((p, i) => ({ docId, createdAt: now + i, images: [p.image], rects: [p.rect], startPage: p.pageIndex }))
    );
  }
  return docId;
}
