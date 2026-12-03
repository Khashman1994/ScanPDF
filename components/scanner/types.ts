import type { Quad, ScanFilter } from "@/lib/scanner";

export interface ScanPage {
  id: string;
  /** Originalaufnahme (für erneutes Bearbeiten) */
  original: Blob;
  originalWidth: number;
  originalHeight: number;
  quad: Quad;
  filter: ScanFilter;
  rotation: 0 | 90 | 180 | 270;
  /** Fertig bearbeitetes Seitenbild (JPEG) */
  result: Blob;
  width: number;
  height: number;
  previewUrl: string;
}

/** Aktuell in Bearbeitung befindliche Aufnahme */
export interface Draft {
  image: HTMLCanvasElement;
  original: Blob;
  quad: Quad;
  filter: ScanFilter;
  rotation: 0 | 90 | 180 | 270;
  /** Index der Seite, die ersetzt wird (neu aufnehmen / bearbeiten) */
  replaceIndex: number | null;
}

export const FILTER_LABELS: Record<ScanFilter, string> = {
  original: "Original",
  magic: "Magic Color",
  document: "Schwarz-Weiß",
  grayscale: "Graustufen",
};
