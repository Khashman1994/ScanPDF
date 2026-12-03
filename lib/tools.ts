"use client";

import { t } from "@/lib/i18n";

import { PDFArray, PDFDocument, PDFName, PDFNumber, PDFRawStream } from "pdf-lib";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { db, getPdfBlob } from "./db";
import { replacePdf } from "./documents";
import { canvasToBlob, createPdfFromImages, extractPageText, renderPageToCanvas, type PageImage } from "./pdf";
import { downloadBlob, safeFileName } from "./util";

const baseName = (title: string) => safeFileName(title).replace(/\.pdf$/i, "");

/* ---------------------------------------------------------------- Seiten anhängen */

/** Hängt neu gescannte Seiten an ein bestehendes Dokument an und startet die OCR nur für diese Seiten. */
export async function appendScan(docId: number, pages: PageImage[]) {
  const doc = await db.documents.get(docId);
  if (!doc) throw new Error(t("Dokument nicht gefunden"));
  const original = await PDFDocument.load(new Uint8Array(await (await getPdfBlob(docId)).arrayBuffer()), {
    ignoreEncryption: true,
  });
  const startPage = original.getPageCount();
  const { bytes: newBytes, rects } = await createPdfFromImages(pages, doc.title);
  const addition = await PDFDocument.load(newBytes);
  const copied = await original.copyPages(addition, addition.getPageIndices());
  copied.forEach((p) => original.addPage(p));
  const merged = await original.save();
  await replacePdf(docId, merged, { ocrStatus: "pending", ocrProgress: 0 });
  await db.ocrJobs.add({ docId, createdAt: Date.now(), images: pages.map((p) => p.blob), rects, startPage });
}

/* ---------------------------------------------------------------- Bilder */

/** Rendert alle Seiten als JPEG-Dateien (ca. 200 dpi). */
export async function renderPagesAsImages(pdf: PDFDocumentProxy, title: string, onProgress?: (p: number) => void) {
  const files: File[] = [];
  for (let i = 1; i <= pdf.numPages; i++) {
    const page = await pdf.getPage(i);
    const vp = page.getViewport({ scale: 1 });
    const width = Math.min(2400, Math.round((vp.width / 72) * 200));
    const canvas = await renderPageToCanvas(pdf, i, width);
    const blob = await canvasToBlob(canvas, "image/jpeg", 0.9);
    canvas.width = canvas.height = 0;
    const suffix = pdf.numPages > 1 ? `-Seite-${i}` : "";
    files.push(new File([blob], `${baseName(title)}${suffix}.jpg`, { type: "image/jpeg" }));
    onProgress?.(i / pdf.numPages);
  }
  return files;
}

/** Teilt Dateien über das Android-Teilen-Menü (z. B. „In Galerie speichern“), sonst Download. */
export async function shareOrDownloadFiles(files: File[], title: string) {
  if (navigator.canShare?.({ files })) {
    try {
      await navigator.share({ files, title });
      return "shared" as const;
    } catch (e) {
      if ((e as DOMException)?.name === "AbortError") return "aborted" as const;
    }
  }
  for (const f of files) {
    downloadBlob(f, f.name);
    await new Promise((r) => setTimeout(r, 350));
  }
  return "downloaded" as const;
}

/* ---------------------------------------------------------------- Drucken */

/** Druckt das Dokument über den Druckdialog von Android/Chrome. */
export async function printDocument(pdf: PDFDocumentProxy) {
  const root = document.createElement("div");
  root.id = "print-root";
  const urls: string[] = [];
  for (let i = 1; i <= pdf.numPages; i++) {
    const page = await pdf.getPage(i);
    const vp = page.getViewport({ scale: 1 });
    const canvas = await renderPageToCanvas(pdf, i, Math.min(2000, Math.round((vp.width / 72) * 170)));
    const blob = await canvasToBlob(canvas, "image/jpeg", 0.9);
    canvas.width = canvas.height = 0;
    const url = URL.createObjectURL(blob);
    urls.push(url);
    const img = document.createElement("img");
    img.src = url;
    img.alt = "";
    root.appendChild(img);
  }
  document.body.appendChild(root);
  await Promise.all(
    Array.from(root.querySelectorAll("img")).map((img) => (img.complete ? Promise.resolve() : img.decode().catch(() => {})))
  );
  const cleanup = () => {
    root.remove();
    urls.forEach((u) => URL.revokeObjectURL(u));
    window.removeEventListener("afterprint", cleanup);
  };
  window.addEventListener("afterprint", cleanup);
  window.print();
  // Fallback, falls „afterprint“ nicht ausgelöst wird
  setTimeout(() => {
    if (document.body.contains(root)) cleanup();
  }, 60_000);
}

