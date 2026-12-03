"use client";

import { t } from "@/lib/i18n";

import { Move, Trash2 } from "lucide-react";
import { useEffect, useRef } from "react";
import { cx } from "../ui";

export type FillTool = "text" | "check" | "cross" | "date";

export interface FillItem {
  id: string;
  pageNumber: number;
  /** Position oben links als Anteil der Seitengröße */
  fx: number;
  fy: number;
  kind: "text" | "check" | "cross";
  text: string;
  /** Schriftgröße in PDF-Punkten */
  size: number;
}

export const GLYPH = { check: "✓", cross: "✗" } as const;

/** Liegt im Ausfüllen-Modus über einer Seite: Antippen setzt ein neues Element. */
export default function FillLayer({
  pageNumber,
  pageW,
  pageH,
  zoom,
  items,
  selectedId,
  onAdd,
  onSelect,
  onChange,
  onRemove,
}: {
  pageNumber: number;
  pageW: number;
  pageH: number;
  zoom: number;
  items: FillItem[];
  selectedId: string | null;
  onAdd: (pageNumber: number, fx: number, fy: number) => void;
  onSelect: (id: string | null) => void;
  onChange: (item: FillItem) => void;
  onRemove: (id: string) => void;
}) {
  const layerRef = useRef<HTMLDivElement>(null);
  const tapStart = useRef<{ x: number; y: number } | null>(null);

  const onPointerDown = (e: React.PointerEvent) => {
    if (e.target !== layerRef.current) return;
    tapStart.current = { x: e.clientX, y: e.clientY };
  };
  const onPointerUp = (e: React.PointerEvent) => {
    const start = tapStart.current;
    tapStart.current = null;
    if (!start || e.target !== layerRef.current) return;
    // Nur echtes Antippen, kein Scrollen
    if (Math.hypot(e.clientX - start.x, e.clientY - start.y) > 8) return;
    if (selectedId) {
      onSelect(null);
      return;
    }
    const r = layerRef.current!.getBoundingClientRect();
    onAdd(pageNumber, (e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height);
  };

  return (
    <div
      ref={layerRef}
      className="absolute inset-0 z-20 cursor-crosshair"
      style={{ touchAction: "pan-x pan-y" }}
      onPointerDown={onPointerDown}
      onPointerUp={onPointerUp}
    >
      {items.map((it) => (
        <FillElement
          key={it.id}
          item={it}
          pageW={pageW}
          pageH={pageH}
          zoom={zoom}
          selected={it.id === selectedId}
          onSelect={() => onSelect(it.id)}
          onChange={onChange}
          onRemove={() => onRemove(it.id)}
        />
      ))}
    </div>
  );
}

function FillElement({
  item,
  pageW,
  pageH,
  zoom,
  selected,
  onSelect,
  onChange,
  onRemove,
}: {
  item: FillItem;
  pageW: number;
  pageH: number;
  zoom: number;
  selected: boolean;
  onSelect: () => void;
  onChange: (item: FillItem) => void;
  onRemove: () => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const drag = useRef<{ x: number; y: number; fx: number; fy: number } | null>(null);
  const fontPx = item.size * zoom;

  useEffect(() => {
    if (selected && item.kind === "text") inputRef.current?.focus({ preventScroll: true });
  }, [selected, item.kind]);

  const startDrag = (e: React.PointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    drag.current = { x: e.clientX, y: e.clientY, fx: item.fx, fy: item.fy };
    onSelect();
  };
  const moveDrag = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    onChange({
      ...item,
      fx: Math.min(Math.max(d.fx + (e.clientX - d.x) / pageW, 0), 0.98),
      fy: Math.min(Math.max(d.fy + (e.clientY - d.y) / pageH, 0), 0.98),
    });
  };
  const endDrag = () => {
    drag.current = null;
  };

  const common = {
    fontSize: fontPx,
    lineHeight: 1,
    height: fontPx,
    fontFamily: "Helvetica, Arial, sans-serif",
  } as const;

  return (
    <div
      className="absolute"
      style={{ left: item.fx * pageW, top: item.fy * pageH }}
      onPointerDown={(e) => e.stopPropagation()}
      onPointerUp={(e) => e.stopPropagation()}
    >
      {item.kind === "text" ? (
        <input
          ref={inputRef}
          value={item.text}
          onChange={(e) => onChange({ ...item, text: e.target.value })}
          onFocus={onSelect}
          onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
          placeholder={t("Text")}
          aria-label={t("Text zum Ausfüllen")}
          enterKeyHint="done"
          className={cx(
            "block border-0 bg-transparent p-0 text-[#111] outline-none placeholder:text-accent-500/60",
            selected ? "rounded-sm outline-1 outline-offset-2 outline-accent-500 outline-dashed" : ""
          )}
          style={{ ...common, width: `${Math.max(item.text.length, 4) * 0.6 + 0.4}em` }}
        />
      ) : (
        <button
          onClick={onSelect}
          aria-label={item.kind === "check" ? t("Häkchen") : t("Kreuz")}
          className={cx("block p-0 text-[#111]", selected && "rounded-sm outline-1 outline-offset-2 outline-accent-500 outline-dashed")}
          style={common}
        >
          {GLYPH[item.kind]}
        </button>
      )}
      {selected && (
        <div className="absolute -top-11 left-0 flex gap-1">
          <button
            onPointerDown={startDrag}
            onPointerMove={moveDrag}
            onPointerUp={endDrag}
            onPointerCancel={endDrag}
            aria-label={t("Verschieben")}
            className="flex size-9 touch-none items-center justify-center rounded-full bg-accent-600 text-white shadow-md"
          >
            <Move className="size-4" />
          </button>
          <button
            onClick={onRemove}
            aria-label={t("Entfernen")}
            className="flex size-9 items-center justify-center rounded-full bg-white text-red-600 shadow-md ring-1 ring-zinc-200"
          >
            <Trash2 className="size-4" />
          </button>
        </div>
      )}
    </div>
  );
}
