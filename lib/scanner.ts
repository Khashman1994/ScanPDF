"use client";
import { t } from "@/lib/i18n";

/* eslint-disable @typescript-eslint/no-explicit-any */
type CV = any;

declare global {
  interface Window {
    cv?: any;
  }
}

let cvPromise: Promise<CV> | null = null;

/** Lädt OpenCV (WebAssembly) einmalig von der eigenen Domain. */
export function loadOpenCv(): Promise<CV> {
  if (cvPromise) return cvPromise;
  cvPromise = new Promise<CV>((resolve, reject) => {
    const finish = async () => {
      try {
        let cv = window.cv;
        if (cv && typeof cv.then === "function") cv = await cv;
        if (!cv?.Mat) {
          await new Promise<void>((res) => {
            const prev = cv.onRuntimeInitialized;
            cv.onRuntimeInitialized = () => {
              prev?.();
              res();
            };
          });
        }
        window.cv = cv;
        resolve(cv);
      } catch (e) {
        reject(e);
      }
    };
    if (window.cv) {
      finish();
      return;
    }
    const script = document.createElement("script");
    script.src = "/vendor/opencv/opencv.js";
    script.async = true;
    script.onload = () => finish();
    script.onerror = () => reject(new Error(t("Die Scanner-Engine (OpenCV) konnte nicht geladen werden.")));
    document.head.appendChild(script);
  });
  cvPromise.catch(() => {
    cvPromise = null;
  });
  return cvPromise;
}

export interface Point {
  x: number;
  y: number;
}

/** Ecken in der Reihenfolge oben links, oben rechts, unten rechts, unten links. */
export type Quad = [Point, Point, Point, Point];

export type ScanFilter = "original" | "magic" | "document" | "grayscale";

export function orderCorners(pts: Point[]): Quad {
  const bySum = [...pts].sort((a, b) => a.x + a.y - (b.x + b.y));
  const byDiff = [...pts].sort((a, b) => a.y - a.x - (b.y - b.x));
  return [bySum[0], byDiff[0], bySum[3], byDiff[3]];
}

export function defaultQuad(width: number, height: number, inset = 0.06): Quad {
  const ix = width * inset;
  const iy = height * inset;
  return [
    { x: ix, y: iy },
    { x: width - ix, y: iy },
    { x: width - ix, y: height - iy },
    { x: ix, y: height - iy },
  ];
}

export function fullQuad(width: number, height: number): Quad {
  return defaultQuad(width, height, 0);
}

function polygonArea(q: Point[]) {
  let a = 0;
  for (let i = 0; i < q.length; i++) {
    const p = q[i];
    const n = q[(i + 1) % q.length];
    a += p.x * n.y - n.x * p.y;
  }
  return Math.abs(a) / 2;
}

/**
 * Sucht das größte viereckige Objekt (Dokument) im Bild.
 * Arbeitet intern auf einer verkleinerten Kopie und liefert Koordinaten im Originalmaßstab.
 */
