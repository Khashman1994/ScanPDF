"use client";

import { t } from "@/lib/i18n";

import { X } from "lucide-react";
import { useRef, useState } from "react";
import type { RedactionBox } from "@/lib/tools";

export type RedactBoxItem = RedactionBox & { id: string };

/** Liegt im Schwärzen-Modus über einer Seite: Rechtecke über sensible Stellen ziehen. */
export default function RedactLayer({
  pageNumber,
  pageW,
  pageH,
  boxes,
  scrollMode,
  onAdd,
  onRemove,
}: {
  pageNumber: number;
  pageW: number;
  pageH: number;
  boxes: RedactBoxItem[];
  scrollMode: boolean;
  onAdd: (box: RedactBoxItem) => void;
  onRemove: (id: string) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const start = useRef<{ id: number; x: number; y: number } | null>(null);
  const [draft, setDraft] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(null);
  const [selected, setSelected] = useState<string | null>(null);

  const rel = (e: React.PointerEvent) => {
    const r = ref.current!.getBoundingClientRect();
    return {
      x: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)),
      y: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)),
    };
  };

  const onPointerDown = (e: React.PointerEvent) => {
    if (scrollMode || start.current || e.target !== ref.current) return;
    if (e.pointerType === "mouse" && e.button !== 0) return;
    e.preventDefault();
    setSelected(null);
    ref.current!.setPointerCapture(e.pointerId);
    const p = rel(e);
    start.current = { id: e.pointerId, ...p };
    setDraft({ x0: p.x, y0: p.y, x1: p.x, y1: p.y });
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const s = start.current;
    if (!s || s.id !== e.pointerId) return;
    const p = rel(e);
    setDraft({ x0: s.x, y0: s.y, x1: p.x, y1: p.y });
  };

  const onPointerUp = (e: React.PointerEvent) => {
    const s = start.current;
    if (!s || s.id !== e.pointerId) return;
    start.current = null;
    const p = rel(e);
    setDraft(null);
    const x0 = Math.min(s.x, p.x);
    const x1 = Math.max(s.x, p.x);
    const y0 = Math.min(s.y, p.y);
    const y1 = Math.max(s.y, p.y);
    // Zu kleine Rechtecke (versehentliches Antippen) ignorieren
    if ((x1 - x0) * pageW < 6 || (y1 - y0) * pageH < 4) return;
    onAdd({ id: `r${Date.now()}${Math.random().toString(36).slice(2, 6)}`, pageNumber, x0, y0, x1, y1 });
  };

  const style = (b: { x0: number; y0: number; x1: number; y1: number }) => ({
    left: `${Math.min(b.x0, b.x1) * 100}%`,
    top: `${Math.min(b.y0, b.y1) * 100}%`,
    width: `${Math.abs(b.x1 - b.x0) * 100}%`,
    height: `${Math.abs(b.y1 - b.y0) * 100}%`,
  });

  return (
    <div
      ref={ref}
      data-redact-page={pageNumber}
      className="absolute inset-0 z-20"
      style={{ touchAction: scrollMode ? "pan-x pan-y" : "none", cursor: scrollMode ? "default" : "crosshair", pointerEvents: scrollMode ? "none" : "auto" }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={() => {
        start.current = null;
        setDraft(null);
      }}
    >
      {boxes.map((b) => (
        <div
          key={b.id}
          className="absolute bg-black"
          style={{ ...style(b), pointerEvents: "auto", outline: selected === b.id ? "2px solid #3b82f6" : undefined, outlineOffset: 2 }}
          onPointerDown={(e) => {
            e.stopPropagation();
            setSelected((s) => (s === b.id ? null : b.id));
          }}
          aria-label={t("Geschwärzter Bereich")}
        >
          {selected === b.id && (
            <button
              className="absolute -top-4 -right-4 grid size-8 place-items-center rounded-full bg-red-600 text-white shadow-md"
              aria-label={t("Schwärzung entfernen")}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                setSelected(null);
                onRemove(b.id);
              }}
            >
              <X className="size-4" />
            </button>
          )}
        </div>
      ))}
      {draft && <div className="absolute border-2 border-dashed border-red-500 bg-black/70" style={style(draft)} />}
    </div>
  );
}
