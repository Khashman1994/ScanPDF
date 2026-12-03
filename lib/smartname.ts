/**
 * Erkennt in OCR- bzw. PDF-Text Datum, Dokumenttyp und Euro-Betrag und
 * baut daraus einen Dateinamen wie „2026-11-19_Rechnung_89,90EUR“.
 * Reine Heuristik (Regex + Schlüsselwörter), läuft komplett lokal.
 */

export interface DocumentFacts {
  /** ISO-Datum JJJJ-MM-TT */
  date?: string;
  type?: string;
  /** Betrag in Cent */
  amountCents?: number;
  /** Vorgeschlagener Titel ohne Endung, oder undefined wenn nichts erkannt wurde */
  suggestion?: string;
}

const MONTHS: Record<string, number> = {
  januar: 1, jan: 1, jänner: 1, februar: 2, feb: 2, märz: 3, maerz: 3, mär: 3, mrz: 3, april: 4, apr: 4,
  mai: 5, juni: 6, jun: 6, juli: 7, jul: 7, august: 8, aug: 8, september: 9, sep: 9, sept: 9,
  oktober: 10, okt: 10, november: 11, nov: 11, dezember: 12, dez: 12,
};

/** Dokumenttypen mit Schlüsselwörtern; frühere Einträge gewinnen bei Gleichstand. */
const TYPES: { name: string; words: RegExp[] }[] = [
  { name: "Mahnung", words: [/\bmahnung\b/, /\bzahlungserinnerung\b/] },
  { name: "Rechnung", words: [/\brechnung\b/, /\brechnungs(nummer|nr|datum|betrag)\b/, /\binvoice\b/] },
  { name: "Quittung", words: [/\bquittung\b/, /\bkassenbon\b/, /\bkassenbeleg\b/, /\bbon[- ]?nr\b/, /\bbar\s*gegeben\b/, /\brückgeld\b/, /\bmwst\.?-?satz\b/] },
  { name: "Bescheid", words: [/\bbescheid\b/, /\b\w+bescheid\b/, /\bbewilligung\b/] },
  { name: "Vertrag", words: [/\bvertrag\b/, /\b\w+vertrag\b/, /\bvertragsnummer\b/, /\bvertragspartner\b/] },
  { name: "Kündigung", words: [/\bkündigung\b/, /\bkündige(n)?\b/] },
  { name: "Angebot", words: [/\bangebot\b/, /\bkostenvoranschlag\b/] },
  { name: "Lieferschein", words: [/\blieferschein\b/] },
  { name: "Gehaltsabrechnung", words: [/\b(gehalts|lohn|entgelt)abrechnung\b/, /\bverdienstabrechnung\b/] },
  { name: "Kontoauszug", words: [/\bkontoauszug\b/] },
  { name: "Versicherung", words: [/\bversicherungsschein\b/, /\bpolice\b/, /\bbeitragsrechnung\b/] },
  { name: "Bescheinigung", words: [/\bbescheinigung\b/, /\bbestätigung\b/, /\bnachweis\b/] },
  { name: "Attest", words: [/\battest\b/, /\barbeitsunfähigkeit\b/] },
];

const AMOUNT_KEYWORDS = /(gesamt|summe|total|endbetrag|rechnungsbetrag|zu\s*zahlen|zahlbetrag|brutto|betrag|zahlung)/i;
const DATE_KEYWORDS = /(rechnungsdatum|belegdatum|datum|ausgestellt|vom|date)/i;

function validDate(y: number, m: number, d: number): string | undefined {
  if (y < 100) y += y >= 70 ? 1900 : 2000;
  if (y < 1990 || y > 2100 || m < 1 || m > 12 || d < 1 || d > 31) return undefined;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCMonth() !== m - 1) return undefined;
  return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

function findDates(line: string): string[] {
  const out: string[] = [];
  // 19.11.2026 · 19/11/26 · 19-11-2026
  for (const m of line.matchAll(/\b(\d{1,2})\s?[./-]\s?(\d{1,2})\s?[./-]\s?(\d{4}|\d{2})\b/g)) {
    const d = validDate(Number(m[3]), Number(m[2]), Number(m[1]));
    if (d) out.push(d);
  }
  // 2026-11-19
  for (const m of line.matchAll(/\b(\d{4})-(\d{1,2})-(\d{1,2})\b/g)) {
    const d = validDate(Number(m[1]), Number(m[2]), Number(m[3]));
    if (d) out.push(d);
  }
  // 19. November 2026
  for (const m of line.matchAll(/\b(\d{1,2})\.?\s+([a-zäö]{3,9})\.?\s+(\d{4})\b/gi)) {
    const month = MONTHS[m[2].toLowerCase()];
    if (!month) continue;
    const d = validDate(Number(m[3]), month, Number(m[1]));
    if (d) out.push(d);
  }
  return out;
}

