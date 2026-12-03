"use client";
import { t } from "@/lib/i18n";

import { PDFDocument, degrees } from "pdf-lib";
import type { PDFDocumentProxy } from "pdfjs-dist";
import type { PlacementRect } from "./db";

type PdfJs = typeof import("pdfjs-dist");
let pdfjsPromise: Promise<PdfJs> | null = null;

/** Lädt pdf.js nur im Browser und setzt den Worker auf die lokal ausgelieferte Datei. */
export function loadPdfJs(): Promise<PdfJs> {
  if (!pdfjsPromise) {
    pdfjsPromise = import("pdfjs-dist").then((mod) => {
      mod.GlobalWorkerOptions.workerSrc = "/vendor/pdfjs/pdf.worker.min.mjs";
      return mod;
    });
  }
  return pdfjsPromise;
}

export async function openPdf(data: ArrayBuffer | Uint8Array): Promise<PDFDocumentProxy> {
  const pdfjs = await loadPdfJs();
  // pdf.js übernimmt den Puffer – deshalb eine Kopie übergeben.
  const bytes = data instanceof Uint8Array ? data.slice() : new Uint8Array(data.slice(0));
  return pdfjs.getDocument({ data: bytes }).promise;
}

/** Gibt Worker-Ressourcen eines geöffneten PDFs frei. */
export function closePdf(pdf: PDFDocumentProxy | null | undefined): Promise<void> {
  return pdf ? pdf.loadingTask.destroy().catch(() => {}) : Promise.resolve();
}

export const A4 = { w: 595.28, h: 841.89 };

export interface PageImage {
  blob: Blob;
  width: number;
  height: number;
}

/** Erstellt ein PDF aus JPEG-Seitenbildern. Jede Seite ist A4 (Hoch- oder Querformat). */
export async function createPdfFromImages(pages: PageImage[], title: string) {
  const doc = await PDFDocument.create();
  doc.setTitle(title);
  doc.setCreator("ScanPDF");
  doc.setProducer("ScanPDF (pdf-lib)");
  const rects: PlacementRect[] = [];
  for (const p of pages) {
    const bytes = new Uint8Array(await p.blob.arrayBuffer());
    const img = await doc.embedJpg(bytes);
    const landscape = p.width > p.height;
    const pw = landscape ? A4.h : A4.w;
    const ph = landscape ? A4.w : A4.h;
    const scale = Math.min(pw / p.width, ph / p.height);
    const w = p.width * scale;
    const h = p.height * scale;
    const x = (pw - w) / 2;
    const y = (ph - h) / 2;
    const page = doc.addPage([pw, ph]);
    page.drawImage(img, { x, y, width: w, height: h });
    rects.push({ x, y, w, h });
  }
  const bytes = await doc.save();
  return { bytes, rects };
}

export function bytesToBlob(bytes: Uint8Array): Blob {
  return new Blob([bytes as BlobPart], { type: "application/pdf" });
}

/** Extrahiert den gesamten Text eines PDFs (für die globale Suche). */
export async function extractText(pdf: PDFDocumentProxy): Promise<string> {
  const parts: string[] = [];
  for (let i = 1; i <= pdf.numPages; i++) {
    parts.push(await extractPageText(pdf, i));
  }
  return parts.join("\n\n");
}

export async function extractPageText(pdf: PDFDocumentProxy, pageNumber: number): Promise<string> {
  const page = await pdf.getPage(pageNumber);
  const content = await page.getTextContent();
  let out = "";
  for (const item of content.items) {
    if ("str" in item) {
      out += item.str;
      out += item.hasEOL ? "\n" : " ";
    }
  }
  return out.replace(/[ \t]+/g, " ").trim();
}

/** Rendert eine Seite in ein Canvas. rotation=null nutzt die Seitendrehung des PDFs. */
export async function renderPageToCanvas(
  pdf: PDFDocumentProxy,
  pageNumber: number,
  targetWidth: number,
  rotation: number | null = null
): Promise<HTMLCanvasElement> {
  const page = await pdf.getPage(pageNumber);
  const base = page.getViewport({ scale: 1, rotation: rotation ?? page.rotate });
  const viewport = page.getViewport({ scale: targetWidth / base.width, rotation: rotation ?? page.rotate });
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.floor(viewport.width));
  canvas.height = Math.max(1, Math.floor(viewport.height));
  await page.render({ canvas, viewport, background: "#ffffff" }).promise;
  return canvas;
}

export function canvasToBlob(canvas: HTMLCanvasElement, type = "image/jpeg", quality = 0.85): Promise<Blob> {
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error(t("Bild konnte nicht erstellt werden.")))), type, quality)
  );
}

export async function makeThumbnail(pdf: PDFDocumentProxy): Promise<Blob> {
  const canvas = await renderPageToCanvas(pdf, 1, 240);
  return canvasToBlob(canvas, "image/jpeg", 0.75);
}

export interface PageEdit {
  /** 0-basierter Index der Seite im Original */
  source: number;
  /** zusätzliche Drehung in Grad (Vielfaches von 90) */
  rotate: number;
}

/** Baut ein neues PDF mit neuer Reihenfolge, gelöschten und gedrehten Seiten. */
export async function applyPageEdits(original: Uint8Array, edits: PageEdit[]): Promise<Uint8Array> {
  const src = await PDFDocument.load(original, { ignoreEncryption: true });
  const out = await PDFDocument.create();
  out.setTitle(src.getTitle() ?? "");
  out.setCreator("ScanPDF");
  const copied = await out.copyPages(
    src,
    edits.map((e) => e.source)
  );
  copied.forEach((page, i) => {
    const current = page.getRotation().angle;
    page.setRotation(degrees((((current + edits[i].rotate) % 360) + 360) % 360));
    out.addPage(page);
  });
  return out.save();
}

/** Fügt mehrere PDFs in der angegebenen Reihenfolge zusammen. */
export async function mergePdfs(files: Uint8Array[], title: string): Promise<Uint8Array> {
  const out = await PDFDocument.create();
  out.setTitle(title);
  out.setCreator("ScanPDF");
  for (const bytes of files) {
    const src = await PDFDocument.load(bytes, { ignoreEncryption: true });
    const pages = await out.copyPages(src, src.getPageIndices());
    pages.forEach((p) => out.addPage(p));
  }
  return out.save();
}

export interface StampPlacement {
  /** 0-basierter Seitenindex */
  pageIndex: number;
  /** Ecke unten links des Bildes in PDF-Koordinaten (aus viewport.convertToPdfPoint) */
  x: number;
  y: number;
  /** Größe in PDF-Punkten */
  width: number;
  height: number;
  /** Seitendrehung in Grad, damit das Bild in der Anzeige aufrecht erscheint */
  rotation: number;
  png: Uint8Array;
}

/** Brennt Unterschriften/Stempel dauerhaft in die Seiten ein. */
export async function embedImages(original: Uint8Array, items: StampPlacement[]): Promise<Uint8Array> {
  const doc = await PDFDocument.load(original, { ignoreEncryption: true });
  for (const it of items) {
    const img = await doc.embedPng(it.png);
    const page = doc.getPage(it.pageIndex);
    page.drawImage(img, {
      x: it.x,
      y: it.y,
      width: it.width,
      height: it.height,
      rotate: degrees(it.rotation),
    });
  }
  return doc.save();
}
