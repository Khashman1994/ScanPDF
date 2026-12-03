"use client";

import {
  PDFDocument,
  StandardFonts,
  TextRenderingMode,
  beginText,
  endText,
  popGraphicsState,
  pushGraphicsState,
  setCharacterSqueeze,
  setFontAndSize,
  setTextMatrix,
  setTextRenderingMode,
  showText,
  type PDFFont,
} from "pdf-lib";
import type { Worker } from "tesseract.js";
import type { PlacementRect } from "./db";

export interface OcrWord {
  text: string;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export interface OcrPageResult {
  text: string;
  words: OcrWord[];
  imageWidth: number;
  imageHeight: number;
}

let workerPromise: Promise<Worker> | null = null;

const ARABIC_KEY = "scanpdf-ocr-ara";
export function isArabicOcrEnabled(): boolean {
  try {
    return localStorage.getItem(ARABIC_KEY) === "1";
  } catch {
    return false;
  }
}
/** Arabisch zusätzlich erkennen – die Engine wird beim nächsten Auftrag mit den neuen Sprachen gestartet. */
export function setArabicOcr(on: boolean) {
  try {
    if (on) localStorage.setItem(ARABIC_KEY, "1");
    else localStorage.removeItem(ARABIC_KEY);
  } catch {
    /* egal */
  }
  void terminateOcr();
}

/** Erstellt (einmalig) einen Tesseract-Worker, der alle Dateien von der eigenen Domain lädt. */
function getWorker(): Promise<Worker> {
  if (!workerPromise) {
    workerPromise = import("tesseract.js").then(async ({ createWorker, OEM }) => {
      const langs = isArabicOcrEnabled() ? ["deu", "eng", "ara"] : ["deu", "eng"];
      const worker = await createWorker(langs, OEM.LSTM_ONLY, {
        workerPath: "/vendor/tesseract/worker.min.js",
        corePath: "/vendor/tesseract/core",
        langPath: "/vendor/tesseract/lang",
        gzip: true,
        workerBlobURL: false,
        cacheMethod: "none",
      });
      await worker.setParameters({ preserve_interword_spaces: "1" });
      return worker;
    });
    workerPromise.catch(() => {
      workerPromise = null;
    });
  }
  return workerPromise;
}

export async function terminateOcr() {
  if (workerPromise) {
    const w = await workerPromise.catch(() => null);
    workerPromise = null;
    await w?.terminate();
  }
}

export async function recognizeImage(image: Blob | HTMLCanvasElement): Promise<OcrPageResult> {
  const worker = await getWorker();
  let width: number;
  let height: number;
  if (image instanceof HTMLCanvasElement) {
    width = image.width;
    height = image.height;
  } else {
    const bmp = await createImageBitmap(image);
    width = bmp.width;
    height = bmp.height;
    bmp.close();
  }
  const { data } = await worker.recognize(image, {}, { text: true, blocks: true });
  const words: OcrWord[] = [];
  for (const block of data.blocks ?? []) {
    for (const para of block.paragraphs) {
      for (const line of para.lines) {
        for (const w of line.words) {
          const t = w.text.trim();
          if (!t || w.confidence < 20) continue;
          words.push({ text: t, ...w.bbox });
        }
      }
    }
  }
  return { text: data.text ?? "", words, imageWidth: width, imageHeight: height };
}

const ARABIC_RE = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/;

const encodableCache = new Map<string, boolean>();
function sanitizeForFont(font: PDFFont, text: string): string {
  let out = "";
  for (const ch of text) {
    let ok = encodableCache.get(ch);
    if (ok === undefined) {
      try {
        font.encodeText(ch);
        ok = true;
      } catch {
        ok = false;
      }
      encodableCache.set(ch, ok);
    }
    out += ok ? ch : "?";
  }
  return out;
}

export interface TextLayerPage {
  pageIndex: number;
  result: OcrPageResult;
  /** Bereich, den das OCR-Bild auf der Seite einnimmt (PDF-Punkte, unrotiert) */
  rect: PlacementRect;
}

/**
 * Legt eine unsichtbare, markierbare Textebene (Render-Modus 3) passgenau
 * über die erkannten Wörter. Dadurch wird das PDF durchsuchbar.
 */
export async function addInvisibleTextLayer(pdfBytes: Uint8Array, pages: TextLayerPage[]): Promise<Uint8Array> {
  const doc = await PDFDocument.load(pdfBytes, { ignoreEncryption: true });
  const font = await doc.embedFont(StandardFonts.Helvetica);
  // Arabische (und persische) Wörter brauchen eine Schrift mit diesen Zeichen
  const needsArabic = pages.some((p) => p.result.words.some((w) => ARABIC_RE.test(w.text)));
  let arabicFont: PDFFont | null = null;
  if (needsArabic) {
    try {
      const fontkit = (await import("@pdf-lib/fontkit")).default;
      doc.registerFontkit(fontkit);
      const data = new Uint8Array(await (await fetch("/vendor/fonts/noto-sans-arabic.woff")).arrayBuffer());
      arabicFont = await doc.embedFont(data, { subset: true });
    } catch (e) {
      console.warn("Arabische Schrift nicht verfügbar", e);
    }
  }
  for (const { pageIndex, result, rect } of pages) {
    if (pageIndex >= doc.getPageCount() || result.words.length === 0) continue;
    const page = doc.getPage(pageIndex);
    const fontKey = page.node.newFontDictionary(font.name, font.ref);
    const arabicKey = arabicFont ? page.node.newFontDictionary(arabicFont.name, arabicFont.ref) : null;
    const sx = rect.w / result.imageWidth;
    const sy = rect.h / result.imageHeight;
    const ops = [pushGraphicsState(), beginText(), setTextRenderingMode(TextRenderingMode.Invisible)];
    for (const w of result.words) {
      // Unsichtbare Richtungszeichen (bei arabischer Erkennung) gehören nicht in die Textebene
      const raw = w.text.replace(/[\u200E\u200F\u202A-\u202E\u2066-\u2069]/g, "");
      if (!raw.trim()) continue;
      const arabic = !!arabicFont && !!arabicKey && ARABIC_RE.test(raw);
      const useFont = arabic ? arabicFont! : font;
      const text = arabic ? raw : sanitizeForFont(font, raw);
      const boxW = (w.x1 - w.x0) * sx;
      const boxH = (w.y1 - w.y0) * sy;
      if (boxW <= 0 || boxH <= 0) continue;
      const size = Math.max(1, boxH * 0.9);
      const natural = useFont.widthOfTextAtSize(text, size);
      const squeeze = natural > 0 ? (boxW / natural) * 100 : 100;
      const x = rect.x + w.x0 * sx;
      const baseline = rect.y + rect.h - w.y1 * sy + boxH * 0.18;
      ops.push(
        setFontAndSize(arabic ? arabicKey! : fontKey, size),
        setCharacterSqueeze(squeeze),
        setTextMatrix(1, 0, 0, 1, x, baseline),
        showText(useFont.encodeText(text + " "))
      );
    }
    ops.push(endText(), popGraphicsState());
    page.pushOperators(...ops);
  }
  return doc.save();
}