/* ---------------------------------------------------------------- Komprimieren */

export type CompressLevel = "strong" | "medium" | "light";
const LEVELS: Record<CompressLevel, { maxSide: number; quality: number }> = {
  strong: { maxSide: 1300, quality: 0.5 },
  medium: { maxSide: 1700, quality: 0.62 },
  light: { maxSide: 2000, quality: 0.75 },
};

const isName = (obj: unknown, name: string) => obj === PDFName.of(name);

/**
 * Verkleinert alle JPEG-Bilder im PDF (Auflösung + Qualität).
 * Text, Textebene der OCR, Unterschriften und Vektorgrafik bleiben unverändert.
 */
export async function compressPdf(bytes: Uint8Array, level: CompressLevel): Promise<Uint8Array> {
  const { maxSide, quality } = LEVELS[level];
  return recompressImages(bytes, () => maxSide, quality);
}

/* ---------------------------------------------------------------- Exportgröße */

export type ExportSize = "small" | "medium" | "original";
export const EXPORT_SIZES: { id: ExportSize; label: string; hint: string; dpi?: number; quality?: number }[] = [
  { id: "small", label: t("Klein"), hint: t("E-Mail / Portal · ca. 100 DPI"), dpi: 100, quality: 0.6 },
  { id: "medium", label: t("Mittel"), hint: t("Standard · ca. 150 DPI"), dpi: 150, quality: 0.72 },
  { id: "original", label: t("Original"), hint: t("Volle Qualität, unverändert") },
];

/**
 * Rechnet eingebettete Fotos/Scans auf die Ziel-Auflösung herunter.
 * Die erlaubte Pixelzahl ergibt sich aus der größten Seite des Dokuments (Zoll × DPI),
 * Text und Vektorgrafik bleiben unverändert.
 */
export async function exportWithSize(bytes: Uint8Array, size: ExportSize): Promise<Uint8Array> {
  const preset = EXPORT_SIZES.find((s) => s.id === size)!;
  if (!preset.dpi) return bytes;
  const doc = await PDFDocument.load(bytes, { ignoreEncryption: true });
  const longest = Math.max(...doc.getPages().map((p) => Math.max(p.getWidth(), p.getHeight())), 1);
  const maxSide = Math.max(400, Math.round((longest / 72) * preset.dpi));
  const out = await recompressImages(bytes, () => maxSide, preset.quality!);
  return out.length < bytes.length ? out : bytes;
}

async function recompressImages(bytes: Uint8Array, maxSideFor: () => number, quality: number): Promise<Uint8Array> {
  const maxSide = maxSideFor();
  const doc = await PDFDocument.load(bytes, { ignoreEncryption: true });
  for (const [ref, obj] of doc.context.enumerateIndirectObjects()) {
    if (!(obj instanceof PDFRawStream)) continue;
    const dict = obj.dict;
    if (!isName(dict.get(PDFName.of("Subtype")), "Image")) continue;
    const filter = dict.get(PDFName.of("Filter"));
    const isJpeg =
      isName(filter, "DCTDecode") || (filter instanceof PDFArray && filter.size() === 1 && isName(filter.get(0), "DCTDecode"));
    if (!isJpeg) continue;
    const cs = dict.get(PDFName.of("ColorSpace"));
    if (!isName(cs, "DeviceRGB") && !isName(cs, "DeviceGray")) continue;
    if (dict.get(PDFName.of("SMask")) || dict.get(PDFName.of("Decode"))) continue;
    try {
      const bmp = await createImageBitmap(new Blob([obj.contents as BlobPart], { type: "image/jpeg" }));
      const scale = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(bmp.width * scale));
      canvas.height = Math.max(1, Math.round(bmp.height * scale));
      const ctx = canvas.getContext("2d")!;
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
      bmp.close();
      const blob = await canvasToBlob(canvas, "image/jpeg", quality);
      const newContents = new Uint8Array(await blob.arrayBuffer());
      if (newContents.length >= obj.contents.length) continue;
      const newDict = dict.clone(doc.context);
      newDict.set(PDFName.of("Width"), PDFNumber.of(canvas.width));
      newDict.set(PDFName.of("Height"), PDFNumber.of(canvas.height));
      newDict.set(PDFName.of("ColorSpace"), PDFName.of("DeviceRGB"));
      newDict.set(PDFName.of("BitsPerComponent"), PDFNumber.of(8));
      newDict.set(PDFName.of("Filter"), PDFName.of("DCTDecode"));
      newDict.delete(PDFName.of("DecodeParms"));
      doc.context.assign(ref, PDFRawStream.of(newDict, newContents));
      canvas.width = canvas.height = 0;
    } catch {
      // Bild lässt sich nicht dekodieren – unverändert lassen
    }
  }
  return doc.save({ useObjectStreams: true });
}