export function detectDocument(cv: CV, source: HTMLCanvasElement | HTMLVideoElement, maxSide = 500): Quad | null {
  const sw = source instanceof HTMLVideoElement ? source.videoWidth : source.width;
  const sh = source instanceof HTMLVideoElement ? source.videoHeight : source.height;
  if (!sw || !sh) return null;
  const scale = Math.min(1, maxSide / Math.max(sw, sh));
  const w = Math.round(sw * scale);
  const h = Math.round(sh * scale);
  const small = document.createElement("canvas");
  small.width = w;
  small.height = h;
  const sctx = small.getContext("2d", { willReadFrequently: true })!;
  sctx.drawImage(source, 0, 0, w, h);

  const src = cv.imread(small);
  const gray = new cv.Mat();
  const blurred = new cv.Mat();
  const edges = new cv.Mat();
  const kernel = cv.getStructuringElement(cv.MORPH_RECT, new cv.Size(5, 5));
  const contours = new cv.MatVector();
  const hierarchy = new cv.Mat();
  let best: Quad | null = null;
  try {
    cv.cvtColor(src, gray, cv.COLOR_RGBA2GRAY);
    cv.GaussianBlur(gray, blurred, new cv.Size(5, 5), 0);
    // Hintergrund-Struktur reduzieren, damit Text nicht als Kante zählt
    cv.morphologyEx(blurred, blurred, cv.MORPH_CLOSE, kernel, new cv.Point(-1, -1), 2);
    cv.Canny(blurred, edges, 50, 150);
    cv.dilate(edges, edges, kernel);
    cv.findContours(edges, contours, hierarchy, cv.RETR_LIST, cv.CHAIN_APPROX_SIMPLE);

    const candidates: { area: number; idx: number }[] = [];
    for (let i = 0; i < contours.size(); i++) {
      const c = contours.get(i);
      candidates.push({ area: cv.contourArea(c), idx: i });
      c.delete();
    }
    candidates.sort((a, b) => b.area - a.area);
    const minArea = w * h * 0.12;

    for (const cand of candidates.slice(0, 8)) {
      if (cand.area < minArea) break;
      const c = contours.get(cand.idx);
      const approx = new cv.Mat();
      const peri = cv.arcLength(c, true);
      cv.approxPolyDP(c, approx, 0.02 * peri, true);
      if (approx.rows === 4 && cv.isContourConvex(approx)) {
        const pts: Point[] = [];
        for (let j = 0; j < 4; j++) {
          pts.push({ x: approx.data32S[j * 2] / scale, y: approx.data32S[j * 2 + 1] / scale });
        }
        best = orderCorners(pts);
      }
      approx.delete();
      c.delete();
      if (best) break;
    }

    if (!best && candidates.length && candidates[0].area >= minArea) {
      // Kein sauberes Viereck: kleinstes umschließendes Rechteck der größten Kontur nehmen
      const c = contours.get(candidates[0].idx);
      const rect = cv.minAreaRect(c);
      const pts = cv.RotatedRect.points(rect) as { x: number; y: number }[];
      best = orderCorners(pts.map((p) => ({ x: p.x / scale, y: p.y / scale })));
      c.delete();
    }
  } finally {
    src.delete();
    gray.delete();
    blurred.delete();
    edges.delete();
    kernel.delete();
    contours.delete();
    hierarchy.delete();
  }
  if (best) {
    const clamped = best.map((p) => ({
      x: Math.min(Math.max(p.x, 0), sw),
      y: Math.min(Math.max(p.y, 0), sh),
    })) as Quad;
    if (polygonArea(clamped) < sw * sh * 0.12) return null;
    // Durch die Kanten-Dilatation liegt das Viereck minimal außerhalb des Blatts – leicht nach innen ziehen
    const cx = clamped.reduce((s, p) => s + p.x, 0) / 4;
    const cy = clamped.reduce((s, p) => s + p.y, 0) / 4;
    const k = 0.012;
    return clamped.map((p) => ({ x: p.x + (cx - p.x) * k, y: p.y + (cy - p.y) * k })) as Quad;
  }
  return null;
}

const dist = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

/** Schneidet das Dokument aus und entzerrt die Perspektive. */
export function warpDocument(cv: CV, image: HTMLCanvasElement, quad: Quad, maxSide = 2000): HTMLCanvasElement {
  const [tl, tr, br, bl] = quad;
  let outW = Math.max(dist(tl, tr), dist(bl, br));
  let outH = Math.max(dist(tl, bl), dist(tr, br));
  const scale = Math.min(1, maxSide / Math.max(outW, outH));
  outW = Math.max(1, Math.round(outW * scale));
  outH = Math.max(1, Math.round(outH * scale));

  const src = cv.imread(image);
  const dst = new cv.Mat();
  const srcPts = cv.matFromArray(4, 1, cv.CV_32FC2, [tl.x, tl.y, tr.x, tr.y, br.x, br.y, bl.x, bl.y]);
  const dstPts = cv.matFromArray(4, 1, cv.CV_32FC2, [0, 0, outW, 0, outW, outH, 0, outH]);
  const M = cv.getPerspectiveTransform(srcPts, dstPts);
  const out = document.createElement("canvas");
  try {
    cv.warpPerspective(src, dst, M, new cv.Size(outW, outH), cv.INTER_LINEAR, cv.BORDER_REPLICATE, new cv.Scalar());
    cv.imshow(out, dst);
  } finally {
    src.delete();
    dst.delete();
    srcPts.delete();
    dstPts.delete();
    M.delete();
  }
  return out;
}

