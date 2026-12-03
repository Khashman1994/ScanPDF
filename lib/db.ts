import { t } from "@/lib/i18n";
import Dexie, { type Table } from "dexie";

export type DocSource = "scan" | "import" | "merge" | "copy";
export type OcrStatus = "pending" | "running" | "done" | "none" | "error";

export interface DocRecord {
  id?: number;
  title: string;
  createdAt: number;
  updatedAt: number;
  pageCount: number;
  size: number;
  source: DocSource;
  ocrStatus: OcrStatus;
  ocrProgress?: number;
  thumbnail?: Blob;
  tags?: string[];
  /** Aus dem erkannten Text vorgeschlagener Name (Datum_Typ_Betrag) – bis der Nutzer ihn übernimmt oder verwirft */
  suggestedTitle?: string;
}

export interface FileRecord {
  docId: number;
  data: Blob;
}

export interface TextRecord {
  docId: number;
  text: string;
}

/** Position eines Bildes auf einer PDF-Seite in PDF-Punkten (Ursprung unten links). */
export interface PlacementRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface OcrJob {
  id?: number;
  docId: number;
  createdAt: number;
  /** Bei Scans: die bearbeiteten Seitenbilder. Fehlt bei importierten PDFs (dann wird gerendert). */
  images?: Blob[];
  rects?: PlacementRect[];
  /** Erste Seite (0-basiert), ab der die Bilder eingefügt wurden – für angehängte Seiten */
  startPage?: number;
}

export interface SignatureRecord {
  id?: number;
  createdAt: number;
  kind: "signature" | "stamp";
  image: Blob;
  width: number;
  height: number;
}

class ScanDB extends Dexie {
  documents!: Table<DocRecord, number>;
  files!: Table<FileRecord, number>;
  texts!: Table<TextRecord, number>;
  ocrJobs!: Table<OcrJob, number>;
  signatures!: Table<SignatureRecord, number>;

  constructor() {
    super("scanpdf");
    this.version(1).stores({
      documents: "++id, updatedAt, title, ocrStatus",
      files: "docId",
      texts: "docId",
      ocrJobs: "++id, docId, createdAt",
      signatures: "++id, createdAt",
    });
    this.version(2).stores({
      documents: "++id, updatedAt, title, ocrStatus, *tags",
    });
  }
}

export const db = new ScanDB();

export async function deleteDocument(docId: number) {
  await db.transaction("rw", [db.documents, db.files, db.texts, db.ocrJobs], async () => {
    await db.documents.delete(docId);
    await db.files.delete(docId);
    await db.texts.delete(docId);
    await db.ocrJobs.where("docId").equals(docId).delete();
  });
}

export async function getPdfBlob(docId: number): Promise<Blob> {
  const rec = await db.files.get(docId);
  if (!rec) throw new Error(t("Die PDF-Datei wurde nicht gefunden."));
  return rec.data;
}

export async function requestPersistentStorage() {
  try {
    if (navigator.storage?.persist && !(await navigator.storage.persisted())) {
      await navigator.storage.persist();
    }
  } catch {
    // Browser unterstützt die Anfrage nicht – Daten bleiben trotzdem in IndexedDB.
  }
}