/* ---------------------------------------------------------------- Passwort */

/** Erstellt eine mit Passwort geschützte Kopie (AES-256). */
export async function encryptPdf(bytes: Uint8Array, password: string): Promise<Uint8Array> {
  const { PDFDocument: SecurePDF } = await import("@cantoo/pdf-lib");
  const doc = await SecurePDF.load(bytes, { ignoreEncryption: true });
  doc.encrypt({
    userPassword: password,
    ownerPassword: password,
    permissions: {
      printing: "highResolution",
      modifying: false,
      copying: true,
      annotating: false,
      fillingForms: true,
      contentAccessibility: true,
      documentAssembly: false,
    },
  });
  return doc.save();
}

/* ---------------------------------------------------------------- Word */

/** Exportiert den (erkannten) Text als Word-Datei – eine Seite des PDFs pro Seite im Dokument. */
export async function exportDocx(pdf: PDFDocumentProxy, title: string): Promise<File> {
  const { Document, Packer, Paragraph, TextRun, HeadingLevel, PageBreak } = await import("docx");
  const children: InstanceType<typeof Paragraph>[] = [new Paragraph({ text: title, heading: HeadingLevel.TITLE })];
  for (let i = 1; i <= pdf.numPages; i++) {
    const text = await extractPageText(pdf, i);
    if (i > 1) children.push(new Paragraph({ children: [new PageBreak()] }));
    if (pdf.numPages > 1) children.push(new Paragraph({ text: t("Seite {n}", { n: i }), heading: HeadingLevel.HEADING_2 }));
    const lines = text.split("\n").map((l) => l.trim());
    if (!lines.some(Boolean)) {
      children.push(new Paragraph({ children: [new TextRun({ text: t("(Kein Text erkannt)"), italics: true })] }));
      continue;
    }
    for (const line of lines) children.push(new Paragraph({ children: [new TextRun(line)] }));
  }
  const docx = new Document({
    creator: "ScanPDF",
    title,
    styles: { default: { document: { run: { font: "Calibri", size: 22 } } } },
    sections: [{ children }],
  });
  const blob = await Packer.toBlob(docx);
  return new File([blob], `${baseName(title)}.docx`, {
    type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  });
}

/* ---------------------------------------------------------------- Ausweis-Collage */

export interface CardImage {
  blob: Blob;
  width: number;
  height: number;
}

/**
 * Setzt Vorder- und Rückseite eines Ausweises in Originalgröße (85,6 × 54 mm)
 * untereinander auf eine A4-Seite (200 dpi).
 */
export async function composeIdCard(front: CardImage, back: CardImage | null): Promise<PageImage> {
  const DPI = 200;
  const mm = (v: number) => Math.round((v / 25.4) * DPI);
  const W = mm(210);
  const H = mm(297);
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, W, H);
  const cardW = mm(85.6);
  const draw = async (img: CardImage, top: number) => {
    const bmp = await createImageBitmap(img.blob);
    const portrait = bmp.height > bmp.width;
    const srcW = portrait ? bmp.height : bmp.width;
    const srcH = portrait ? bmp.width : bmp.height;
    const h = Math.round((cardW * srcH) / srcW);
    const x = Math.round((W - cardW) / 2);
    ctx.save();
    if (portrait) {
      ctx.translate(x + cardW / 2, top + h / 2);
      ctx.rotate(-Math.PI / 2);
      ctx.drawImage(bmp, -h / 2, -cardW / 2, h, cardW);
    } else {
      ctx.drawImage(bmp, x, top, cardW, h);
    }
    ctx.restore();
    bmp.close();
    return h;
  };
  const top = mm(40);
  const h1 = await draw(front, top);
  if (back) await draw(back, top + h1 + mm(20));
  const blob = await canvasToBlob(canvas, "image/jpeg", 0.85);
  canvas.width = canvas.height = 0;
  return { blob, width: W, height: H };
}

/* ---------------------------------------------------------------- Ausfüllen */

export interface FillPlacement {
  pageIndex: number;
  /** Grundlinien-Anfang in PDF-Koordinaten (aus viewport.convertToPdfPoint) */
  x: number;
  y: number;
  size: number;
  rotation: number;
  text: string;
  dingbat: boolean;
}