/** Wendet einen Scan-Filter an und liefert ein neues Canvas. */
export function applyFilter(cv: CV, image: HTMLCanvasElement, filter: ScanFilter): HTMLCanvasElement {
  const out = document.createElement("canvas");
  out.width = image.width;
  out.height = image.height;
  if (filter === "original") {
    out.getContext("2d")!.drawImage(image, 0, 0);
    return out;
  }
  if (filter === "grayscale") {
    const ctx = out.getContext("2d")!;
    ctx.filter = "grayscale(1) contrast(1.1)";
    ctx.drawImage(image, 0, 0);
    ctx.filter = "none";
    return out;
  }
  if (filter === "magic") {
    magicColor(cv, image, out);
    return out;
  }
  // Dokument-Modus: Beleuchtung ausgleichen, dann adaptives Thresholding für weißen Hintergrund
  const src = cv.imread(image);
  const gray = new cv.Mat();
  const bg = new cv.Mat();
  const norm = new cv.Mat();
  const bin = new cv.Mat();
  const k = Math.max(15, Math.round(Math.max(image.width, image.height) / 40)) | 1;
  const kernel = cv.getStructuringElement(cv.MORPH_ELLIPSE, new cv.Size(k, k));
  try {
    cv.cvtColor(src, gray, cv.COLOR_RGBA2GRAY);
    cv.morphologyEx(gray, bg, cv.MORPH_CLOSE, kernel);
    cv.medianBlur(bg, bg, 21);
    cv.divide(gray, bg, norm, 255);
    let block = Math.round(Math.max(image.width, image.height) / 50);
    if (block % 2 === 0) block += 1;
    block = Math.max(11, block);
    cv.adaptiveThreshold(norm, bin, 255, cv.ADAPTIVE_THRESH_GAUSSIAN_C, cv.THRESH_BINARY, block, 12);
    // Leicht mit der normalisierten Version mischen, damit Kanten nicht ausfransen
    cv.addWeighted(bin, 0.75, norm, 0.25, 0, bin);
    cv.imshow(out, bin);
  } finally {
    src.delete();
    gray.delete();
    bg.delete();
    norm.delete();
    bin.delete();
    kernel.delete();
  }
  return out;
}

/**
 * „Magic Color“: Papierhintergrund (auch schattig/grau) wird reinweiß, Tinte, Stempel,
 * Logos und Markierungen bleiben farbig und werden kräftiger.
 * 1. Hintergrundhelligkeit je Farbkanal auf einem verkleinerten Bild schätzen
 *    (Schließen entfernt Schrift, Weichzeichnen glättet), wieder hochskalieren.
 * 2. Bild durch den Hintergrund teilen → gleichmäßig ausgeleuchtet, Papier ≈ 255.
 * 3. Pixelweise: Tonwertkurve (Weißpunkt/Schwarzpunkt), fast-weiße Pixel → #FFFFFF,
 *    farbige Pixel bekommen mehr Sättigung.
 */
/**
 * Große farbige Flächen (Logos, Stempelkissen-Farbe, Markierungen) überleben das
 * „Schließen“ und würden sonst als Papier gelten und ausbleichen. Deshalb wird der
 * Papierton nur aus hellen, ungesättigten Pixeln geschätzt und Lücken werden per
 * normalisierter Weichzeichnung aus der Umgebung aufgefüllt.
 */
function estimatePaper(cv: CV, small: any) {
  const w = small.cols;
  const h = small.rows;
  const data: Uint8Array = small.data;
  const n = w * h;
  const num = new Float32Array(n * 4);
  const den = new Float32Array(n);
  let paperPixels = 0;
  for (let i = 0; i < n; i++) {
    const r = data[i * 4];
    const g = data[i * 4 + 1];
    const b = data[i * 4 + 2];
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const sat = max === 0 ? 0 : (max - min) / max;
    const isPaper = sat < 0.16 && max > 70 ? 1 : 0;
    paperPixels += isPaper;
    den[i] = isPaper;
    num[i * 4] = r * isPaper;
    num[i * 4 + 1] = g * isPaper;
    num[i * 4 + 2] = b * isPaper;
    num[i * 4 + 3] = 255 * isPaper;
  }
  // Fast kein Papier erkannt (z. B. vollflächig farbiger Flyer): Schätzung unverändert lassen
  if (paperPixels < n * 0.2) {
    cv.GaussianBlur(small, small, new cv.Size(0, 0), 3);
    return;
  }
  const numMat = cv.matFromArray(h, w, cv.CV_32FC4, num);
  const denMat = cv.matFromArray(h, w, cv.CV_32FC1, den);
  try {
    const sigma = Math.max(w, h) / 40;
    cv.GaussianBlur(numMat, numMat, new cv.Size(0, 0), sigma);
    cv.GaussianBlur(denMat, denMat, new cv.Size(0, 0), sigma);
    // Zweiter, breiter Durchgang für größere Lücken
    const numWide = new cv.Mat();
    const denWide = new cv.Mat();
    try {
      cv.GaussianBlur(numMat, numWide, new cv.Size(0, 0), sigma * 4);
      cv.GaussianBlur(denMat, denWide, new cv.Size(0, 0), sigma * 4);
      const nf: Float32Array = numMat.data32F;
      const df: Float32Array = denMat.data32F;
      const nw: Float32Array = numWide.data32F;
      const dw: Float32Array = denWide.data32F;
      for (let i = 0; i < n; i++) {
        const useNear = df[i] > 0.15;
        const d = useNear ? df[i] : dw[i];
        const src = useNear ? nf : nw;
        if (d < 1e-4) continue;
        data[i * 4] = Math.min(255, src[i * 4] / d);
        data[i * 4 + 1] = Math.min(255, src[i * 4 + 1] / d);
        data[i * 4 + 2] = Math.min(255, src[i * 4 + 2] / d);
        data[i * 4 + 3] = 255;
      }
    } finally {
      numWide.delete();
      denWide.delete();
    }
  } finally {
    numMat.delete();
    denMat.delete();
  }
}

