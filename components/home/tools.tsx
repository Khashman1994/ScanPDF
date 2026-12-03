"use client";

import { t } from "@/lib/i18n";

import {
  Camera,
  Droplets,
  FileStack,
  FileText,
  FileUp,
  Highlighter,
  IdCard,
  Images,
  Layers,
  Lock,
  Minimize2,
  PenLine,
  Printer,
  ScanText,
  Share2,
  SquareDashedMousePointer,
  Type,
} from "lucide-react";
import type { ReactNode } from "react";
import type { ReaderTool } from "@/lib/handoff";

export type ToolAction =
  | { kind: "scan"; mode?: "idcard" }
  | { kind: "importImages" }
  | { kind: "importPdf" }
  | { kind: "merge" }
  | { kind: "doc"; tool: ReaderTool };

export interface ToolDef {
  id: string;
  label: string;
  /** Kurzbeschreibung in der Werkzeug-Übersicht */
  hint: string;
  icon: ReactNode;
  /** Tailwind-Klassen für den farbigen Kreis */
  tint: string;
  action: ToolAction;
}

const c = "size-6";

export const TOOLS: Record<string, ToolDef> = {
  scan: { id: "scan", label: t("Scannen"), hint: t("Dokument mit der Kamera erfassen"), icon: <Camera className={c} />, tint: "bg-accent-50 text-accent-600 dark:bg-accent-600/15 dark:text-accent-100", action: { kind: "scan" } },
  idcard: { id: "idcard", label: t("Ausweis"), hint: t("Vorder- und Rückseite auf eine A4-Seite"), icon: <IdCard className={c} />, tint: "bg-teal-50 text-teal-600 dark:bg-teal-500/15 dark:text-teal-300", action: { kind: "scan", mode: "idcard" } },
  images: { id: "images", label: t("Bilder importieren"), hint: t("Fotos aus der Galerie als PDF"), icon: <Images className={c} />, tint: "bg-sky-50 text-sky-600 dark:bg-sky-500/15 dark:text-sky-300", action: { kind: "importImages" } },
  pdf: { id: "pdf", label: t("PDF importieren"), hint: t("Vorhandene PDF-Datei öffnen"), icon: <FileUp className={c} />, tint: "bg-indigo-50 text-indigo-600 dark:bg-indigo-500/15 dark:text-indigo-300", action: { kind: "importPdf" } },
  text: { id: "text", label: t("Text erkennen"), hint: t("Text anzeigen und kopieren"), icon: <ScanText className={c} />, tint: "bg-emerald-50 text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-300", action: { kind: "doc", tool: "text" } },
  sign: { id: "sign", label: t("Unterschreiben"), hint: t("Unterschrift oder Stempel einfügen"), icon: <PenLine className={c} />, tint: "bg-violet-50 text-violet-600 dark:bg-violet-500/15 dark:text-violet-300", action: { kind: "doc", tool: "sign" } },
  fill: { id: "fill", label: t("Ausfüllen"), hint: t("Formulare ausfüllen, Text, ✓, ✗, Datum"), icon: <Type className={c} />, tint: "bg-blue-50 text-blue-600 dark:bg-blue-500/15 dark:text-blue-300", action: { kind: "doc", tool: "fill" } },
  draw: { id: "draw", label: t("Markieren"), hint: t("Stift und Textmarker"), icon: <Highlighter className={c} />, tint: "bg-yellow-50 text-yellow-600 dark:bg-yellow-500/15 dark:text-yellow-300", action: { kind: "doc", tool: "draw" } },
  redact: { id: "redact", label: t("Schwärzen"), hint: t("IBAN, Ausweisnummer sicher entfernen"), icon: <SquareDashedMousePointer className={c} />, tint: "bg-zinc-100 text-zinc-800 dark:bg-zinc-800 dark:text-zinc-200", action: { kind: "doc", tool: "redact" } },
  watermark: { id: "watermark", label: t("Wasserzeichen"), hint: t("„Kopie – nur zur Vorlage bei …“"), icon: <Droplets className={c} />, tint: "bg-cyan-50 text-cyan-600 dark:bg-cyan-500/15 dark:text-cyan-300", action: { kind: "doc", tool: "watermark" } },
  pages: { id: "pages", label: t("Seiten"), hint: t("Drehen, löschen, sortieren"), icon: <FileStack className={c} />, tint: "bg-orange-50 text-orange-600 dark:bg-orange-500/15 dark:text-orange-300", action: { kind: "doc", tool: "pages" } },
  merge: { id: "merge", label: t("Zusammen­fügen"), hint: t("Mehrere PDFs zu einem"), icon: <Layers className={c} />, tint: "bg-rose-50 text-rose-600 dark:bg-rose-500/15 dark:text-rose-300", action: { kind: "merge" } },
  compress: { id: "compress", label: t("Verkleinern"), hint: t("Dateigröße reduzieren"), icon: <Minimize2 className={c} />, tint: "bg-lime-50 text-lime-700 dark:bg-lime-500/15 dark:text-lime-300", action: { kind: "doc", tool: "compress" } },
  password: { id: "password", label: t("Passwort"), hint: t("PDF mit Passwort schützen"), icon: <Lock className={c} />, tint: "bg-amber-50 text-amber-600 dark:bg-amber-500/15 dark:text-amber-300", action: { kind: "doc", tool: "password" } },
  word: { id: "word", label: t("Zu Word"), hint: t("Als .docx exportieren"), icon: <FileText className={c} />, tint: "bg-blue-50 text-blue-700 dark:bg-blue-500/15 dark:text-blue-300", action: { kind: "doc", tool: "word" } },
  jpg: { id: "jpg", label: t("Zu Bildern"), hint: t("Seiten als JPG speichern"), icon: <Images className={c} />, tint: "bg-pink-50 text-pink-600 dark:bg-pink-500/15 dark:text-pink-300", action: { kind: "doc", tool: "images" } },
  print: { id: "print", label: t("Drucken"), hint: t("Über den Android-Druckdialog"), icon: <Printer className={c} />, tint: "bg-slate-100 text-slate-700 dark:bg-slate-500/15 dark:text-slate-300", action: { kind: "doc", tool: "print" } },
  share: { id: "share", label: t("Teilen"), hint: t("Mit Größenwahl an WhatsApp, Mail …"), icon: <Share2 className={c} />, tint: "bg-green-50 text-green-600 dark:bg-green-500/15 dark:text-green-300", action: { kind: "doc", tool: "share" } },
};