/** „1.234,56“ / „1 234,56“ / „89,90“ / „89.90“ → Cent */
function parseAmount(raw: string): number | undefined {
  let s = raw.replace(/\s/g, "");
  if (/,\d{2}$/.test(s)) s = s.replace(/\./g, "").replace(",", ".");
  else if (/\.\d{2}$/.test(s)) s = s.replace(/,/g, "");
  else return undefined;
  const v = Math.round(parseFloat(s) * 100);
  return Number.isFinite(v) && v > 0 && v < 100_000_000 ? v : undefined;
}

const NUM = String.raw`(\d{1,3}(?:[.\s]\d{3})+[.,]\d{2}|\d+[.,]\d{2})`;
const WITH_CURRENCY = new RegExp(String.raw`(?:€|EUR|Eur)\s*${NUM}|${NUM}\s*(?:€|EUR|Eur|EURO)\b`, "g");
const BARE = new RegExp(String.raw`(?<![\d.,])${NUM}(?![\d.,])`, "g");

function findAmount(lines: string[]): number | undefined {
  let best: { cents: number; score: number } | undefined;
  lines.forEach((line, idx) => {
    const keyword = AMOUNT_KEYWORDS.test(line);
    const strong = /(gesamt|summe|total|endbetrag|rechnungsbetrag|zu\s*zahlen|zahlbetrag)/i.test(line);
    const candidates: { cents: number; currency: boolean }[] = [];
    for (const m of line.matchAll(WITH_CURRENCY)) {
      const c = parseAmount(m[1] ?? m[2]);
      if (c) candidates.push({ cents: c, currency: true });
    }
    if (keyword && !candidates.length) {
      for (const m of line.matchAll(BARE)) {
        const c = parseAmount(m[1]);
        if (c) candidates.push({ cents: c, currency: false });
      }
    }
    for (const c of candidates) {
      // Schlüsselwort-Zeilen zählen am meisten, weiter unten stehende Summen leicht mehr
      const score = (strong ? 100 : keyword ? 40 : 0) + (c.currency ? 20 : 0) + idx / lines.length + c.cents / 1e9;
      if (!best || score > best.score || (score === best.score && c.cents > best.cents)) best = { cents: c.cents, score };
    }
  });
  // Ein einzelner Betrag ohne Schlüsselwort und ohne Währung ist zu unsicher
  return best && best.score >= 20 ? best.cents : undefined;
}

function findDate(lines: string[]): string | undefined {
  let fallback: string | undefined;
  for (const line of lines) {
    const dates = findDates(line);
    if (!dates.length) continue;
    if (DATE_KEYWORDS.test(line) && !/(geburts|fällig|lieferdatum|zahlbar bis|gültig bis)/i.test(line)) return dates[0];
    fallback ??= dates[0];
  }
  return fallback;
}

function findType(text: string): string | undefined {
  const lower = text.toLowerCase();
  const head = lower.split("\n").slice(0, 15).join("\n");
  let best: { name: string; score: number } | undefined;
  for (const t of TYPES) {
    let score = 0;
    for (const w of t.words) {
      const g = new RegExp(w.source, "g");
      score += (lower.match(g)?.length ?? 0) + (head.match(g)?.length ?? 0) * 2;
    }
    if (score > 0 && (!best || score > best.score)) best = { name: t.name, score };
  }
  return best?.name;
}

export function formatCents(cents: number): string {
  const euros = Math.floor(cents / 100);
  return `${euros},${String(cents % 100).padStart(2, "0")}`;
}

export function analyzeDocumentText(text: string): DocumentFacts {
  const lines = text
    .split(/\n+/)
    .map((l) => l.replace(/\s+/g, " ").trim())
    .filter(Boolean);
  if (!lines.length) return {};
  const date = findDate(lines);
  const type = findType(text);
  // Beträge nur bei Dokumenten, wo sie Sinn ergeben (oder wenn der Typ unbekannt ist)
  const amountCents = !type || ["Rechnung", "Quittung", "Mahnung", "Angebot", "Bescheid", "Gehaltsabrechnung"].includes(type) ? findAmount(lines) : undefined;

  const parts = [date, type, amountCents !== undefined ? `${formatCents(amountCents)}EUR` : undefined].filter(Boolean) as string[];
  // Nur ein Datum allein ist kein hilfreicher Name
  const suggestion = parts.length >= 2 || type ? parts.join("_") : undefined;
  return { date, type, amountCents, suggestion };
}
