"use client";

import { applyFilter, warpDocument, type Quad, type ScanFilter } from "@/lib/scanner";
import { canvasToBlob } from "@/lib/pdf";

export function rotateCanvas(src: HTMLCanvasElement, rotation: 0 | 90 | 180 | 270): HTMLCanvasElement {
  if (rotation === 0) return src;
  const out = document.createElement("canvas");
  const swap = rotation === 90 || rotation === 270;
  out.width = swap ? src.height : src.width;
  out.height = swap ? src.width : src.height;
  const ctx = out.getContext("2d")!;
  ctx.translate(out.width / 2, out.height / 2);
  ctx.rotate((rotation * Math.PI) / 180);
  ctx.drawImage(src, -src.width / 2, -src.height / 2);
  return out;
}

export function downscale(src: HTMLCanvasElement, maxSide: number): HTMLCanvasElement {
  const s = Math.min(1, maxSide / Math.max(src.width, src.height));
  if (s === 1) return src;
  const out = document.createElement("canvas");
  out.width = Math.round(src.width * s);
  out.height = Math.round(src.height * s);
  out.getContext("2d")!.drawImage(src, 0, 0, out.width, out.height);
  return out;
}

/** Komplette Verarbeitung: Entzerren → Filter → Drehen → JPEG */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function renderFinalPage(cv: any, image: HTMLCanvasElement, quad: Quad, filter: ScanFilter, rotation: 0 | 90 | 180 | 270) {
  const warped = warpDocument(cv, image, quad, 2000);
  const filtered = applyFilter(cv, warped, filter);
  const rotated = rotateCanvas(filtered, rotation);
  const blob = await canvasToBlob(rotated, "image/jpeg", filter === "original" ? 0.82 : 0.8);
  const result = { blob, width: rotated.width, height: rotated.height };
  warped.width = warped.height = 0;
  return result;
}
