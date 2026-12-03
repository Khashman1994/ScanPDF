"use client";

import { t } from "@/lib/i18n";

import { Loader2, X } from "lucide-react";
import { useEffect, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from "react";

export function cx(...c: (string | false | null | undefined)[]) {
  return c.filter(Boolean).join(" ");
}

export function FullScreenLoader({ label }: { label: string }) {
  return (
    <div className="flex h-dvh flex-col items-center justify-center gap-3 text-zinc-500">
      <Loader2 className="size-7 animate-spin" aria-hidden />
      {label && <p className="text-sm">{label}</p>}
    </div>
  );
}

type Variant = "primary" | "secondary" | "ghost" | "danger";

export function Button({
  variant = "secondary",
  className,
  children,
  loading,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; loading?: boolean }) {
  const styles: Record<Variant, string> = {
    primary: "bg-accent-600 text-white hover:bg-accent-700 active:bg-accent-700",
    secondary:
      "bg-white text-zinc-900 ring-1 ring-zinc-200 hover:bg-zinc-50 dark:bg-zinc-900 dark:text-zinc-100 dark:ring-zinc-800 dark:hover:bg-zinc-800",
    ghost: "text-zinc-700 hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-zinc-800",
    danger: "bg-red-600 text-white hover:bg-red-700",
  };
  return (
    <button
      className={cx(
        "inline-flex h-11 items-center justify-center gap-2 rounded-xl px-4 text-sm font-medium transition-colors disabled:opacity-50",
        styles[variant],
        className
      )}
      disabled={props.disabled || loading}
      {...props}
    >
      {loading && <Loader2 className="size-4 animate-spin" aria-hidden />}
      {children}
    </button>
  );
}

export function IconButton({
  label,
  className,
  children,
  active,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { label: string; active?: boolean }) {
  return (
    <button
      aria-label={label}
      title={label}
      className={cx(
        "inline-flex size-11 shrink-0 items-center justify-center rounded-xl transition-colors disabled:opacity-40",
        active
          ? "bg-accent-100 text-accent-700 dark:bg-accent-600/25 dark:text-accent-100"
          : "text-zinc-700 hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-zinc-800",
        className
      )}
      {...props}
    >
      {children}
    </button>
  );
}

/** Unteres Blatt (Bottom Sheet) für Menüs und Dialoge. */
export function Sheet({
  open,
  onClose,
  title,
  children,
  wide,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  wide?: boolean;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center" role="dialog" aria-modal aria-label={title}>
      <button aria-label={t("Schließen")} className="absolute inset-0 bg-black/40" onClick={onClose} />
      <div
        className={cx(
          "safe-bottom relative max-h-[90dvh] w-full overflow-y-auto rounded-t-2xl bg-white shadow-xl dark:bg-zinc-900 sm:rounded-2xl",
          wide ? "sm:max-w-2xl" : "sm:max-w-md"
        )}
      >
        <div className="sticky top-0 z-10 flex items-center justify-between bg-white px-4 pt-3 pb-2 dark:bg-zinc-900">
          <h2 className="text-base font-semibold">{title}</h2>
          <IconButton label={t("Schließen")} onClick={onClose}>
            <X className="size-5" />
          </IconButton>
        </div>
        <div className="px-4 pb-4">{children}</div>
      </div>
    </div>
  );
}

export function MenuItem({
  icon,
  children,
  onClick,
  danger,
  disabled,
}: {
  icon: ReactNode;
  children: ReactNode;
  onClick: () => void;
  danger?: boolean;
  disabled?: boolean;
}) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      className={cx(
        "flex h-12 w-full items-center gap-3 rounded-xl px-3 text-start text-sm font-medium transition-colors hover:bg-zinc-100 disabled:opacity-40 dark:hover:bg-zinc-800",
        danger ? "text-red-600 dark:text-red-400" : "text-zinc-800 dark:text-zinc-200"
      )}
    >
      <span className="flex size-5 items-center justify-center">{icon}</span>
      {children}
    </button>
  );
}

const TOAST_EVENT = "scanpdf-toast";

export function toast(message: string) {
  window.dispatchEvent(new CustomEvent(TOAST_EVENT, { detail: message }));
}

export function Toaster() {
  const [items, setItems] = useState<{ id: number; text: string }[]>([]);
  useEffect(() => {
    const handler = (e: Event) => {
      const id = Date.now() + Math.random();
      setItems((s) => [...s, { id, text: (e as CustomEvent<string>).detail }]);
      setTimeout(() => setItems((s) => s.filter((i) => i.id !== id)), 3500);
    };
    window.addEventListener(TOAST_EVENT, handler);
    return () => window.removeEventListener(TOAST_EVENT, handler);
  }, []);
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-24 z-[60] flex flex-col items-center gap-2 px-4" aria-live="polite">
      {items.map((t) => (
        <div key={t.id} className="rounded-xl bg-zinc-900 px-4 py-2.5 text-sm text-white shadow-lg dark:bg-zinc-100 dark:text-zinc-900">
          {t.text}
        </div>
      ))}
    </div>
  );
}

/**
 * Vorschaubilder einmal pro Dokumentversion in eine Adresse umwandeln.
 * IndexedDB liefert bei jeder Abfrage neue Blob-Objekte – ohne Zwischenspeicher würde jede
 * kleine Änderung (z. B. Fortschritt der Texterkennung) alle Bilder neu dekodieren lassen.
 */
const thumbCache = new Map<string, { url: string; users: number }>();
export function useThumbUrl(blob: Blob | undefined | null, key: string | number | undefined) {
  const cacheKey = blob && key !== undefined ? `${key}:${blob.size}:${blob.type}` : null;
  const [url, setUrl] = useState<string | undefined>(() => (cacheKey ? thumbCache.get(cacheKey)?.url : undefined));
  const blobRef = useRef(blob);
  blobRef.current = blob;
  useEffect(() => {
    if (!cacheKey || !blobRef.current) {
      setUrl(undefined);
      return;
    }
    let entry = thumbCache.get(cacheKey);
    if (!entry) {
      entry = { url: URL.createObjectURL(blobRef.current), users: 0 };
      thumbCache.set(cacheKey, entry);
    }
    entry.users++;
    setUrl(entry.url);
    return () => {
      const e = thumbCache.get(cacheKey);
      if (!e) return;
      e.users--;
      // Kurz behalten, falls dieselbe Vorschau gleich wieder angezeigt wird (Tabwechsel, Neuzeichnen)
      if (e.users <= 0)
        setTimeout(() => {
          const again = thumbCache.get(cacheKey);
          if (again && again.users <= 0) {
            URL.revokeObjectURL(again.url);
            thumbCache.delete(cacheKey);
          }
        }, 5000);
    };
  }, [cacheKey]);
  return url;
}

export function useObjectUrl(blob: Blob | undefined | null) {
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    if (!blob) {
      setUrl(undefined);
      return;
    }
    const u = URL.createObjectURL(blob);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [blob]);
  return url;
}
