"use client";

import { t } from "@/lib/i18n";

import { ChevronRight, Languages, ScanText } from "lucide-react";
import { useState } from "react";
import { currentLanguage, savedLanguageChoice } from "@/lib/i18n";
import { isArabicOcrEnabled, setArabicOcr } from "@/lib/ocr";
import LanguageSheet from "./LanguageSheet";
import { TOOL_GROUPS, TOOLS, ToolTile, type ToolAction } from "./tools";

export default function ToolsTab({ onRun }: { onRun: (a: ToolAction) => void }) {
  const [langOpen, setLangOpen] = useState(false);
  const [arabic, setArabic] = useState(() => isArabicOcrEnabled());
  return (
    <div className="mx-auto min-h-dvh max-w-3xl pb-28">
      <header className="safe-top sticky top-0 z-30 border-b border-zinc-200/70 bg-zinc-50/90 backdrop-blur dark:border-zinc-800/70 dark:bg-zinc-950/90">
        <div className="flex h-14 items-center px-4">
          <h1 className="text-lg font-semibold">{t("Werkzeuge")}</h1>
        </div>
      </header>
      <p className="px-4 pt-3 text-sm text-zinc-500">{t("Alles läuft auf deinem Gerät – ohne Konto, ohne Upload.")}</p>
      {TOOL_GROUPS.map((g) => (
        <section key={g.title} className="px-3 pt-4">
          <h2 className="px-1 pb-1 text-xs font-semibold tracking-wide text-zinc-500 uppercase">{g.title}</h2>
          <div className="grid grid-cols-4 gap-1 rounded-2xl bg-white p-2 ring-1 ring-zinc-200 dark:bg-zinc-900 dark:ring-zinc-800">
            {g.ids.map((id) => (
              <ToolTile key={id} tool={TOOLS[id]} onClick={() => onRun(TOOLS[id].action)} />
            ))}
          </div>
        </section>
      ))}

      <section className="px-3 pt-5">
        <h2 className="px-1 pb-1 text-xs font-semibold tracking-wide text-zinc-500 uppercase">{t("Einstellungen")}</h2>
        <div className="divide-y divide-zinc-100 rounded-2xl bg-white ring-1 ring-zinc-200 dark:divide-zinc-800 dark:bg-zinc-900 dark:ring-zinc-800">
          <button onClick={() => setLangOpen(true)} className="flex w-full items-center gap-3 px-4 py-3.5 text-start">
            <Languages className="size-5 text-accent-600" />
            <span className="min-w-0 flex-1">
              <span className="block text-[15px] font-medium">{t("Sprache")}</span>
              <span className="block text-xs text-zinc-500">
                {savedLanguageChoice() ? currentLanguage().name : `${t("Automatisch (Gerätesprache)")} · ${currentLanguage().name}`}
              </span>
            </span>
            <ChevronRight className="rtl:-scale-x-100 size-5 text-zinc-300" />
          </button>
          <label className="flex w-full cursor-pointer items-center gap-3 px-4 py-3.5">
            <ScanText className="size-5 text-accent-600" />
            <span className="min-w-0 flex-1">
              <span className="block text-[15px] font-medium">{t("Arabische Schrift erkennen")}</span>
              <span className="block text-xs text-zinc-500">{t("Für Scans auf Arabisch. Lädt einmalig ca. 3 MB, Erkennung etwas langsamer.")}</span>
            </span>
            <input
              type="checkbox"
              role="switch"
              checked={arabic}
              onChange={(e) => {
                setArabic(e.target.checked);
                setArabicOcr(e.target.checked);
              }}
              className="size-5 accent-accent-600"
            />
          </label>
        </div>
      </section>
      <LanguageSheet open={langOpen} onClose={() => setLangOpen(false)} />
    </div>
  );
}