function magicColor(cv: CV, image: HTMLCanvasElement, out: HTMLCanvasElement) {
  const src = cv.imread(image);
  const small = new cv.Mat();
  const bg = new cv.Mat();
  const norm = new cv.Mat();
  const maxSide = Math.max(image.width, image.height);
  const scale = Math.min(1, 480 / maxSide);
  const k = Math.max(9, Math.round(480 / 32)) | 1;
  const kernel = cv.getStructuringElement(cv.MORPH_ELLIPSE, new cv.Size(k, k));
  try {
    cv.resize(src, small, new cv.Size(Math.max(1, Math.round(image.width * scale)), Math.max(1, Math.round(image.height * scale))), 0, 0, cv.INTER_AREA);
    cv.morphologyEx(small, small, cv.MORPH_CLOSE, kernel);
    cv.medianBlur(small, small, 7);
    estimatePaper(cv, small);
    cv.resize(small, bg, new cv.Size(image.width, image.height), 0, 0, cv.INTER_LINEAR);
    cv.divide(src, bg, norm, 255);

    const px: Uint8Array = norm.data;
    const BLACK = 28;
    const WHITE = 222;
    const range = WHITE - BLACK;
    // Kurve als Tabelle: lineare Spreizung plus leichtes Gamma für satte Tinte
    const lut = new Uint8ClampedArray(256);
    for (let v = 0; v < 256; v++) {
      const t = Math.min(1, Math.max(0, (v - BLACK) / range));
      lut[v] = Math.round(Math.pow(t, 1.15) * 255);
    }
    for (let i = 0; i < px.length; i += 4) {
      let r = lut[px[i]];
      let g = lut[px[i + 1]];
      let b = lut[px[i + 2]];
      const max = Math.max(r, g, b);
      const min = Math.min(r, g, b);
      const sat = max === 0 ? 0 : (max - min) / max;
      if (min > 232 || (max > 240 && sat < 0.08)) {
        r = g = b = 255;
      } else if (sat > 0.12) {
        // Farbe verstärken: vom Grauwert weg schieben
        const gray = 0.299 * r + 0.587 * g + 0.114 * b;
        const boost = 1.45;
        r = gray + (r - gray) * boost;
        g = gray + (g - gray) * boost;
        b = gray + (b - gray) * boost;
      }
      px[i] = r < 0 ? 0 : r > 255 ? 255 : r;
      px[i + 1] = g < 0 ? 0 : g > 255 ? 255 : g;
      px[i + 2] = b < 0 ? 0 : b > 255 ? 255 : b;
      px[i + 3] = 255;
    }
    cv.imshow(out, norm);
  } finally {
    src.delete();
    small.delete();
    bg.delete();
    norm.delete();
    kernel.delete();
  }
}

export function scaleQuad(q: Quad, sx: number, sy: number): Quad {
  return q.map((p) => ({ x: p.x * sx, y: p.y * sy })) as Quad;
}

export function loadImageToCanvas(blob: Blob, maxSide = 3000): Promise<HTMLCanvasElement> {
  return createImageBitmap(blob, { imageOrientation: "from-image" }).then((bmp) => {
    const scale = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
    const c = document.createElement("canvas");
    c.width = Math.round(bmp.width * scale);
    c.height = Math.round(bmp.height * scale);
    c.getContext("2d")!.drawImage(bmp, 0, 0, c.width, c.height);
    bmp.close();
    return c;
  });
}