/** Schreibt Text, Häkchen und Kreuze dauerhaft (und durchsuchbar) in das PDF. */
export async function embedFillText(original: Uint8Array, items: FillPlacement[]): Promise<Uint8Array> {
  const { StandardFonts, rgb, degrees: deg } = await import("pdf-lib");
  const doc = await PDFDocument.load(original, { ignoreEncryption: true });
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const zapf = await doc.embedFont(StandardFonts.ZapfDingbats);
  for (const it of items) {
    const f = it.dingbat ? zapf : font;
    let text = "";
    for (const ch of it.text) {
      try {
        f.encodeText(ch);
        text += ch;
      } catch {
        text += "?";
      }
    }
    if (!text.trim()) continue;
    doc.getPage(it.pageIndex).drawText(text, {
      x: it.x,
      y: it.y,
      size: it.size,
      font: f,
      color: rgb(0.07, 0.07, 0.07),
      rotate: deg(it.rotation),
    });
  }
  return doc.save();
}

export interface DrawingPlacement {
  pageIndex: number;
  /** Punkte in PDF-Koordinaten (Benutzerraum der Seite) */
  points: [number, number][];
  width: number;
  /** #rrggbb */
  color: string;
  marker: boolean;
}

/** Baut einen geglätteten SVG-Pfad (Y negativ, da drawSvgPath die Y-Achse spiegelt). */
function smoothSvgPath(pts: [number, number][]): string {
  const f = (v: number) => (Math.round(v * 100) / 100).toString();
  const P = (x: number, y: number) => `${f(x)} ${f(-y)}`;
  if (pts.length === 1) return `M ${P(pts[0][0], pts[0][1])} L ${P(pts[0][0] + 0.01, pts[0][1])}`;
  let d = `M ${P(pts[0][0], pts[0][1])}`;
  for (let i = 1; i < pts.length - 1; i++) {
    const [x, y] = pts[i];
    const [nx, ny] = pts[i + 1];
    d += ` Q ${P(x, y)} ${P((x + nx) / 2, (y + ny) / 2)}`;
  }
  const last = pts[pts.length - 1];
  return d + ` L ${P(last[0], last[1])}`;
}

/** Bettet Stift- und Textmarker-Striche dauerhaft als Vektorpfade ins PDF ein. */
export async function embedDrawings(original: Uint8Array, strokes: DrawingPlacement[]): Promise<Uint8Array> {
  const { rgb, BlendMode, LineCapStyle, LineJoinStyle, pushGraphicsState, popGraphicsState, setLineJoin } = await import("pdf-lib");
  const doc = await PDFDocument.load(original, { ignoreEncryption: true });
  for (const s of strokes) {
    if (!s.points.length) continue;
    const page = doc.getPage(s.pageIndex);
    const hex = s.color.replace("#", "");
    const color = rgb(parseInt(hex.slice(0, 2), 16) / 255, parseInt(hex.slice(2, 4), 16) / 255, parseInt(hex.slice(4, 6), 16) / 255);
    page.pushOperators(pushGraphicsState(), setLineJoin(LineJoinStyle.Round));
    page.drawSvgPath(smoothSvgPath(s.points), {
      x: 0,
      y: 0,
      borderColor: color,
      borderWidth: s.width,
      borderLineCap: s.marker ? LineCapStyle.Projecting : LineCapStyle.Round,
      ...(s.marker ? { borderOpacity: 0.38, blendMode: BlendMode.Multiply } : {}),
    });
    page.pushOperators(popGraphicsState());
  }
  return doc.save();
}


/* ---------------------------------------------------------------- Schwärzen */

