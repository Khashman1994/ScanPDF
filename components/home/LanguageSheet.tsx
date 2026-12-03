"use client";

import { Check } from "lucide-react";
import { currentLanguage, LANGUAGES, savedLanguageChoice, setLanguage, t } from "@/lib/i18n";
import { Sheet, cx } from "../ui";

/** Sprache wählen: automatisch nach Gerät oder fest */
export default function LanguageSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const saved = savedLanguageChoice();
  const cur = currentLanguage();
  const row = (code: string | null, label: string, sub?: string) => {
    const active = code === saved || (code === null && !saved);
    return (
      <li key={code ?? "auto"}>
        <button
          onClick={() => (active ? onClose() : setLanguage(code))}
          className={cx("flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-start", active ? "bg-accent-50 dark:bg-accent-600/15" : "hover:bg-zinc-100 dark:hover:bg-zinc-800")}
          aria-pressed={active}
        >
          <span className="min-w-0 flex-1">
            <span className="block text-[15px] font-medium">{label}</span>
            {sub && <span className="block text-xs text-zinc-500">{sub}</span>}
          </span>
          {active && <Check className="size-5 text-accent-600" />}
        </button>
      </li>
    );
  };
  return (
    <Sheet open={open} onClose={onClose} title={t("Sprache")}>
      <ul className="-mx-1 flex max-h-[65vh] flex-col gap-0.5 overflow-y-auto">
        {row(null, t("Automatisch (Gerätesprache)"), cur.name)}
        {LANGUAGES.map((l) => row(l.code, l.name))}
      </ul>
    </Sheet>
  );
}
