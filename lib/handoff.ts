"use client";

/**
 * Übergabe zwischen Seiten ohne Neuladen (Client-Navigation behält den Modulzustand):
 * z. B. „Bilder importieren“ auf der Startseite → Scanner verarbeitet die Bilder.
 */
let pendingImages: File[] | null = null;

export function setPendingImages(files: File[]) {
  pendingImages = files;
}

export function takePendingImages(): File[] | null {
  const f = pendingImages;
  pendingImages = null;
  return f;
}

/** Ereignisse für die Dateien-Ansicht (Importieren, Suchen, Auswählen) */
export const LIBRARY_EVENTS = {
  import: "scanpdf:import",
  search: "scanpdf:search",
  select: "scanpdf:select",
} as const;

export type HomeTab = "start" | "dateien" | "werkzeuge";
export const TAB_KEY = "scanpdf-tab";

/** Werkzeuge, die im Reader direkt geöffnet werden können (?tool=…) */
export type ReaderTool =
  | "fill"
  | "draw"
  | "sign"
  | "redact"
  | "watermark"
  | "pages"
  | "compress"
  | "password"
  | "text"
  | "word"
  | "images"
  | "print"
  | "share";