export const TOOL_GROUPS: { title: string; ids: string[] }[] = [
  { title: t("Erfassen"), ids: ["scan", "idcard", "images", "pdf"] },
  { title: t("Bearbeiten"), ids: ["fill", "sign", "draw", "pages", "merge", "redact", "watermark"] },
  { title: t("Umwandeln & Weitergeben"), ids: ["text", "word", "jpg", "compress", "password", "share", "print"] },
];

export const START_TOOLS = ["scan", "images", "pdf", "idcard", "text", "sign", "fill"];

/** Runder Werkzeug-Knopf wie bei CamScanner */
export function ToolTile({ tool, onClick, label }: { tool: Pick<ToolDef, "icon" | "tint" | "label">; onClick: () => void; label?: string }) {
  return (
    <button onClick={onClick} className="group flex min-w-0 flex-col items-center gap-1.5 rounded-2xl px-1 py-2 active:bg-zinc-100 dark:active:bg-zinc-800">
      <span className={`grid size-14 place-items-center rounded-2xl ${tool.tint} transition-transform group-active:scale-95`}>{tool.icon}</span>
      <span className="w-full text-center text-[12px] leading-tight font-medium text-zinc-800 dark:text-zinc-200">{label ?? tool.label}</span>
    </button>
  );
}