export interface RedactionBox {
  pageNumber: number;
  /** Ecken als Anteil der angezeigten (ggf. gedrehten) Seite */
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/**
 * Echtes Schwärzen: Jede betroffene Seite wird als Bild (ca. 200 DPI) gerendert,
 * die Bereiche werden schwarz übermalt und die Seite wird durch dieses Bild ersetzt.
 * Das Ergebnis ist ein NEUES PDF, in das nur die Seiten kopiert werden – damit bleiben
 * keine verwaisten Objekte mit dem alten Text in der Datei zurück.
 * Liefert zusätzlich die Seitenbilder, damit die Texterkennung sie wieder durchsuchbar machen kann.
 */
export async function redactDocument(
  pdf: PDFDocumentProxy,
  original: Uint8Array,
  boxes: RedactionBox[],
  title: string
): Promise<{ bytes: Uint8Array; ocrPages: { pageIndex: number; image: Blob; rect: { x: number; y: number; w: number; h: number } }[] }> {
  const { degrees: deg } = await import("pdf-lib");
  const src = await PDFDocument.load(original, { ignoreEncryption: true });
  const out = await PDFDocument.create();
  out.setTitle(title);
  out.setProducer("ScanPDF");
  out.setCreator("ScanPDF");
  const byPage = new Map<number, RedactionBox[]>();
  for (const b of boxes) byPage.set(b.pageNumber, [...(byPage.get(b.pageNumber) ?? []), b]);
  const ocrPages: { pageIndex: number; image: Blob; rect: { x: number; y: number; w: number; h: number } }[] = [];

  for (let i = 0; i < src.getPageCount(); i++) {
    const list = byPage.get(i + 1);
    if (!list) {
      const [copy] = await out.copyPages(src, [i]);
      out.addPage(copy);
      continue;
    }
    const page = await pdf.getPage(i + 1);
    const display = page.getViewport({ scale: 1 });
    const flat1 = page.getViewport({ scale: 1, rotation: 0 });
    const scale = Math.min(200 / 72, 2600 / Math.max(flat1.width, flat1.height));
    const flat = page.getViewport({ scale, rotation: 0 });
    const canvas = await renderPageToCanvas(pdf, i + 1, Math.round(flat.width), 0);
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = "#000";
    for (const b of list) {
      const pts = [
        [b.x0, b.y0],
        [b.x1, b.y1],
      ].map(([fx, fy]) => {
        const [px, py] = display.convertToPdfPoint(fx * display.width, fy * display.height);
        return flat.convertToViewportPoint(px, py) as [number, number];
      });
      const left = Math.floor(Math.min(pts[0][0], pts[1][0])) - 1;
      const top = Math.floor(Math.min(pts[0][1], pts[1][1])) - 1;
      const right = Math.ceil(Math.max(pts[0][0], pts[1][0])) + 1;
      const bottom = Math.ceil(Math.max(pts[0][1], pts[1][1])) + 1;
      ctx.fillRect(left, top, right - left, bottom - top);
    }
    const jpeg = await canvasToBlob(canvas, "image/jpeg", 0.9);
    canvas.width = canvas.height = 0;
    const img = await out.embedJpg(new Uint8Array(await jpeg.arrayBuffer()));
    const newPage = out.addPage([flat1.width, flat1.height]);
    newPage.drawImage(img, { x: 0, y: 0, width: flat1.width, height: flat1.height });
    if (page.rotate) newPage.setRotation(deg(page.rotate));
    ocrPages.push({ pageIndex: i, image: jpeg, rect: { x: 0, y: 0, w: flat1.width, h: flat1.height } });
  }
  return { bytes: await out.save({ useObjectStreams: true }), ocrPages };
}

/* ---------------------------------------------------------------- Wasserzeichen */

/** Setzt einen diagonalen, halbtransparenten Schriftzug mittig auf jede Seite (auch gedrehte). */
export async function addWatermark(bytes: Uint8Array, rawText: string): Promise<Uint8Array> {
  const { StandardFonts, rgb, degrees: deg } = await import("pdf-lib");
  const doc = await PDFDocument.load(bytes, { ignoreEncryption: true });
  const font = await doc.embedFont(StandardFonts.HelveticaBold);
  let text = "";
  for (const ch of rawText.trim()) {
    try {
      font.encodeText(ch);
      text += ch;
    } catch {
      text += "?";
    }
  }
  if (!text) return bytes;
  for (const page of doc.getPages()) {
    const box = page.getMediaBox();
    const rot = ((page.getRotation().angle % 360) + 360) % 360;
    const dispW = rot % 180 ? box.height : box.width;
    const dispH = rot % 180 ? box.width : box.height;
    // Auf dem Bildschirm von links unten nach rechts oben
    const screenAngle = (Math.atan2(dispH, dispW) * 180) / Math.PI;
    const theta = screenAngle + rot;
    const diag = Math.hypot(dispW, dispH);
    const size = Math.min(Math.min(dispW, dispH) * 0.16, (diag * 0.78) / font.widthOfTextAtSize(text, 1));
    const tw = font.widthOfTextAtSize(text, size);
    const th = font.heightAtSize(size, { descender: false });
    const t = (theta * Math.PI) / 180;
    const cx = box.x + box.width / 2;
    const cy = box.y + box.height / 2;
    // Textanfang so verschieben, dass die Mitte des Schriftzugs in der Seitenmitte liegt
    const x = cx - (Math.cos(t) * tw) / 2 + (Math.sin(t) * th) / 2;
    const y = cy - (Math.sin(t) * tw) / 2 - (Math.cos(t) * th) / 2;
    page.drawText(text, { x, y, size, font, color: rgb(0.55, 0.55, 0.6), opacity: 0.3, rotate: deg(theta) });
  }
  return doc.save({ useObjectStreams: true });
}
