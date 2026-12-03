/**
 * Mehrsprachigkeit ohne Server: Die deutschen Texte im Code sind die Schlüssel.
 * Beim Start wird die Gerätesprache erkannt (oder die vom Nutzer gewählte) und
 * das passende Wörterbuch geladen. Fehlt eine Übersetzung, wird Englisch, sonst Deutsch gezeigt.
 */

export interface LanguageInfo {
  code: string;
  /** Name in der eigenen Sprache */
  name: string;
  rtl?: boolean;
  /** Locale für Datum/Zahlen */
  locale: string;
}

export const LANGUAGES: LanguageInfo[] = [
  { code: "de", name: "Deutsch", locale: "de-DE" },
  { code: "en", name: "English", locale: "en-GB" },
  { code: "ar", name: "العربية", rtl: true, locale: "ar" },
  { code: "tr", name: "Türkçe", locale: "tr-TR" },
  { code: "fr", name: "Français", locale: "fr-FR" },
  { code: "es", name: "Español", locale: "es-ES" },
  { code: "it", name: "Italiano", locale: "it-IT" },
  { code: "pt", name: "Português", locale: "pt-BR" },
  { code: "nl", name: "Nederlands", locale: "nl-NL" },
  { code: "pl", name: "Polski", locale: "pl-PL" },
  { code: "ru", name: "Русский", locale: "ru-RU" },
  { code: "uk", name: "Українська", locale: "uk-UA" },
  { code: "fa", name: "فارسی", rtl: true, locale: "fa-IR" },
  { code: "ku", name: "Kurdî", locale: "ku" },
  { code: "hi", name: "हिन्दी", locale: "hi-IN" },
  { code: "id", name: "Bahasa Indonesia", locale: "id-ID" },
  { code: "vi", name: "Tiếng Việt", locale: "vi-VN" },
  { code: "zh", name: "中文", locale: "zh-CN" },
  { code: "ja", name: "日本語", locale: "ja-JP" },
  { code: "ko", name: "한국어", locale: "ko-KR" },
];

export const LANG_KEY = "scanpdf-lang";
type Dict = Record<string, string>;

let current: LanguageInfo = LANGUAGES[0];
let dict: Dict = {};
let fallback: Dict = {};
let loading: Promise<void> | null = null;

const loaders: Record<string, () => Promise<{ default: Dict }>> = {
  en: () => import("./locales/en.json"),
  ar: () => import("./locales/ar.json"),
  tr: () => import("./locales/tr.json"),
  fr: () => import("./locales/fr.json"),
  es: () => import("./locales/es.json"),
  it: () => import("./locales/it.json"),
  pt: () => import("./locales/pt.json"),
  nl: () => import("./locales/nl.json"),
  pl: () => import("./locales/pl.json"),
  ru: () => import("./locales/ru.json"),
  uk: () => import("./locales/uk.json"),
  fa: () => import("./locales/fa.json"),
  ku: () => import("./locales/ku.json"),
  hi: () => import("./locales/hi.json"),
  id: () => import("./locales/id.json"),
  vi: () => import("./locales/vi.json"),
  zh: () => import("./locales/zh.json"),
  ja: () => import("./locales/ja.json"),
  ko: () => import("./locales/ko.json"),
};

/** Gespeicherte Wahl, sonst erste unterstützte Gerätesprache, sonst Englisch */
export function detectLanguage(): string {
  try {
    const saved = localStorage.getItem(LANG_KEY);
    if (saved && LANGUAGES.some((l) => l.code === saved)) return saved;
  } catch {
    /* privater Modus */
  }
  const prefs = typeof navigator !== "undefined" ? (navigator.languages?.length ? navigator.languages : [navigator.language]) : [];
  for (const p of prefs) {
    const base = (p || "").toLowerCase().split(/[-_]/)[0];
    // Sorani/Kurmanji und Varianten auf Kurdisch abbilden
    const code = base === "ckb" || base === "kmr" ? "ku" : base === "nb" || base === "nn" ? "" : base;
    if (LANGUAGES.some((l) => l.code === code)) return code;
  }
  return "en";
}

/** Lädt die Übersetzungen (einmalig) und richtet Sprache und Leserichtung der Seite ein. */
export function loadLocale(): Promise<void> {
  if (loading) return loading;
  loading = (async () => {
    const code = detectLanguage();
    current = LANGUAGES.find((l) => l.code === code) ?? LANGUAGES[1];
    try {
      if (code !== "de") {
        const [main, en] = await Promise.all([loaders[code]?.(), code === "en" ? null : loaders.en()]);
        dict = main?.default ?? {};
        fallback = en?.default ?? {};
      }
    } catch (e) {
      console.warn("Übersetzung konnte nicht geladen werden", e);
    }
    if (typeof document !== "undefined") {
      document.documentElement.lang = current.code;
      document.documentElement.dir = current.rtl ? "rtl" : "ltr";
    }
  })();
  return loading;
}

export function currentLanguage(): LanguageInfo {
  return current;
}

export function setLanguage(code: string | null) {
  try {
    if (code) localStorage.setItem(LANG_KEY, code);
    else localStorage.removeItem(LANG_KEY);
  } catch {
    /* egal */
  }
  window.location.reload();
}

export function savedLanguageChoice(): string | null {
  try {
    return localStorage.getItem(LANG_KEY);
  } catch {
    return null;
  }
}

/** Übersetzt einen (deutschen) Text. Platzhalter: {name} */
export function t(key: string, vars?: Record<string, string | number>): string {
  let s = current.code === "de" ? key : (dict[key] ?? fallback[key] ?? key);
  if (vars) {
    for (const [k, v] of Object.entries(vars)) s = s.split(`{${k}}`).join(String(v));
  }
  return s;
}

/** Locale für Intl (Datum, Zahlen) */
export function intlLocale(): string {
  return current.locale;
}
