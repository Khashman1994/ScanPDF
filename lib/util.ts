"use client";
import { intlLocale } from "./i18n";

export function safeFileName(title: string) {
  const base = title.replace(/[\\/:*?"<>|]+/g, " ").replace(/\s+/g, " ").trim() || "Dokument";
  return base.toLowerCase().endsWith(".pdf") ? base : `${base}.pdf`;
}

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** Teilt die PDF über das Android-/iOS-Teilen-Menü, sonst Download. */
export async function shareOrDownload(blob: Blob, title: string) {
  const filename = safeFileName(title);
  const file = new File([blob], filename, { type: "application/pdf" });
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: filename });
      return;
    } catch (e) {
      if ((e as DOMException)?.name === "AbortError") return;
    }
  }
  downloadBlob(blob, filename);
}

export function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024).toLocaleString(intlLocale())} KB`;
  return `${(bytes / 1024 / 1024).toLocaleString(intlLocale(), { minimumFractionDigits: 1, maximumFractionDigits: 1 })} MB`;
}

export function formatDate(ts: number) {
  return new Date(ts).toLocaleString(intlLocale(), {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function defaultScanTitle() {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, "0");
  return `Scan ${p(d.getDate())}.${p(d.getMonth() + 1)}.${d.getFullYear()} ${p(d.getHours())}.${p(d.getMinutes())}`;
}

export function normalizeForSearch(s: string) {
  return s.toLocaleLowerCase("de-DE").replace(/\s+/g, " ");
}

export function makeSnippet(text: string, query: string, radius = 50) {
  const norm = normalizeForSearch(text);
  const q = normalizeForSearch(query.trim());
  const flat = text.replace(/\s+/g, " ");
  const i = norm.indexOf(q);
  if (i < 0) return "";
  const start = Math.max(0, i - radius);
  const end = Math.min(flat.length, i + q.length + radius);
  return (start > 0 ? "…" : "") + flat.slice(start, end) + (end < flat.length ? "…" : "");
}
